// How to read each non-payment service. Nothing here touches the database: records.js decides what to save.
// check(key, extra) proves the key works and returns what to show and remember. first(range) is where an update starts.
// page(c, at) reads one step and returns what it found, plus the next step. c is { key, extra, known, calendar, memo }.
const { Stop, need } = require('./stop.js');
const { ZONE, get, list, pool, dayOf, clockOf, wall, dayStart, cents, str, low } = require('./common.js');
const { addDays } = require('./web/calc.js');
const reader = require('./reader.js'), db = require('./db.js');

const base = (name, url) => process.env[name + '_URL'] || url;
const ms = (v, zone) => { const t = typeof v === 'number' || /^\d{12,}$/.test(v) ? Number(v) : /(Z|[+-]\d\d:?\d\d)$/.test(v || '') ? Date.parse(v) : v ? wall(String(v).replace(' ', 'T').slice(0, 19), zone) : NaN; return Number.isFinite(t) ? t : null; };
const FUNNEL = 'VSL'; // each client has one funnel, saved under this name
// Form answers worth keeping: what people picked, numbers and what they wrote about themselves. Never who they are.
const PRIVATE = /\b(name|e-?mail|phone|mobile|cell|whats ?app|number to|instagram|insta|ig handle|handle|tiktok|facebook|linkedin|website|address|zip|postcode|post code|social)\b/i;
const plain = (t) => str(t).replace(/\{\{[^}]*\}\}/g, '…').replace(/[*_\\]/g, '').replace(/\s+/g, ' ').trim().slice(0, 120);
// The optional “only these calendars” box: a few words separated by commas.
const wanted = (extra, name) => { const words = low(extra.only).split(',').map((x) => x.trim()).filter(Boolean); return !words.length || words.some((w) => low(name).includes(w)); };
// The events ticked on Integrations, or every event when none are picked. Connections made before there was a list may still have words.
const picked = (extra, e) => (extra.pick?.length ? extra.pick.some((p) => p.id === e.event_type) : wanted(extra, e.name));
const meeting = (ref, at, o) => ({ ref, at, date: dayOf(at), time: clockOf(at), outcome: null, email: '', phone: '', ...o });
const AHEAD = 60; // days of upcoming calls to bring in
const span = (r) => ({ from: new Date(dayStart(r.back || r.from)).toISOString(), to: new Date(dayStart(addDays(r.today, AHEAD))).toISOString() });
const through = (r, at) => (at.day < r.today ? { step: 'day', day: addDays(at.day, 1) } : { step: 'hand', after: '' });
const bounds = (day) => [new Date(dayStart(day)).toISOString(), new Date(dayStart(addDays(day, 1)) - 1).toISOString()];
const CONVERSATION = 60; // seconds: shorter calls aren't worth reading for a handoff

const calendly = {
  name: 'Calendly', access: 'Make a new token with users:read, event_types:read and scheduled_events:read.',
  url: (p) => `${base('CALENDLY', 'https://api.calendly.com')}${p}`, auth: (key) => ({ Authorization: `Bearer ${key}` }),
  async check(key) {
    const me = (await get(this, this.url('/users/me'), this.auth(key))).resource || {}, try1 = (k, v) => get(this, this.url(`/scheduled_events?${new URLSearchParams({ [k]: v, count: 1 })}`), this.auth(key));
    // An admin's token covers the whole team. Anyone else's covers only their own calls.
    try { await try1('organization', me.current_organization); return { label: `${str(me.name)}, whole team`, scope: 'organization', uri: str(me.current_organization) }; } catch (e) { if (e.code !== 403) throw e; }
    await try1('user', me.uri); return { label: `${str(me.name)}, only their own calls`, scope: 'user', uri: str(me.uri) };
  },
  first: (r) => ({ step: 'meet', ...span(r), cursor: '' }),
  // Someone on the team who booked for the lead. Without permission to see them, the call is just not credited this way.
  user(c, uri) { const id = /\/users\/([\w-]+)$/.exec(uri)?.[1]; return !id ? {} : (c.memo[uri] ??= get(this, this.url(`/users/${id}`), this.auth(c.key)).then((r) => ({ name: str(r.resource?.name), email: low(r.resource?.email) }), (e) => { if ([400, 403, 404].includes(e.code)) return {}; throw e; })); },
  // Every event that can be booked, plus any booked around now that the first list leaves out. Some keys may only read bookings.
  async events(c) {
    const now = Date.now(), all = async (path, q) => {
      const out = []; let cursor = '';
      for (let i = 0; i < 10; i++) {
        const r = await get(this, this.url(`/${path}?${new URLSearchParams({ [c.extra.scope]: c.extra.uri, count: 100, ...q, ...(cursor ? { page_token: cursor } : {}) })}`), this.auth(c.key));
        out.push(...list(this, r.collection)); cursor = r.pagination?.next_page_token; if (!cursor) break;
      }
      return out;
    };
    let partial = false;
    const [types, booked] = await Promise.all([all('event_types', {}).catch((e) => { if (e.code !== 403) throw e; partial = true; return []; }), all('scheduled_events', { min_start_time: new Date(now - 30 * 864e5).toISOString(), max_start_time: new Date(now + AHEAD * 864e5).toISOString(), sort: 'start_time:desc' })]);
    const found = new Map(), recent = new Set(booked.map((e) => e.event_type).filter(Boolean));
    for (const t of types) if (t.uri && !t.deleted_at && (t.active !== false || recent.has(t.uri))) found.set(t.uri, { id: t.uri, name: str(t.name) || 'No name', note: [str(t.profile?.name), t.duration ? `${Number(t.duration)} min` : '', t.active === false ? 'turned off' : ''].filter(Boolean).join(' · ') });
    for (const e of booked) if (e.event_type && !found.has(e.event_type)) found.set(e.event_type, { id: e.event_type, name: str(e.name) || 'No name', note: str(e.event_memberships?.[0]?.user_name) });
    for (const p of c.extra.pick || []) if (!found.has(p.id)) found.set(p.id, { ...p, note: 'no recent bookings' });
    const events = [...found.values()].map((x) => ({ ...x, on: picked(c.extra, { event_type: x.id, name: x.name }) }));
    return { partial, events: events.sort((a, b) => recent.has(b.id) - recent.has(a.id) || a.name.localeCompare(b.name) || a.note.localeCompare(b.note)) };
  },
  async page(c, at) {
    const id = (uri) => /scheduled_events\/([\w-]+)/.exec(uri || '')?.[1];
    const r = await get(this, this.url(`/scheduled_events?${new URLSearchParams({ [c.extra.scope]: c.extra.uri, min_start_time: at.from, max_start_time: at.to, sort: 'start_time:asc', count: 20, ...(at.cursor ? { page_token: at.cursor } : {}) })}`), this.auth(c.key));
    const now = Date.now(), events = list(this, r.collection), all = events.filter((e) => picked(c.extra, e) && ms(e.start_time)).filter((e) => {
      const old = c.known.get('call:' + id(e.uri)), since = now - ms(e.start_time);
      return !old || old.up !== e.updated_at || (since > 0 && since < 2 * 864e5); // no-shows are marked on the person, not the event
    });
    const meetings = (await pool(all, async (e) => {
      const p = list(this, (await get(this, this.url(`/scheduled_events/${id(e.uri)}/invitees?count=10`), this.auth(c.key))).collection)[0]; if (!p) return null;
      const host = e.event_memberships?.[0] || {}, qa = (p.questions_and_answers || []).find((q) => /phone|mobile|whatsapp|cell/i.test(q.question));
      return meeting(id(e.uri), ms(e.start_time), {
        prospect: str(p.name), email: low(p.email), phone: str(p.text_reminder_number || qa?.answer), zone: str(p.timezone), host: { name: str(host.user_name), email: low(host.user_email) }, funnel: FUNNEL, booked: dayOf(ms(e.created_at) || now), up: e.updated_at,
        by: p.invitee_scheduled_by ? await this.user(c, p.invitee_scheduled_by) : {}, outcome: p.rescheduled ? 'Rescheduled' : e.status === 'canceled' || p.status === 'canceled' ? 'Cancelled' : p.no_show ? 'No-Show' : null, before: id(p.old_invitee), next: id(p.new_invitee),
      });
    })).filter(Boolean);
    return { meetings, unpicked: c.extra.pick?.length ? events.filter((e) => !picked(c.extra, e)).map((e) => id(e.uri)) : [], next: r.pagination?.next_page_token ? { ...at, cursor: r.pagination.next_page_token } : null };
  },
};

const ghl = {
  name: 'GoHighLevel', access: 'Give the integration View access to Calendars, Calendar Events, Contacts, Conversation Messages, Users and Locations.',
  crmPage: (extra, id) => `https://app.gohighlevel.com/v2/location/${encodeURIComponent(extra.location)}/contacts/detail/${encodeURIComponent(id)}`, // the person's page in the CRM
  fail(status) { if (status === 401 || status === 403) return `GoHighLevel refused that token. Check it, the location ID, and that the token has every permission. ${this.access}`; },
  call: (key, path, q, body, version = '2021-07-28') => get(ghl, `${base('GHL', 'https://services.leadconnectorhq.com')}${path}${q ? '?' + new URLSearchParams(q) : ''}`, { Authorization: `Bearer ${key}`, Version: version }, body),
  // GoHighLevel's public docs don't show this filter's exact spelling, so the other common one is tried if the first is refused.
  async contacts(c, from, to, pageNo = 1, pageLimit = 100) {
    const ask = (value) => ghl.call(c.key, '/contacts/search', null, { locationId: c.extra.location, page: pageNo, pageLimit, filters: [{ field: 'dateAdded', operator: 'range', value }], sort: [{ field: 'dateAdded', direction: 'desc' }] });
    if (!c.memo.gt) try { return await ask({ gte: from, lte: to }); } catch (e) { if (![400, 422].includes(e.code)) throw e; c.memo.gt = true; }
    return ask({ gt: from, lt: to });
  },
  messages(c, from, to, cursor, contactId, sortOrder = 'asc') { return ghl.call(c.key, '/conversations/messages/export', { locationId: c.extra.location, channel: 'Call', startDate: from, endDate: to, limit: 100, sortBy: 'createdAt', sortOrder, ...(contactId ? { contactId } : {}), ...(cursor ? { cursor } : {}) }, null, '2021-04-15'); },
  async calendars(c) { return list(ghl, (await ghl.call(c.key, '/calendars/', { locationId: c.extra.location }, null, '2021-04-15')).calendars); },
  users(c) { return c.memo.users ??= ghl.call(c.key, '/users/', { locationId: c.extra.location }).then((r) => new Map(list(ghl, r.users).map((u) => [u.id, { name: str(u.name || `${u.firstName || ''} ${u.lastName || ''}`), email: low(u.email) }]))); },
  // GoHighLevel moved a call's length and result to meta.call. The old names are still read, for older messages.
  secs: (x) => Number(x.meta?.call?.duration ?? x.meta?.callDuration) || 0, status: (x) => String(x.meta?.call?.status ?? x.meta?.callStatus ?? ''),
  person: (x = {}) => ({ name: str(x.name || x.contactName || [x.firstName, x.lastName].filter(Boolean).join(' ') || [x.firstNameLowerCase, x.lastNameLowerCase].filter(Boolean).join(' ') || x.email || x.phone), email: low(x.email), phone: str(x.phone), zone: str(x.timezone) }),
  contact: (c, id) => ((c.memo.people ??= new Map()).get(id) || (c.memo.people.set(id, ghl.call(c.key, `/contacts/${encodeURIComponent(id)}`).then((r) => ghl.person(r.contact), (e) => { if (e.code === 404 || e.code === 400) return ghl.person(); throw e; })), c.memo.people.get(id))),
  async check(key, extra) {
    need(/^[A-Za-z0-9]{10,40}$/.test(extra.location || ''), 'Add the location ID. It’s the code after /location/ in the address bar when you’re in the client’s sub-account.');
    const c = { key, extra, memo: {} }, place = (await ghl.call(key, `/locations/${extra.location}`)).location || {}, now = Date.now(), [from, to] = bounds(dayOf(now));
    const [all] = await Promise.all([ghl.calendars(c), ghl.users(c), ghl.contacts(c, from, to, 1, 1), ghl.messages(c, from, to)]);
    if (all[0]) await ghl.call(key, '/calendars/events', { locationId: extra.location, calendarId: all[0].id, startTime: now, endTime: now + 864e5 }, null, '2021-04-15');
    return { label: str(place.name), zone: str(place.timezone) };
  },
  first: (r) => ({ step: 'meet', ...span(r), i: 0 }),
  async page(c, at, r) {
    if (at.step === 'meet') {
      const days = { step: 'day', day: r.from }; if (!c.calendar) return { next: days };
      const all = (await ghl.calendars(c)).filter((x) => wanted(c.extra, x.name)).sort((a, b) => (a.id < b.id ? -1 : 1)), cal = all[at.i]; if (!cal) return { next: days };
      const users = await ghl.users(c), zone = c.extra.zone || ZONE;
      const events = list(ghl, (await ghl.call(c.key, '/calendars/events', { locationId: c.extra.location, calendarId: cal.id, startTime: Date.parse(at.from), endTime: Date.parse(at.to) }, null, '2021-04-15')).events).filter((e) => e.contactId && ms(e.startTime, zone));
      const meetings = await pool(events, async (e) => {
        const old = c.known.get('call:' + e.id)?.was, p = old ? { name: old.prospect, email: old.email, phone: old.phone } : await ghl.contact(c, e.contactId);
        return meeting(e.id, ms(e.startTime, zone), { prospect: p.name || str(e.title), email: p.email, phone: p.phone, zone: p.zone, host: users.get(e.assignedUserId) || {}, by: users.get(e.createdBy?.userId) || {}, funnel: FUNNEL, booked: dayOf(ms(e.dateAdded, zone) || Date.now()), outcome: { cancelled: 'Cancelled', invalid: 'Cancelled', noshow: 'No-Show' }[e.appointmentStatus] || null });
      });
      return { meetings, next: { ...at, i: at.i + 1 } };
    }
    const [from, to] = bounds(at.day), users = await ghl.users(c), leads = [], dials = [];
    for (let n = 1; n <= 10; n++) {
      const got = list(ghl, (await ghl.contacts(c, from, to, n)).contacts);
      for (const x of got) { const t = ms(x.dateAdded); if (t && dayOf(t) === at.day) leads.push({ ref: x.id, at: t, owner: users.get(x.assignedTo) || {}, ...ghl.person(x) }); }
      if (got.length < 100) break;
    }
    for (let cursor = '', n = 0; n < 30; n++) {
      const r1 = await ghl.messages(c, from, to, cursor);
      for (const x of list(ghl, r1.messages)) {
        const t = ms(x.dateAdded), secs = ghl.secs(x); if (!t || !x.contactId || dayOf(t) !== at.day) continue;
        dials.push({ id: x.id, at: t, out: x.direction === 'outbound', secs, answered: ['completed', 'answered'].includes(ghl.status(x)) && secs >= 30, user: users.get(x.userId) || {}, lead: x.contactId }); // “completed” also covers voicemail, so very short ones don't count
      }
      cursor = r1.nextCursor; if (!cursor || !r1.messages.length) break;
    }
    await pool(dials.filter((d) => d.answered && d.secs >= CONVERSATION && !c.known.has('talk:' + d.id)), async (d) => { Object.assign(d, { who: await ghl.contact(c, d.lead) }); });
    return { day: at.day, leads, dials, staff: [...users.values()], next: at.day < r.today ? through(r, at) : { step: 'claim', after: '' } };
  },
  // Every time someone rang the person on this booked call, in the two weeks before it.
  async dialled(c, call) {
    const find = async (q) => { try { return (await ghl.call(c.key, '/contacts/search/duplicate', { locationId: c.extra.location, ...q })).contact?.id; } catch (e) { if ([400, 404, 422].includes(e.code)) return; throw e; } };
    const digits = call.phone.replace(/\D/g, ''), number = call.phone.trim().startsWith('+') ? '+' + digits : digits.length === 10 ? '+1' + digits : digits.length > 10 ? '+' + digits : '';
    const contact = c.known.get('claim:' + call.id)?.contact || (call.email && await find({ email: call.email })) || (number && await find({ number })); if (!contact) return { id: call.id, dials: [] };
    // Newest first, page after page, so a dial just before the booking is found even when the account makes hundreds of calls.
    const users = await ghl.users(c), end = Math.min(Date.now(), dayStart(addDays(call.date, 1))), from = new Date(dayStart(addDays(call.date, -14))).toISOString(), got = [];
    for (let cursor = '', n = 0; n < 10; n++) { const r = await ghl.messages(c, from, new Date(end).toISOString(), cursor, contact, 'desc'), page = list(ghl, r.messages); got.push(...page.filter((x) => x.contactId === contact)); cursor = r.nextCursor; if (!cursor || !page.length || got.length >= 50) break; }
    return { id: call.id, contact, dials: got.filter((x) => x.contactId === contact && x.direction === 'outbound' && ms(x.dateAdded)).map((x) => ({ id: x.id, at: ms(x.dateAdded), secs: ghl.secs(x), user: users.get(x.userId) || {}, answered: ['completed', 'answered'].includes(ghl.status(x)) && ghl.secs(x) >= 30 })) };
  },
  async transcript(c, id) {
    let r; try { r = await ghl.call(c.key, `/conversations/locations/${c.extra.location}/messages/${encodeURIComponent(id)}/transcription`, null, null, '2021-04-15'); } catch (e) { if ([400, 404, 422].includes(e.code)) return ''; throw e; }
    const all = Array.isArray(r) ? r : Array.isArray(r.transcriptions) ? r.transcriptions : r.transcript ? [r] : [];
    return all.sort((a, b) => (a.startTime || 0) - (b.startTime || 0)).map((x) => `Speaker ${x.mediaChannel ?? ''}: ${x.transcript}`).join('\n');
  },
};

const close = {
  name: 'Close', access: 'Make the key with a user who can see all leads and calls.',
  crmPage: (extra, id) => `https://app.close.com/lead/${encodeURIComponent(id)}/`,
  call: (key, path, q, body) => get(close, `${base('CLOSE', 'https://api.close.com')}/api/v1${path}${q ? '?' + new URLSearchParams(q) : ''}`, { Authorization: 'Basic ' + Buffer.from(key + ':').toString('base64') }, body),
  users(c) { return c.memo.users ??= close.call(c.key, '/user/', { _limit: 100 }).then((r) => new Map(list(close, r.data).map((u) => [u.id, { name: str([u.first_name, u.last_name].filter(Boolean).join(' ')), email: low(u.email) }]))); },
  person: (x = {}) => { const all = x.contacts || [], has = (k) => all.find((p) => p[k]?.length) || {}; return { name: str(x.display_name || x.name || all[0]?.name), email: low(has('emails').emails?.[0].email), phone: str(has('phones').phones?.[0].phone) }; },
  lead: (c, id) => ((c.memo.people ??= new Map()).get(id) || (c.memo.people.set(id, close.call(c.key, `/lead/${encodeURIComponent(id)}/`, { _fields: 'id,display_name,contacts' }).then(close.person, (e) => { if (e.code === 404) return close.person(); throw e; })), c.memo.people.get(id))),
  created: (c, from, to, cursor = null, _limit = 200) => close.call(c.key, '/data/search/', null, {
    query: { type: 'and', queries: [{ type: 'object_type', object_type: 'lead' }, { type: 'field_condition', field: { type: 'regular_field', object_type: 'lead', field_name: 'date_created' }, condition: { type: 'moment_range', on_or_after: { type: 'fixed_utc', value: from }, before: { type: 'fixed_utc', value: to } } }] },
    sort: [{ direction: 'asc', field: { type: 'regular_field', object_type: 'lead', field_name: 'date_created' } }], _fields: { lead: ['id', 'display_name', 'contacts', 'date_created', 'created_by'] }, _limit, cursor,
  }),
  async check(key) {
    need(/^api_/.test(key), 'A Close API key starts with api_.');
    const c = { key, memo: {} }, me = await close.call(key, '/me/'), [from, to] = bounds(dayOf(Date.now()));
    await Promise.all([close.users(c), close.created(c, from, to, null, 1), close.call(key, '/activity/call/', { _limit: 1 }), close.call(key, '/activity/meeting/', { _limit: 1 })]);
    return { label: str(me.organizations?.[0]?.name || me.email) };
  },
  first: (r) => ({ step: 'meet', ...span(r), skip: 0 }),
  async page(c, at, r) {
    if (at.step === 'meet') {
      const days = { step: 'day', day: r.from }; if (!c.calendar) return { next: days };
      const got = await close.call(c.key, '/activity/meeting/', { starts_at__gte: at.from, starts_at__lt: at.to, _limit: 50, _skip: at.skip }), users = await close.users(c);
      const meetings = await pool(list(close, got.data).filter((m) => m.lead_id && ms(m.starts_at) && wanted(c.extra, m.title)), async (m) => {
        const old = c.known.get('call:' + m.id)?.was, guest = (m.attendees || []).find((a) => !a.user_id) || {}, p = old ? { name: old.prospect, email: old.email, phone: old.phone } : await close.lead(c, m.lead_id);
        return meeting(m.id, ms(m.starts_at), { prospect: old ? old.prospect : str(guest.name) || p.name, email: old ? old.email : low(guest.email) || p.email, phone: p.phone, host: users.get(m.user_id) || { name: str(m.user_name) }, funnel: FUNNEL, booked: dayOf(ms(m.date_created) || Date.now()), outcome: ['canceled', 'declined-by-lead', 'declined-by-org'].includes(m.status) ? 'Cancelled' : null });
      });
      return { meetings, next: got.has_more ? { ...at, skip: at.skip + 50 } : days };
    }
    const [from, to] = bounds(at.day), users = await close.users(c), leads = [], dials = [];
    for (let cursor = null, n = 0; n < 10; n++) {
      const got = await close.created(c, from, new Date(Date.parse(to) + 1).toISOString(), cursor);
      for (const x of list(close, got.data)) { const t = ms(x.date_created); if (t) leads.push({ ref: x.id, at: t, owner: users.get(x.created_by) || {}, ...close.person(x) }); }
      cursor = got.cursor; if (!cursor) break;
    }
    for (let skip = 0; skip < 3000; skip += 100) {
      const got = await close.call(c.key, '/activity/call/', { date_created__gte: from, date_created__lte: to, _limit: 100, _skip: skip, _fields: 'id,date_created,direction,disposition,duration,user_id,lead_id,remote_phone' });
      for (const x of list(close, got.data)) { const t = ms(x.date_created); if (t && x.lead_id) dials.push({ id: x.id, at: t, out: x.direction === 'outbound', secs: x.duration || 0, answered: x.disposition === 'answered', user: users.get(x.user_id) || {}, lead: x.lead_id, phone: str(x.remote_phone) }); }
      if (!got.has_more) break;
    }
    await pool(dials.filter((d) => d.answered && d.secs >= CONVERSATION && !c.known.has('talk:' + d.id)), async (d) => { const p = await close.lead(c, d.lead); d.who = { ...p, phone: d.phone || p.phone }; });
    return { day: at.day, leads, dials, staff: [...users.values()], next: through(r, at) };
  },
  async transcript(c, id) {
    const r = await close.call(c.key, `/activity/call/${encodeURIComponent(id)}/`, { _fields: 'id,recording_transcript' });
    return (r.recording_transcript?.utterances || []).map((u) => `${u.speaker_label}${u.speaker_side ? ` (${u.speaker_side})` : ''}: ${u.text}`).join('\n');
  },
};

// CloudTalk: the dialler. Each day's calls for every agent, so dials and connections count even when they never reach the CRM.
// The key is the Access Key ID and Secret joined by a colon. Times come back in UTC, and CloudTalk allows 60 requests a minute per company.
const utc = (v) => (v && !/(Z|[+-]\d\d:?\d\d)$/.test(v) ? String(v).replace(' ', 'T') + 'Z' : v);
const cloudtalk = {
  name: 'CloudTalk', keyName: 'Access Key ID', access: 'An admin has to make the key, and the account needs the Essential plan or higher.', pair: true,
  call: (key, path, q) => get(cloudtalk, `${base('CLOUDTALK', 'https://my.cloudtalk.io')}/api${path}?${new URLSearchParams(q)}`, { Authorization: 'Basic ' + Buffer.from(key).toString('base64'), 'User-Agent': 'paidcoaching-portal' }),
  agent: (a = {}) => ({ name: str(a.fullname || a.name || [a.firstname, a.lastname].filter(Boolean).join(' ')), email: low(a.email) }),
  users(c) {
    return c.memo.users ??= (async () => {
      const m = new Map();
      for (let page = 1; page <= 10; page++) { const r = (await cloudtalk.call(c.key, '/agents/index.json', { limit: 1000, page })).responseData || {}; for (const x of list(cloudtalk, r.data || [])) { const a = x.Agent || x; m.set(String(a.id), cloudtalk.agent(a)); } if (!(r.pageCount > page)) break; }
      return m;
    })();
  },
  async check(key) {
    need(/^[\x21-\x39\x3b-\x7e]+:[\x21-\x39\x3b-\x7e]+$/.test(key), 'Paste both the Access Key ID and the Access Key Secret.');
    const n = (await cloudtalk.users({ key, memo: {} })).size; return { label: `${n} ${n === 1 ? 'agent' : 'agents'}` };
  },
  first: (r) => ({ step: 'day', day: r.from }),
  async page(c, at, r) {
    const users = await cloudtalk.users(c), dials = [], fmt = (t) => new Date(t).toISOString().slice(0, 19).replace('T', ' ');
    for (let page = 1; page <= 20; page++) {
      const got = (await cloudtalk.call(c.key, '/calls/index.json', { date_from: fmt(dayStart(at.day)), date_to: fmt(dayStart(addDays(at.day, 1)) - 1000), limit: 1000, page })).responseData || {};
      for (const x of list(cloudtalk, got.data || [])) {
        const d = x.Cdr || {}, t = ms(utc(d.started_at)), secs = Number(d.talking_time ?? d.billsec) || 0; if (!t || dayOf(t) !== at.day || d.type === 'internal') continue;
        dials.push({ id: String(d.id), at: t, out: d.type === 'outgoing', secs, answered: (!!d.answered_at || secs > 0) && secs >= 30, user: users.get(String(d.user_id ?? x.Agent?.id)) || cloudtalk.agent(x.Agent), phone: str(d.public_external) });
      }
      if (!(got.pageCount > page)) break;
    }
    return { dialer: { day: at.day, dials, staff: [...users.values()] }, next: at.day < r.today ? { step: 'day', day: addDays(at.day, 1) } : null };
  },
};

// Fathom limits how many requests a key can make each minute, so they go out one at a time with a pause between.
let fathomNext = 0;
async function fathomTurn() {
  const gap = Number(process.env.FATHOM_GAP ?? 1100), at = Math.max(Date.now(), fathomNext); fathomNext = at + gap;
  if (at > Date.now()) await new Promise((done) => setTimeout(done, at - Date.now()));
}
const fathom = {
  reach: 4, // days: how far back the first update goes
  name: 'Fathom', access: 'Make a new API key in Fathom’s settings.',
  call: async (key, path) => { await fathomTurn(); return get(fathom, `${base('FATHOM', 'https://api.fathom.ai')}/external/v1${path}`, { 'X-Api-Key': key }); },
  async check(key) { const r = await fathom.call(key, '/meetings'), by = list(fathom, r.items)[0]?.recorded_by; return { label: by ? `last recording by ${str(by.name)}` : 'no recordings yet' }; },
  first: (r) => ({ step: 'list', from: new Date(dayStart(r.from)).toISOString(), cursor: '' }),
  async page(c, at) {
    const r = await fathom.call(c.key, `/meetings?${new URLSearchParams({ created_after: at.from, ...(at.cursor ? { cursor: at.cursor } : {}) })}`);
    const recordings = list(fathom, r.items).map((m) => ({
      id: String(m.recording_id), at: ms(m.scheduled_start_time) || ms(m.recording_start_time) || ms(m.created_at), title: str(m.meeting_title || m.title), url: /^https:\/\/([\w-]+\.)*fathom\.video\//.test(m.share_url || '') ? m.share_url : '',
      by: { name: str(m.recorded_by?.name), email: low(m.recorded_by?.email) }, guests: (m.calendar_invitees || []).filter((p) => p.is_external).slice(0, 10).map((p) => ({ name: str(p.name), email: low(p.email) })),
    })).filter((x) => x.at);
    return { recordings, next: r.next_cursor ? { ...at, cursor: r.next_cursor } : { step: 'match' } };
  },
  async transcript(c, id) { return ((await fathom.call(c.key, `/recordings/${encodeURIComponent(id)}/transcript`).catch((e) => { if (e.code === 404) return {}; throw e; })).transcript || []).map((x) => `${x.speaker?.display_name || 'Speaker'}: ${x.text}`).join('\n'); },
};

const meta = {
  name: 'Meta Ads', access: 'The token needs ads_read, and its system user needs access to this ad account.',
  fail(status, body) {
    const n = body?.error?.code; if (n === 190) return 'Meta didn’t accept that token. It may have expired. Make a system user token that never expires.';
    if ([10, 100, 200, 294].includes(n)) return `Meta wouldn’t open that ad account. Check the account ID. ${this.access}`;
    if ([4, 17, 613, 80000, 80004].includes(n)) return 'Meta asked us to slow down. It will try again in a few minutes.';
  },
  call: (key, path, q) => get(meta, `${base('META', 'https://graph.facebook.com')}/v26.0/${path}?${new URLSearchParams(q)}`, { Authorization: `Bearer ${key}` }),
  insights: (c, from, to, after) => meta.call(c.key, `act_${c.extra.account}/insights`, { level: 'campaign', time_increment: 1, time_range: JSON.stringify({ since: from, until: to }), fields: 'campaign_name,spend,impressions,inline_link_clicks,actions', limit: 500, ...(after ? { after } : {}) }),
  async check(key, extra) {
    const account = /(?:act[_=])?(\d{6,20})/.exec(extra.account || '')?.[1]; need(account, 'Add the ad account ID. It’s the long number next to the account’s name in Ads Manager.');
    const a = await meta.call(key, `act_${account}`, { fields: 'name,currency' }), t = dayOf(Date.now());
    need(a.currency === 'USD', `That ad account spends in ${str(a.currency)}. The portal only counts US dollars, so it can’t be added.`);
    await meta.insights({ key, extra: { account } }, t, t); return { label: str(a.name), account };
  },
  first: (r) => ({ step: 'all', from: r.from, to: r.today }),
  async page(c, at) {
    const sums = new Map();
    for (let after = '', n = 0; n < 20; n++) {
      const r = await meta.insights(c, at.from, at.to, after);
      for (const x of list(meta, r.data)) {
        const k = `${FUNNEL}|${x.date_start}`, s = sums.get(k) || { spend: 0, shown: 0, clicks: 0, video: 0, visits: 0 }, act = (t) => Number((x.actions || []).find((a) => a.action_type === t)?.value) || 0;
        s.spend += Number(x.spend) || 0; s.shown += Number(x.impressions) || 0; s.clicks += Number(x.inline_link_clicks) || 0; s.video += act('video_view'); s.visits += act('landing_page_view'); sums.set(k, s);
      }
      after = r.paging?.next && r.paging.cursors?.after; if (!after) break;
    }
    const share = (a, b, by) => (b ? cents(a / b * by) : null);
    return { funnel: [...sums].flatMap(([k, s]) => [['meta', cents(s.spend)], ['clicks', s.clicks], ['visits', s.visits], ['cpm', share(s.spend, s.shown, 1000)], ['ctr', share(s.clicks, s.shown, 100)], ['hook', s.video ? share(s.video, s.shown, 100) : null]].map(([m, n]) => [`${k}|${m}`, n])), next: null };
  },
};

const typeform = {
  name: 'Typeform', access: 'Make a new token with Forms: Read and Responses: Read.',
  call: (key, path, q) => get(typeform, `${base('TYPEFORM', 'https://api.typeform.com')}${path}?${new URLSearchParams(q)}`, { Authorization: `Bearer ${key}` }),
  async check(key, extra) {
    const all = list(typeform, (await typeform.call(key, '/forms', { page_size: 200 })).items), ids = [...new Set((extra.form || '').split(/[\s,]+/).filter(Boolean).map((x) => /(?:\/(?:to|form)\/)?([A-Za-z0-9]{5,12})(?:[/?#]|$)/.exec(x)?.[1] || x))];
    const forms = ids.length ? ids.map((id) => all.find((f) => f.id === id)) : all;
    need(forms.length, 'There are no forms in that Typeform account.'); need(forms.every(Boolean), 'That form isn’t in this Typeform account. Paste the link people open to fill it in.');
    need(forms.length <= 5, `This account has ${forms.length} forms. Paste the link of the application form, so the others aren’t counted.`);
    await typeform.call(key, `/forms/${forms[0].id}/responses`, { page_size: 1 });
    return { label: forms.map((f) => str(f.title)).join(', ').slice(0, 200), forms: forms.map((f) => ({ id: f.id, title: str(f.title) })) };
  },
  first: (r) => ({ step: 'all', from: r.from }),
  // Each response's answers as [question, kind, value]: kind is choice, number or text.
  async questions(c, form) {
    const KIND = { multiple_choice: 'choice', dropdown: 'choice', yes_no: 'choice', picture_choice: 'choice', ranking: 'choice', opinion_scale: 'number', rating: 'number', number: 'number', nps: 'number', short_text: 'text', long_text: 'text' };
    const flat = (fields) => (fields || []).flatMap((f) => (f.properties?.fields ? flat(f.properties.fields) : [f]));
    const def = await typeform.call(c.key, `/forms/${form.id}`, {}).catch((e) => { if (e instanceof Stop) return {}; throw e; });
    return new Map(flat(def.fields).filter((f) => KIND[f.type] && !PRIVATE.test(f.title || '')).map((f, i) => [f.id, { q: plain(f.title), kind: KIND[f.type], i }]));
  },
  answers(qs, x) {
    const v = (a) => (a.choice ? a.choice.label || a.choice.other : a.choices ? [...(a.choices.labels || []), ...(a.choices.other ? [a.choices.other] : [])] : a.type === 'boolean' ? (a.boolean ? 'Yes' : 'No') : a.number ?? a.text);
    return (x.answers || []).map((a) => [qs.get(a.field?.id), v(a)]).filter(([q, val]) => q && val != null && val !== '').sort((a, b) => a[0].i - b[0].i)
      .map(([q, val]) => [q.q, q.kind, Array.isArray(val) ? val.map((y) => str(y).slice(0, 120)).slice(0, 20) : q.kind === 'number' ? Number(val) : str(val).slice(0, q.kind === 'text' ? 600 : 120)]);
  },
  async page(c, at) {
    const answers = [], out = new Map(), add = (form, at1, m) => { const t = ms(at1), day = t && dayOf(t); if (!day || day < at.from) return; const k = `${FUNNEL}|${day}|${m}`; out.set(k, (out.get(k) || 0) + 1); }, since = new Date(dayStart(at.from)).toISOString().slice(0, 19);
    const read = async (form, type) => {
      const all = new Map();
      for (let before = '', n = 0; n < 10; n++) {
        const items = list(typeform, (await typeform.call(c.key, `/forms/${form.id}/responses`, { response_type: type, page_size: 1000, since, ...(before ? { before } : {}) })).items), had = all.size;
        for (const x of items) all.set(x.token, x);
        if (items.length < 1000 || all.size === had) break; before = items.at(-1).token;
      }
      return [...all.values()];
    };
    for (const form of c.extra.forms) {
      const done = await read(form, 'completed'), qs = await typeform.questions(c, form); for (const x of done) { add(form, x.submitted_at, 'submitted'); add(form, x.landed_at, 'started'); const a = typeform.answers(qs, x), t = ms(x.submitted_at); if (a.length && t) answers.push([`tf:${x.token}`, t, a]); }
      const seen = new Set(done.map((x) => x.token)); for (const x of await read(form, 'started')) if (!seen.has(x.token)) add(form, x.landed_at, 'started');
    }
    return { funnel: [...out], answers, next: null };
  },
};

const vturb = {
  name: 'VTurb', access: 'Make a new key at app.vturb.com/settings/analytics-api.',
  fail(status, out) { if (status === 401 && (out?.code || /does not have access/i.test(out?.error || ''))) return 'VTurb says this account or plan can’t use the Analytics API. Check the plan with VTurb.'; },
  call: (key, path, body) => get(vturb, `${base('VTURB', 'https://analytics.vturb.com')}${path}`, { 'X-Api-Token': key, 'X-Api-Version': 'v1', 'User-Agent': 'client-portal/1.0' }, body),
  days: (c, id, from, to) => vturb.call(c.key, '/sessions/stats_by_day', { player_id: id, start_date: `${from} 00:00:00`, end_date: `${to} 23:59:59`, timezone: ZONE }),
  async check(key, extra) {
    need(!/^vt_/i.test(key), 'That token is for managing videos, not for stats. VTurb has a separate key for stats: go to app.vturb.com/settings/analytics-api, generate a key there and paste that one.');
    const all = list(vturb, await vturb.call(key, '/players/list')), names = all.slice(0, 8).map((p) => str(p.name)).join(', ');
    const find = (v, what) => { const x = low(v), hit = all.filter((p) => low(p.id) === x || low(p.name) === x), near = hit.length ? hit : all.filter((p) => low(p.name).includes(x)); need(near.length === 1, near.length ? `More than one video matches “${str(v)}”. Type its full name.` : `There’s no video called “${str(v)}”. Yours include: ${names}.`); return near[0]; };
    need(all.length, 'There are no videos in that VTurb account.'); need(extra.video || all.length === 1, `Type the name of the sales video. Yours include: ${names}.`);
    const main = extra.video ? find(extra.video) : all[0], thanks = extra.confirm ? find(extra.confirm) : null, t = dayOf(Date.now());
    list(vturb, await vturb.days({ key }, main.id, t, t)); return { label: str(main.name), player: main.id, ...(thanks ? { thanks: thanks.id } : {}) };
  },
  first: (r) => ({ step: 'all', from: r.from, to: r.today }),
  async page(c, at) {
    const day = (x) => str(x.date_key).slice(0, 10), rate = (n) => (n == null ? null : cents(Math.min(100, n))), out = [];
    for (const x of list(vturb, await vturb.days(c, c.extra.player, at.from, at.to))) {
      const seen = x.total_viewed_device_uniq ?? x.total_viewed, played = x.total_started_device_uniq ?? x.total_started;
      out.push([`VSL|${day(x)}|vslVisits`, seen], [`VSL|${day(x)}|play`, seen ? rate(played / seen * 100) : null], [`VSL|${day(x)}|engage`, played ? rate(x.engagement_rate) : null]);
    }
    if (c.extra.thanks) for (const x of list(vturb, await vturb.days(c, c.extra.thanks, at.from, at.to))) out.push([`VSL|${day(x)}|confirm`, x.total_started ? rate(x.engagement_rate) : null]);
    return { funnel: out, next: null };
  },
};

// A page or form on the client's own site. web/track.js counts on the page, connections.collect keeps the counts,
// and this brings them into Funnel metrics like any other service.
const SITE = /^site_[a-f0-9]{24}$/;
const custom = {
  name: 'Custom page or form', keyName: 'site code',
  check(key, extra) { need(SITE.test(key), 'Bad request.'); return { site: key, ...(extra.page ? { label: str(extra.page).slice(0, 120) } : {}) }; },
  first: (r) => ({ step: 'all', from: r.from }),
  async page(c, at) { return { funnel: (await db.all('SELECT day, k, n FROM hits WHERE site=$1 AND day>=$2', c.extra.site, at.from)).map((x) => [`VSL|${x.day}|${x.k}`, Number(x.n)]), next: null }; },
};

// ---------- places to post ----------
async function send(s, url, body) {
  let r; try { r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), redirect: 'error', signal: AbortSignal.timeout(10000) }); } catch { throw new Stop(502, `${s.name} couldn’t be reached. Try again in a minute.`); }
  if (!r.ok) throw new Stop(400, r.status === 429 ? `${s.name} asked us to slow down. Try again in a minute.` : `${s.name} didn’t accept that webhook. It may have been deleted. Make a new one and replace it here.`);
}
const hello = (name, what = 'Handoffs') => `${what} for ${name} will be posted here by the paidcoaching.com portal.`;
const target = (extra) => need(!extra.target || (Number(extra.target) >= 1 && Number(extra.target) <= 500), 'Confirmed calls you want each day has to be a number from 1 to 500.');
// Turns bulletin.js's text into Slack's: one star for bold, no backslashes, and tags only for the people listed.
const HTML = { '&': '&amp;', '<': '&lt;', '>': '&gt;' };
const slackText = (text, users) => text.replace(/<@(\w+)>|\\(.)|\*\*|[&<>]/g, (all, id, kept) => (id ? (users.includes(id) ? all : '') : kept ? (/[*~`]/.test(kept) ? '' : HTML[kept] || kept) : all === '**' ? '*' : HTML[all]));
// ---------- handoff posts ----------
// h: { name, closer, closerId (Discord), closerSlack, setter, phone, when, checks: [[label, done]], money, heat, setOn, answers: [[question, answer]] }
const ICONS = [[/pain|problem|struggl/i, '😣'], [/goal|desire/i, '🎯'], [/why now|urgen/i, '⏰'], [/red flag|objection|concern/i, '🚩'], [/income|money|invest|budget/i, '💰'], [/situation|background/i, '🧭'], [/tried/i, '🔁'], [/decision|partner|spouse/i, '👥'], [/book|find us|found us/i, '📌'], [/note|else|anything/i, '📝']];
const CHECKS = [[/asset|resource|vid/i, '🎬'], [/page/i, '📄'], [/confirm/i, '🗓️'], [/hype|excite/i, '🚀'], [/calendar|event|invite/i, '📆'], [/group|gc\b|chat/i, '💬']];
const iconOf = (list, text, or) => (list.find(([re]) => re.test(text)) || [0, or])[1], fires = (n) => '🔥'.repeat(Math.max(1, Math.ceil(n / 2))), cut = (s, n) => (s.length > n ? s.slice(0, n - 1) + '…' : s);
function readiness(h) {
  const open = h.checks.filter(([, on]) => !on).length;
  if (!h.checks.length) return null;
  return open ? { ready: false, head: '⚠️ Not ready yet', sub: `${open} of ${h.checks.length} pre-call ${h.checks.length === 1 ? 'check is' : 'checks are'} still open.` } : { ready: true, head: '✅ Ready to close', sub: 'All pre-call checks passed — green light.' };
}
const setIcon = (v) => (/text/i.test(v) ? '💬' : '📞');
const whoLine = (h, b) => [h.phone && `📞 ${b(h.phone)}`, `🤝 ${h.setter ? `Set by ${b(h.setter)}` : 'Self-set'}`].filter(Boolean).join('  ·  ');

// Only the real Slack and Discord addresses are accepted, so a saved webhook can't point the server anywhere else.
const slack = {
  name: 'Slack', push: true, keyName: 'webhook',
  url(key) { const m = /^https:\/\/hooks\.slack\.com(\/services\/[A-Za-z0-9/]{20,100})$/.exec(key); need(m, 'Paste the webhook URL. It starts with https://hooks.slack.com/services/.'); return base('SLACK', 'https://hooks.slack.com') + m[1]; },
  async check(key, extra, client) { target(extra); await send(this, this.url(key), { text: slackText(hello(client, this.about), []) }); return {}; },
  say(key, text, users = []) { return send(this, this.url(key), { text: slackText(text, users) }); },
  post(key, title, text) { const safe = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); return send(this, this.url(key), { text: `*${safe(title)}*\n${safe(text)}` }); },
  handoff(key, h) {
    const safe = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/[*_~`]/g, ''), b = (s) => `*${safe(s)}*`, r = readiness(h);
    const scores = [h.money && `💰 Money read ${b(h.money)}`, h.heat && `🔥 Heat ${b(h.heat + '/10')} ${fires(h.heat)}`, h.setOn && `📡 Set on ${setIcon(h.setOn)} ${safe(h.setOn)}`, h.bucket && `🏷️ ${b(h.bucket)}`].filter(Boolean).join('  ·  ');
    const tag = /^[UW][A-Z0-9]{6,20}$/.test(h.closerSlack || '') ? `<@${h.closerSlack}> ` : '';
    const text = [`${tag}🔥 *New setter handoff — ${safe(h.name)}*`, r && `\n*${r.head}*\n${r.sub}`, '', whoLine(h, b), scores, h.checks.length && h.checks.map(([l, on]) => `${on ? '✅' : '❌'} ${safe(l)}`).join('   '), `📅 *Call:* ${safe(h.when)}${h.closer ? ` with ${safe(h.closer)}` : ''}`,
      ...h.answers.map(([q, a]) => `\n*${iconOf(ICONS, q, '💬')} ${safe(q)}*\n${safe(cut(a, 1500))}`)].filter((x) => x || x === '').join('\n');
    return send(this, this.url(key), { text });
  },
};
const discord = {
  name: 'Discord', push: true, keyName: 'webhook',
  url(key) { const m = /^https:\/\/(?:(?:ptb|canary)\.)?discord(?:app)?\.com(\/api\/webhooks\/\d{10,30}\/[\w-]{30,120})$/.exec(key); need(m, 'Paste the webhook URL. It starts with https://discord.com/api/webhooks/.'); return base('DISCORD', 'https://discord.com') + m[1]; },
  async check(key, extra, client) {
    target(extra);
    await send(this, this.url(key), { content: hello(client, this.about).slice(0, 1900), allowed_mentions: { parse: [] } }); return {};
  },
  post(key, title, text) { return this.say(key, `**${title}**\n${text}`); },
  // One embed, like a card: whether the call is ready, the scores and checks side by side, then what the closer needs to read.
  handoff(key, h) {
    const md = (s) => String(s).replace(/([*_~`|\\])/g, '\\$1').replace(/^(#{1,3} |> |-# )/gm, '\\$1'), b = (s) => `**${md(s)}**`, r = readiness(h), field = (name, value, inline = true) => ({ name: cut(name, 256), value: cut(value || '—', 1024), inline });
    const fields = [h.money && field('💰 Money Read', String(h.money)), h.heat && field('🔥 Heat Score', `${h.heat}/10 ${fires(h.heat)}`), h.setOn && field('📡 Set On', `${setIcon(h.setOn)} ${md(h.setOn)}`), h.bucket && field('🏷️ Lead Bucket', md(h.bucket)),
      field('📅 Call', md(h.when) + (h.closer ? ` with ${md(h.closer)}` : '')), ...h.checks.map(([l, on]) => field(`${iconOf(CHECKS, l, '☑️')} ${l}`, on ? '✅ Yes' : '❌ No'))].filter(Boolean);
    let room = 5200 - fields.reduce((n, f) => n + f.name.length + f.value.length, 0);
    for (const [q, a] of h.answers) { if (fields.length >= 25 || room < 120) break; const f = field(`${iconOf(ICONS, q, '💬')} ${q}`, md(cut(a, Math.min(1000, room - q.length - 10))), false); room -= f.name.length + f.value.length; fields.push(f); }
    const tag = /^\d{15,25}$/.test(h.closerId || '') ? h.closerId : '';
    return send(this, this.url(key), {
      content: `${tag ? `<@${tag}> ` : h.closer ? `${b(h.closer)} ` : ''}🔥 New setter handoff — ${b(h.name)}`.slice(0, 1900), allowed_mentions: { parse: [], ...(tag ? { users: [tag] } : {}) },
      embeds: [{ color: !r ? 0x4a6cf0 : r.ready ? 0x34c759 : 0xff9f0a, title: cut(`🔥 ${h.name}`, 256), description: cut([r && `## ${r.head}\n${r.sub}\n`, whoLine(h, b)].filter(Boolean).join('\n'), 1000), fields }],
    });
  },
  async say(key, text, users = []) { // Discord takes 2,000 characters at a time. Only the people listed can be tagged, whatever the text says.
    let part = ''; const parts = [];
    for (const line of text.split('\n').flatMap((l) => l.match(/.{1,1800}/gs) || [''])) { if (part.length + line.length > 1900) { parts.push(part); part = line; } else part += (part && '\n') + line; }
    for (const content of [...parts, part]) await send(this, this.url(key), { content, allowed_mentions: { parse: [], ...(users.length ? { users: users.filter((u) => content.includes(`<@${u}>`)).slice(0, 100) } : {}) } });
  },
};
// The other channels, on Discord and on Slack. Each has its own webhook, and bulletin.js writes what they say.
const CHANNELS = { ops: ['#sales-ops', 'Sales updates'], board: ['#leaderboard-updates', 'Leaderboard updates'], cal: ['#tomorrow-calendar', 'Tomorrow’s calendar'], wins: ['#wins', 'Wins'], eod: ['#eod-sales-overview', 'The end of day sales overview'] };
const channels = Object.fromEntries(Object.entries({ discord, slack }).flatMap(([app, s]) => Object.entries(CHANNELS).map(([k, [name, about]]) => [app + k, { ...s, name: `${s.name} ${name}`, about }])));
// Problems with the portal itself, for every client: a broken connection, a refused key, a plan that has run out.
const discordalerts = { ...discord, name: 'Discord #org-notis', shared: true, async check(key) { await send(this, this.url(key), { content: 'Problems with the paidcoaching.com portal will be posted here: a broken connection, a refused key or a plan that has run out.', allowed_mentions: { parse: [] } }); return {}; } };
const claude = { name: 'Claude', push: true, shared: true, async check(key) { need(/^sk-ant-/.test(key), 'A Claude API key starts with sk-ant-.'); await reader.check(key); return {}; } };

module.exports = { PRIVATE, calendly, ghl, close, cloudtalk, fathom, meta, typeform, vturb, custom, SITE, slack, discord, ...channels, discordalerts, claude, CALENDARS: ['calendly', 'ghl', 'close'] };
