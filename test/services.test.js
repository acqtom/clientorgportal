// Stand-ins for the calendar, CRM, recording, ads, form, video, chat and Claude services, shaped like their documented answers.
const test = require('node:test'), assert = require('node:assert/strict');
const { spawn } = require('node:child_process'), fs = require('node:fs'), os = require('node:os'), http = require('node:http'), path = require('node:path');
const { dayOf, clockOf, wall, dayStart } = require('../common.js'), { addDays } = require('../web/calc.js');

test('clock times in the reporting timezone, across daylight saving', () => {
  assert.equal(new Date(dayStart('2026-12-20')).toISOString(), '2026-12-20T05:00:00.000Z'); assert.equal(new Date(dayStart('2026-07-01')).toISOString(), '2026-07-01T04:00:00.000Z');
  assert.equal(dayStart('2026-11-02') - dayStart('2026-11-01'), 25 * 36e5); assert.equal(clockOf(wall('2026-12-20T15:30:00')), '15:30'); assert.equal(dayOf(dayStart('2026-12-20') - 1), '2026-12-19');
});

test('calls, leads, recordings, handoffs and funnel numbers', async (t) => {
  const now = Date.now(), DAY = 864e5, today = dayOf(now), soon = wall(`${addDays(today, 2)}T15:00:00`), iso = (n) => new Date(n).toISOString(), IB = 'investors-blueprint';
  const noon = wall(`${addDays(today, -1)}T12:00:00`), yesterday = dayOf(noon), talkText = 'I make about nine thousand a month and I want to quit my job by summer. '.repeat(5);
  const S = { seen: [], posts: [], asked: [], events: [], invitees: {}, recordings: [], ghlEvents: [], verdict: { sales_call: true, outcome: 'Closed', offer_made: true, deal_value: 5000, plan: 'deposit', summary: 'Bought after a price objection.', lead: { who: 'Runs a small agency', problems: ['No steady leads', '', 'x'.repeat(200)], desires: ['Steady $20k months'], objections: ['Price'], qualification: 8, why: 'Has the budget' } }, claudeDown: false, postFails: false, transcriptReady: true, spend: 100 };
  const event = (id, at, o) => S.events.push({ uri: `https://api.calendly.com/scheduled_events/${id}`, name: 'Strategy call', status: 'active', start_time: iso(at), created_at: iso(noon), updated_at: 'u1', event_memberships: [{ user_name: 'Ben Carter', user_email: 'ben@x.co' }], ...o });
  const invitee = (id, email, o) => { S.invitees[id] = { uri: `https://api.calendly.com/scheduled_events/${id}/invitees/i-${id}`, email, name: email.split('@')[0] + ' Smith', status: 'active', questions_and_answers: [{ question: 'Phone number', answer: '+1 305 555 0100' }], rescheduled: false, old_invitee: null, new_invitee: null, no_show: null, ...o }; };
  const fake = http.createServer(async (req, res) => {
    let raw = ''; for await (const d of req) raw += d; const body = raw ? JSON.parse(raw) : null, u = new URL(req.url, 'http://x'), q = u.searchParams, p = u.pathname, h = req.headers;
    const send = (b, s = 200) => { res.writeHead(s, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(b)); }; S.seen.push(`${req.method} ${req.url}`);
    if (p.startsWith('/calendly')) {
      if (!['Bearer calendly-good', `Bearer ${'eyJ' + 'a'.repeat(3000)}`].includes(h.authorization)) return send({}, 401);
      if (p.endsWith('/users/me')) return send({ resource: { name: 'Ana Admin', uri: 'https://api.calendly.com/users/me1', current_organization: 'https://api.calendly.com/organizations/o1' } });
      if (p.endsWith('/event_types')) return S.noTypes ? send({}, 403) : send({ collection: S.types, pagination: {} });
      const m = /scheduled_events\/([\w-]+)\/invitees/.exec(p); if (m) return send({ collection: [S.invitees[m[1]]], pagination: {} });
      const at = S.events.filter((e) => e.start_time >= (q.get('min_start_time') || '') && e.start_time <= (q.get('max_start_time') || '9')), i = +q.get('page_token') || 0, n = +q.get('count');
      return send({ collection: at.slice(i, i + n), pagination: { next_page_token: at.length > i + n ? String(i + n) : null } });
    }
    if (p.startsWith('/ghl')) {
      if (h.authorization !== 'Bearer pit-good-token' || !h.version) return send({}, 401);
      const c1 = { id: 'con1', firstName: 'Ana', lastName: 'Smith', email: 'ana@x.co', phone: '+13055550100', dateAdded: iso(noon), assignedTo: 'u1' }, c2 = { id: 'con2', contactName: 'Bo Lee', email: 'bo@x.co', dateAdded: iso(noon + 6e4), assignedTo: 'u1' };
      if (p.endsWith('/locations/LOC1234567890')) return send({ location: { name: 'IB Funding', timezone: 'America/Chicago' } });
      if (p.endsWith('/calendars/')) return send({ calendars: [{ id: 'cal1', name: 'Sales calls' }, { id: 'cal2', name: 'Onboarding' }] });
      if (p.endsWith('/calendars/events')) return send({ events: q.get('calendarId') === 'cal1' ? S.ghlEvents : [{ id: 'onb', contactId: 'con2', startTime: iso(soon), appointmentStatus: 'confirmed' }] });
      if (p.endsWith('/users/')) return send({ users: [{ id: 'u1', name: 'Alonzo Diaz', email: 'alonzo@x.co' }, { id: 'u2', name: 'Ben Carter', email: 'ben@x.co' }] });
      if (p.endsWith('/contacts/search')) { const v = body.filters[0].value; return send({ contacts: [c1, c2].filter((c) => c.dateAdded >= v.gte && c.dateAdded <= v.lte) }); }
      if (p.endsWith('/contacts/search/duplicate')) { S.dupes = (S.dupes || 0) + 1; return send({ contact: q.get('email') === 'bo@x.co' || q.get('number') === '+13055550177' ? { id: 'con2' } : null }); }
      if (p.endsWith('/messages/export') && q.get('contactId')) return send({ messages: (S.rang || []).filter((x) => x.dateAdded >= q.get('startDate') && x.dateAdded <= q.get('endDate')), nextCursor: null });
      if (p.includes('/contacts/con')) return send({ contact: p.endsWith('con1') ? c1 : c2 });
      if (p.endsWith('/messages/export')) return send({ messages: [['m1', 'con1', 12e4, 300, 'completed'], ['m2', 'con1', 36e5, 0, 'no-answer'], ['m3', 'con9', 2 * 36e5, 45, 'completed'], ['m4', 'con9', 3 * 36e5, 10, 'completed']].map(([id, contactId, after, callDuration, callStatus]) => ({ id, contactId, userId: 'u1', direction: 'outbound', dateAdded: iso(noon + after), meta: { call: { duration: callDuration, status: callStatus } } })).filter((m) => m.dateAdded >= q.get('startDate') && m.dateAdded <= q.get('endDate')), nextCursor: null });
      if (p.endsWith('/transcription')) return S.transcriptReady ? send([{ mediaChannel: 2, startTime: 5, transcript: talkText }, { mediaChannel: 1, startTime: 1, transcript: 'Hi Ana, what made you book?' }]) : send({}, 404);
    }
    if (p.startsWith('/close')) {
      if (h.authorization !== 'Basic ' + Buffer.from('api_goodkey:').toString('base64')) return send({}, 401);
      const lead = { id: 'lead_1', display_name: 'Cy Young', date_created: iso(noon), created_by: 'user_1', contacts: [{ name: 'Cy Young', emails: [{ email: 'cy@x.co' }], phones: [{ phone: '+13055550133' }] }] };
      if (p.endsWith('/me/')) return send({ email: 'a@x.co', organizations: [{ name: 'IB Close' }] });
      if (p.endsWith('/user/')) return send({ data: [{ id: 'user_1', first_name: 'Alonzo', last_name: 'Diaz', email: 'alonzo@x.co' }, { id: 'user_2', first_name: 'Ben', last_name: 'Carter', email: 'ben@x.co' }], has_more: false });
      if (p.endsWith('/data/search/')) { const r = body.query.queries[1].condition; return send({ data: lead.date_created >= r.on_or_after.value && lead.date_created < r.before.value ? [lead] : [], cursor: null }); }
      if (p.endsWith('/activity/call/')) return send({ data: q.get('date_created__gte') && noon >= Date.parse(q.get('date_created__gte')) && noon <= Date.parse(q.get('date_created__lte')) ? [{ id: 'acti_1', date_created: iso(noon + 6e4), direction: 'outbound', disposition: 'answered', duration: 200, user_id: 'user_1', lead_id: 'lead_1', remote_phone: '+13055550133' }] : [], has_more: false });
      if (p.endsWith('/activity/meeting/')) return send({ data: q.get('starts_at__gte') ? [{ id: 'actm_1', lead_id: 'lead_1', title: 'Sales call', starts_at: iso(soon), date_created: iso(noon), user_id: 'user_2', status: 'upcoming', attendees: [{ email: 'ben@x.co', user_id: 'user_2' }, { email: 'cy@x.co', name: 'Cy Young', user_id: null }] }] : [], has_more: false });
      if (p.includes('/lead/')) return send(lead);
      if (p.includes('/activity/call/acti_1')) return send({ id: 'acti_1', recording_transcript: { utterances: [{ speaker_label: 'Cy', speaker_side: 'contact', text: talkText }] } });
    }
    if (p.startsWith('/fathom')) {
      if (h['x-api-key'] !== 'fathom-good') return send({}, 401);
      if (p.includes('/recordings/21/')) return send({ transcript: [{ speaker: { display_name: 'Ben' }, text: 'Hello? Can you hear me?', timestamp: '00:00:01' }] }); if (p.includes('/recordings/22/')) return send({}, 404);
      if (p.endsWith('/transcript')) return send({ transcript: [{ speaker: { display_name: 'Ana' }, text: talkText, timestamp: '00:00:01' }] });
      if (S.fathomBusy) return send({}, 429); if (q.get('created_after')) S.fathomFrom = q.get('created_after');
      return send({ items: S.recordings.filter((x) => !q.get('created_after') || x.created_at >= q.get('created_after')), next_cursor: null });
    }
    if (p.startsWith('/meta')) {
      if (h.authorization !== 'Bearer meta-good-token') return send({ error: { code: 190 } }, 400); assert.ok(!req.url.includes('meta-good'));
      if (p.endsWith('/act_1234567890')) return send({ name: 'IB Ads', currency: 'USD' }); if (p.endsWith('/act_5555555555')) return send({ name: 'EU', currency: 'EUR' }); if (!p.endsWith('/act_1234567890/insights')) return send({ error: { code: 100 } }, 400);
      const row = (campaign_name, spend) => ({ campaign_name, date_start: yesterday, spend: String(spend), impressions: '1000', inline_link_clicks: '20', actions: [{ action_type: 'video_view', value: '300' }, { action_type: 'landing_page_view', value: '15' }] });
      return send({ data: [row('VSL A', S.spend), row('VSL B', 50), row('June WEBINAR', 70)], paging: { cursors: { after: 'x' } } });
    }
    if (p.startsWith('/typeform')) {
      if (h.authorization !== 'Bearer tfp_goodtoken') return send({}, 401); if (p.endsWith('/forms')) return send({ items: [{ id: 'abc123XY', title: 'Application' }, { id: 'zzz999ZZ', title: 'Feedback' }] });
      if (/\/forms\/\w+$/.test(p)) return send({ fields: [{ id: 'f1', title: 'What is your *name*?', type: 'short_text' }, { id: 'f2', title: 'Monthly income', type: 'multiple_choice' }, { id: 'g', title: 'About you', type: 'group', properties: { fields: [{ id: 'f3', title: 'Biggest challenge, {{field:f1}}?', type: 'long_text' }, { id: 'f4', title: 'Best email', type: 'email' }] } }, { id: 'f5', title: 'How ready are you?', type: 'opinion_scale' }] });
      const said = { t1: [{ field: { id: 'f1' }, type: 'text', text: 'Jordan' }, { field: { id: 'f2' }, type: 'choice', choice: { label: '$5k-$10k' } }, { field: { id: 'f3' }, type: 'text', text: 'No steady leads' }, { field: { id: 'f4' }, type: 'email', email: 'j@x.co' }, { field: { id: 'f5' }, type: 'number', number: 8 }], t2: [{ field: { id: 'f2' }, type: 'choice', choice: { label: '$5k-$10k' } }, { field: { id: 'f5' }, type: 'number', number: 6 }] };
      const r = (token, done) => ({ token, landed_at: iso(noon), submitted_at: done ? iso(noon + 6e4) : '0001-01-01T00:00:00Z', answers: said[token] }); return send({ total_items: 2, items: q.get('response_type') === 'started' ? [r('t3'), r('t4')] : [r('t1', 1), r('t2', 1)] });
    }
    if (p.startsWith('/vturb')) {
      assert.equal(h['user-agent'], 'client-portal/1.0'); if (h['x-api-token'] === 'vturb-noplan') return send({ error: 'no', code: 516 }, 401); if (h['x-api-token'] !== 'vturb-good' || h['x-api-version'] !== 'v1') return send({ error: 'invalid credentials' }, 401); if (p.endsWith('/players/list')) return send([{ id: 'p1', name: 'Main VSL' }, { id: 'p2', name: 'Thanks video' }]);
      return send([{ date_key: yesterday, total_viewed: 250, total_viewed_device_uniq: 200, total_started: 120, total_started_device_uniq: 100, engagement_rate: body.player_id === 'p1' ? 45.5 : 80 }]);
    }
    if (p.startsWith('/slack') || p.startsWith('/discord')) { if (S.postFails) return send({}, 404); S.posts.push([p, body]); res.writeHead(p.startsWith('/slack') ? 200 : 204); return res.end(); }
    if (p.startsWith('/claude')) {
      if (h.authorization !== 'Bearer sk-ant-good-key' && h['x-api-key'] !== 'sk-ant-good-key') return send({ type: 'error', error: { type: 'authentication_error', message: 'bad' } }, 401); if (req.method === 'GET') return send({ id: 'claude-opus-5-5', type: 'model' });
      if (S.claudeDown) return send({ type: 'error', error: { type: 'invalid_request_error', message: 'Your credit balance is too low to access the Anthropic API.' } }, 400);
      S.asked.push(body); const props = body.output_config.format.schema.properties, out = props.answers ? { answers: [{ question: 3, answer: 'About $9,000' }, { question: 2, answer: '' }, { question: 99, answer: 'x' }], money: 7, heat: 14 } : props.average ? (S.profiled = body, { average: 'Agency owners stuck at $10k months.', problems: [{ theme: 'No steady leads', share: 140 }], desires: [], objections: [{ theme: 'Price', share: 30 }], quality: 'Mostly a good fit.', gap: '', fix: 'Ask about budget on the form.' }) : S.verdict;
      return send({ id: 'msg', type: 'message', role: 'assistant', model: 'claude-opus-5-5', stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(out) }], usage: {} });
    }
    send({ path: p }, 404);
  });
  await new Promise((r) => fake.listen(0, '127.0.0.1', r));
  const at = `http://127.0.0.1:${fake.address().port}`, dir = fs.mkdtempSync(path.join(os.tmpdir(), 'portal-'));
  const urls = Object.fromEntries(['CALENDLY', 'GHL', 'CLOSE', 'FATHOM', 'META', 'TYPEFORM', 'VTURB', 'SLACK', 'DISCORD', 'CLAUDE'].map((n) => [n + '_URL', `${at}/${n.toLowerCase()}`]));
  const child = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], { env: { PATH: process.env.PATH, DATA_DIR: dir, PORT: '0', CONNECTIONS_KEY: 'k'.repeat(40), FATHOM_GAP: '0', OWNER_NAME: 'Boss', OWNER_EMAIL: 'boss@x.co', OWNER_PASSWORD: 'boss-password', ...urls, ...(process.env.TEST_DATABASE_URL ? { DATABASE_URL: process.env.TEST_DATABASE_URL } : {}) } });
  t.after(() => { child.kill(); fake.close(); fs.rmSync(dir, { recursive: true, force: true }); });
  const base = await new Promise((ok, no) => { let out = ''; child.stdout.on('data', (d) => { out += d; const m = out.match(/http:\/\/localhost:\d+/); if (m) ok(m[0]); }); child.stderr.on('data', (d) => { out += d; if (process.env.SHOW) process.stderr.write(d); }); child.on('exit', () => no(Error(out))); });
  const post = async (name, body, cookie = boss) => { const r = await fetch(`${base}/api/${name}`, { method: 'POST', headers: { 'Content-Type': 'application/json', cookie }, body: JSON.stringify(body) }); return { status: r.status, body: await r.json(), cookie: (r.headers.get('set-cookie') || '').split(';')[0] }; };
  let boss = ''; boss = (await post('login', { email: 'boss@x.co', password: 'boss-password' })).cookie;
  const connect = (service, key, extra, offer = IB) => post('connect', { offer, service, key, extra }), good = async (...a) => { const r = await connect(...a); assert.equal(r.status, 200, r.body.error); };
  const run = async (service, offer = IB) => { let r, n = 0; do { r = await post('sync', { offer, service, now: n === 0 }); assert.equal(r.status, 200, r.body.error); } while (r.body.more && ++n < 40); return r.body; };
  const data = async (who) => (await post('data', {}, who)).body, items = async (kind) => (await data()).items.filter((i) => i[0] === kind), calls = async () => (await items('calls')).map((i) => i[2]), map = async (kind) => Object.fromEntries((await items(kind)).map((i) => [i[1], i[2]]));
  const save = async (...set) => assert.equal((await post('save', { set })).status, 200), link = async (service) => (await data()).links.find((l) => l.service === service);

  await t.test('Calendly: booked calls, edits, deletes and reschedules', async () => {
    assert.match((await connect('calendly', 'calendly-bad')).body.error, /didn’t accept/); assert.deepEqual((await data()).links, []);
    event('e1', soon); invitee('e1', 'ana@x.co'); event('e2', soon + 36e5); invitee('e2', 'bo@x.co', { questions_and_answers: [] }); event('e3', soon, { name: 'Onboarding' }); invitee('e3', 'old@x.co'); event('e4', soon, { event_memberships: [{ user_name: 'Alonzo', user_email: '' }] }); invitee('e4', 'triage@x.co');
    for (let i = 0; i < 45; i++) { event('x' + i, soon + 2 * DAY + i * 6e4); invitee('x' + i, `x${i}@x.co`, { questions_and_answers: [] }); }
    await save(['calls', 'typed', { id: 'typed', offer: IB, prospect: 'Bo', email: 'BO@x.co', phone: '', date: dayOf(soon), time: '', type: 'first', closer: '', setter: '', funnel: 'VSL', outcome: null, pitched: false, plan: '', revenue: 0, payments: [], bookedOn: yesterday }]);
    assert.match((await connect('calendly', '  ')).body.error, /^Paste the Calendly/); assert.match((await connect('calendly', '••••••••••••')).body.error, /don’t belong/); assert.match((await connect('calendly', 'abc')).body.error, /too short/);
    const long = 'a'.repeat(3000); await good('calendly', `Bearer eyJ${long.slice(0, 900)}\n ${long.slice(900)}\u200b`, { only: 'strategy, closing' }); // Calendly's tokens are long, and a paste can pick up extra characters
    await good('calendly', 'calendly-good', { only: 'strategy, closing' }); await run('calendly'); let all = await calls();
    const ana = all.find((c) => c.email === 'ana@x.co'); assert.deepEqual([ana.date, ana.time, ana.closer, ana.phone, ana.bookedOn, ana.type, ana.outcome], [dayOf(soon), '15:00', 'Ben', '+1 305 555 0100', yesterday, 'first', null]);
    assert.equal(all.length, 47, 'every page, without the onboarding or the setter’s own call'); const bo = all.filter((c) => c.email.toLowerCase() === 'bo@x.co'); assert.deepEqual([bo.length, bo[0].id, bo[0].prospect, bo[0].time, bo[0].closer], [1, 'typed', 'Bo', '16:00', 'Ben'], 'joined to the call typed by hand');
    const v = (await data()).version, n = S.seen.filter((x) => x.includes('/invitees')).length; await run('calendly'); assert.equal((await data()).version, v, 'nothing new changes nothing'); assert.equal(S.seen.filter((x) => x.includes('/invitees')).length, n, 'people are not fetched again');
    // a person renames ana and deletes x0; then Calendly changes both
    await save(['calls', ana.id, { ...ana, prospect: 'Ana S.', checks: { 'setter:Handoff': true } }]); const x0 = all.find((c) => c.email === 'x0@x.co'); assert.equal((await post('save', { del: [['calls', x0.id]] })).status, 200);
    S.invitees.e1.name = 'Changed Name'; for (const e of S.events) if (/e1$|x0$/.test(e.uri)) e.updated_at = 'u2'; await run('calendly'); all = await calls();
    assert.equal(all.find((c) => c.id === ana.id).prospect, 'Ana S.'); assert.ok(all.find((c) => c.id === ana.id).checks); assert.ok(!all.some((c) => c.email === 'x0@x.co'), 'a deleted call stays deleted');
    // e2 is moved a day later; x1 is cancelled
    const e2 = S.events.find((e) => /e2$/.test(e.uri)); Object.assign(e2, { status: 'canceled', updated_at: 'u2' }); Object.assign(S.invitees.e2, { status: 'canceled', rescheduled: true, new_invitee: 'https://api.calendly.com/scheduled_events/e5/invitees/i-e5' });
    event('e5', soon + DAY); invitee('e5', 'bo@x.co', { questions_and_answers: [], old_invitee: S.invitees.e2.uri }); Object.assign(S.events.find((e) => /x1$/.test(e.uri)), { status: 'canceled', updated_at: 'u2' }); await run('calendly'); all = await calls();
    const moved = all.find((c) => c.movedFrom), from = all.find((c) => c.id === 'typed'); assert.deepEqual([from.outcome, from.nextId, from.movedTo.date, moved.movedFrom, moved.bookedOn], ['Rescheduled', moved.id, dayOf(soon + DAY), 'typed', yesterday]); assert.equal(all.find((c) => c.email === 'x1@x.co').outcome, 'Cancelled');
  });

  await t.test('Calendly: picking events', async () => {
    const T = (x) => `https://api.calendly.com/event_types/${x}`, offer = 'picks', has = async () => (await calls()).filter((c) => c.offer === offer).map((c) => c.email).sort(), act = (name, b) => post(name, { offer, service: 'calendly', ...b }), kept = S.events.splice(0);
    await save(['clients', offer, { id: offer, name: 'Picks', team: [{ name: 'Ben', role: 'closer' }] }]);
    event('p1', soon, { event_type: T('sales') }); invitee('p1', 'p1@x.co'); event('p2', soon + 36e5, { name: 'Onboarding', event_type: T('onb') }); invitee('p2', 'p2@x.co'); event('p3', soon + 72e5, { name: 'Onboarding', event_type: T('onb') }); invitee('p3', 'p3@x.co');
    S.types = [{ uri: T('sales'), name: 'Strategy call', active: true, duration: 45, profile: { name: 'Ben Carter' } }, { uri: T('new'), name: 'A new one', active: true }, { uri: T('dead'), name: 'Old', active: false }];
    assert.equal((await act('events')).status, 404); await good('calendly', 'calendly-good', {}, offer); await run('calendly', offer); assert.deepEqual(await has(), ['p1@x.co', 'p2@x.co', 'p3@x.co']);
    let r = (await act('events')).body; assert.equal(r.partial, false); assert.deepEqual(r.events.map((e) => [e.name, e.note, e.on]), [['Onboarding', 'Ben Carter', true], ['Strategy call', 'Ben Carter · 45 min', true], ['A new one', '', true]]);
    S.noTypes = true; r = (await act('events')).body; assert.equal(r.partial, true); assert.deepEqual(r.events.map((e) => e.name), ['Onboarding', 'Strategy call']); S.noTypes = false;
    assert.equal((await act('choose', { pick: 'x' })).status, 400); assert.equal((await act('choose', { pick: [{ id: T('sales') }] })).status, 400);
    const p3 = (await calls()).find((c) => c.email === 'p3@x.co'); await save(['calls', p3.id, { ...p3, outcome: 'Closed', revenue: 100 }]);
    assert.equal((await act('choose', { pick: [{ id: T('sales'), name: 'Strategy call' }] })).status, 200); await run('calendly', offer); assert.deepEqual(await has(), ['p1@x.co', 'p3@x.co'], 'a call someone logged stays');
    assert.deepEqual((await act('events')).body.events.filter((e) => e.on).map((e) => e.name), ['Strategy call']);
    await good('calendly', 'calendly-good', {}, offer); assert.equal((await data()).links.find((l) => l.offer === offer).extra.pick.length, 1, 'a new key keeps the ticks');
    await act('choose', { pick: [] }); await run('calendly', offer); assert.deepEqual(await has(), ['p1@x.co', 'p2@x.co', 'p3@x.co'], 'ticking it again brings its calls back');
    assert.equal((await post('save', { del: [['clients', offer]] })).status, 200); S.events.splice(0, S.events.length, ...kept);
  });

  await t.test('GoHighLevel: leads, dials and the setter scorecard', async () => {
    assert.match((await connect('ghl', 'pit-good-token', {})).body.error, /location ID/); assert.match((await connect('ghl', 'pit-bad-token', { location: 'LOC1234567890' })).body.error, /every permission/);
    S.ghlEvents = [{ id: 'ev1', contactId: 'con2', startTime: iso(soon + 5 * DAY), appointmentStatus: 'confirmed', assignedUserId: 'u2' }];
    await good('ghl', 'pit-good-token', { location: 'LOC1234567890', only: 'sales' }); assert.equal((await link('ghl')).extra.label, 'IB Funding'); const before = (await calls()).length; await run('ghl'); assert.equal((await calls()).length, before, 'Calendly stays the only calendar');
    const leads = (await items('leads')).map((i) => i[2]); assert.deepEqual(leads.map((l) => [l.name, l.called]).sort(), [['Ana Smith', true], ['Bo Lee', false]]);
    const boL = leads.find((l) => l.name === 'Bo Lee'), crm = 'https://app.gohighlevel.com/v2/location/LOC1234567890/contacts/detail/con2'; assert.deepEqual([boL.when, boL.link], [noon + 6e4, crm]);
    const { when, link: page, ...older } = boL; await save(['leads', boL.id, older]); await run('ghl'); const again = (await map('leads'))[boL.id]; assert.deepEqual([again.when, again.link], [when, crm], 'filled in on older leads');
    const e = await map('entries'), k = (m) => e[`${IB}|Alonzo|${yesterday}|${m}`]; assert.deepEqual(['leads', 'fast', 'newDials', 'outDials', 'answered', 'conversations'].map(k), [2, 1, 2, 2, 2, 1], 'ten seconds of voicemail is not an answer');
    assert.equal((await calls()).find((c) => c.email === 'ana@x.co').setter, 'Alonzo'); assert.equal(k('bookings'), 1, 'credited to the setter who spoke to her');
    await save(['entries', `${IB}|Alonzo|${yesterday}|leads`, 9]); await run('ghl'); assert.equal((await map('entries'))[`${IB}|Alonzo|${yesterday}|leads`], 9, 'typed numbers stay');
  });

  await t.test('who each booked call belongs to', async () => {
    const offer = 'own', mine = async () => Object.fromEntries((await calls()).filter((c) => c.offer === offer).map((c) => [c.prospect, [c.setter, c.setBy]])), ring = (userId, at, o) => ({ id: 'r' + at, contactId: 'con2', userId, direction: 'outbound', dateAdded: iso(at), meta: { callStatus: 'no-answer', callDuration: 0 }, ...o });
    const c = (id, o) => ['calls', 'own-' + id, { id: 'own-' + id, offer, prospect: id, email: '', phone: '', date: today, time: '23:59', type: 'first', closer: 'Ben', setter: '', funnel: 'VSL', outcome: null, pitched: false, plan: '', revenue: 0, payments: [], bookedOn: today, ...o }];
    await save(['clients', offer, { id: offer, name: 'Own', team: [{ name: 'Ben', role: 'closer' }, { name: 'Alonzo', role: 'setter' }, { name: 'Kim', role: 'setter' }] }], c('rung', { email: 'bo@x.co' }), c('phone', { phone: '305 555 0177' }), c('cleared', { email: 'bo@x.co', setBy: 'hand' }), c('stranger', { email: 'who@x.co' }), c('gone', { email: 'who@x.co', date: yesterday }), c('older', { email: 'bo@x.co', date: addDays(today, -40), bookedOn: addDays(today, -42) }));
    S.rang = [ring('u1', now - 43 * DAY), ring('u2', now - 5e5), ring('u1', now - 9e5), ring('u1', now - 8e5, { direction: 'inbound' }), ring('u1', now - 7e5, { contactId: 'someone-else' })]; const was = S.ghlEvents;
    S.ghlEvents = [{ id: 'own1', contactId: 'con1', startTime: iso(soon), dateAdded: iso(noon), appointmentStatus: 'confirmed', assignedUserId: 'u2', createdBy: { source: 'calendar_page', userId: 'u1' } }, { id: 'own2', contactId: 'con2', startTime: iso(soon + 36e5), dateAdded: iso(noon), appointmentStatus: 'confirmed', assignedUserId: 'u2', createdBy: { source: 'third_party', userId: 'u2' } }];
    await good('ghl', 'pit-good-token', { location: 'LOC1234567890', only: 'sales' }, offer); const asked = () => S.seen.filter((x) => x.includes('/calendars/events') && x.includes('calendarId=cal1')).map((x) => Number(new URL(x.split(' ')[1], 'http://x').searchParams.get('startTime'))), from = asked().length; await run('ghl', offer); const got = await mine(); assert.ok(asked().slice(from).some((t) => t < now - 59 * DAY), 'booked calls go back 60 days');
    assert.deepEqual([got.rung, got.phone, got['Ana Smith'], got['Bo Lee']], [['Alonzo', 'dialled'], ['Alonzo', 'dialled'], ['Alonzo', 'booked'], ['Alonzo', 'dialled']], 'a closer who booked or dialled is not the setter'); assert.deepEqual([got.cleared, got.stranger, got.gone], [['', 'hand'], ['', undefined], ['', undefined]]);
    assert.deepEqual(got.older, ['Alonzo', 'dialled'], 'older calls find their setter too'); const then = asked().length; await run('ghl', offer); assert.ok(asked().slice(then).every((t) => t > now - 20 * DAY), 'but only once'); await run('ghl', offer);
    const n = S.dupes; await run('ghl', offer); assert.equal(S.dupes, n + 1, 'a call that is over is asked about once, and a coming one every time');
    const ana = (await calls()).find((x) => x.offer === offer && x.prospect === 'Ana Smith'); await save(['calls', ana.id, { ...ana, setter: 'Kim', setBy: 'hand' }]); await run('ghl', offer); assert.deepEqual((await mine())['Ana Smith'], ['Kim', 'hand'], 'a choice made by hand stays');
    S.ghlEvents = was; assert.equal((await post('save', { del: [['clients', offer]] })).status, 200);
  });

  await t.test('handoffs: written once, posted once', async () => {
    for (const bad of ['https://evil.com/services/T000/B000/XXXXXXXXXXXXXXXXXXXX', 'https://hooks.slack.com.evil.com/services/T000/B000/XXXXXXXXXXXX', 'http://hooks.slack.com/services/T000/B000/XXXXXXXXXXXXXXXXXX', 'https://hooks.slack.com/services/../../x?y=aaaaaaaaaaaaaaaaaaaaaaa']) assert.match((await connect('slack', bad)).body.error, /starts with/);
    assert.match((await connect('discord', 'https://discord.com@evil.com/api/webhooks/12345678901234/' + 'a'.repeat(60))).body.error, /starts with/); assert.equal(S.posts.length, 0);
    await good('slack', 'https://hooks.slack.com/services/T000/B000/XXXXXXXXXXXXXXXXXXXXXXXX'); await good('discord', 'https://discord.com/api/webhooks/12345678901234/' + 'a'.repeat(60)); assert.match(S.posts[0][1].text, /Handoffs for Investors Blueprint/);
    assert.match((await connect('claude', 'sk-ant-wrong-key')).body.error, /didn’t accept/); await good('claude', 'sk-ant-good-key'); assert.equal((await link('claude')).offer, '*');
    const pre = (await calls()).find((c) => c.email === 'ana@x.co'); S.transcriptReady = false; const why = await post('autohand', { id: pre.id }); assert.equal(why.status, 400); assert.match(why.body.error, /^Found a call with .+, but GoHighLevel has no transcript for it/);
    S.posts.length = 0; S.transcriptReady = false; await run('ghl'); assert.equal(S.asked.length, 0); S.transcriptReady = true; S.claudeDown = true; assert.equal((await run('ghl')).error, undefined); assert.match((await link('claude')).error, /out of credit/); assert.equal((await link('ghl')).error, '');
    S.claudeDown = false; await run('ghl'); const ana = (await calls()).find((c) => c.email === 'ana@x.co'); assert.deepEqual([ana.handoff.answers, ana.handoff.sent, ana.handoff.auto], [{ 'Why now': 'About $9,000' }, true, true]); assert.deepEqual([ana.handoff.money, ana.handoff.heat], [7, undefined], 'a score outside 1 to 10 is dropped');
    const ask = S.asked[0]; assert.equal(ask.model, 'claude-haiku-5-5'); assert.equal(ask.output_config.effort, 'low'); assert.ok(ask.messages[0].content.indexOf('what made you book') < ask.messages[0].content.indexOf('nine thousand'), 'in the order it was said');
    assert.equal(S.posts.length, 2); assert.match(S.posts.find((p) => p[0].startsWith('/slack'))[1].text, /New setter handoff — Ana S\.[\s\S]*Not ready yet[\s\S]*Set by \*Alonzo\*[\s\S]*Money read \*7\*[\s\S]*✅ Groupchat   ❌ Confirmation page[\s\S]*· 3:00 PM ET with Ben[\s\S]*⏰ Why now\*\nAbout \$9,000/);
    const card = S.posts.find((p) => p[0].startsWith('/discord'))[1], e = card.embeds[0]; assert.deepEqual(card.allowed_mentions, { parse: [] }); assert.match(card.content, /^\*\*Ben\*\* 🔥 New setter handoff — \*\*Ana S\.\*\*$/);
    assert.equal(e.title, '🔥 Ana S.'); assert.match(e.description, /Not ready yet\n1 of 2 pre-call checks are still open/); assert.deepEqual(e.fields.slice(0, 2).map((f) => [f.name, f.value, f.inline]), [['💰 Money Read', '7', true], ['📡 Set On', '📞 Phone', true]]);
    assert.deepEqual(e.fields.filter((f) => !f.inline).map((f) => [f.name, f.value]), [['⏰ Why now', 'About $9,000']]); assert.ok(e.fields.some((f) => f.name === '💬 Groupchat' && f.value === '✅ Yes'));
    await run('ghl'); assert.equal(S.posts.length, 2); assert.equal(S.asked.length, 1); assert.equal((await link('claude')).error, '');
    // by hand: a long one is cut to fit Discord's card, and a failure is reported and not marked as sent
    await save(['calls', ana.id, { ...ana, handoff: { answers: { Goal: '<!channel> ' + 'y'.repeat(4500) }, sent: false } }]); S.posts.length = 0; assert.deepEqual((await post('handoff', { id: ana.id })).body.sent, ['Discord', 'Slack']);
    const big = S.posts.filter((p) => p[0].startsWith('/discord')).map((p) => p[1]); assert.equal(big.length, 1); const f = big[0].embeds[0].fields; assert.ok(f.every((x) => x.value.length <= 1024) && JSON.stringify(big[0].embeds).length < 6500); assert.match(f.at(-1).value, /^<!channel> y+…$/); assert.ok(S.posts.find((p) => p[0].startsWith('/slack'))[1].text.includes('&lt;!channel&gt;'));
    S.postFails = true; assert.equal((await post('handoff', { id: ana.id })).status, 400); assert.equal((await calls()).find((c) => c.id === ana.id).handoff.sent, false); assert.match((await link('slack')).error, /webhook/); S.postFails = false; assert.equal((await post('handoff', { id: ana.id })).status, 200); assert.equal((await link('slack')).error, '');
    // Write from setter call: the button runs it all for one call, now
    assert.match((await post('autohand', { id: ana.id })).body.error, /already has a handoff/);
    const bare = (await calls()).find((c) => c.id === ana.id); delete bare.handoff; await save(['calls', ana.id, { ...bare, checks: {} }]); S.posts.length = 0;
    const r = await post('autohand', { id: ana.id }); assert.equal(r.status, 200); assert.deepEqual([r.body.ok, r.body.from, r.body.posted.sort()], [true, 'Alonzo', ['Discord', 'Slack']]); assert.equal(S.posts.length, 2);
    const after = (await calls()).find((c) => c.id === ana.id); assert.deepEqual([after.handoff.answers, after.handoff.sent], [{ 'Why now': 'About $9,000' }, true]); assert.ok(Object.values(after.checks).some(Boolean), 'the checklist is ticked');
    // Manual handoff: a dropped transcript fills the form, and what's submitted posts with its bucket, set-on and pre-call checks
    assert.match((await post('readhand', { id: ana.id, transcript: 'too short' })).body.error, /too short/);
    const read = (await post('readhand', { id: ana.id, transcript: 'Setter: so what is going on? '.repeat(20), setter: 'Alonzo' })).body; assert.deepEqual([read.answers, read.money, read.from], [{ 'Why now': 'About $9,000' }, 7, 'Alonzo']);
    assert.match(S.asked.at(-1).messages[0].content, /Lead buckets:\n1\. #1 The Burned Skeptic/);
    await save(['calls', ana.id, { ...after, handoff: { answers: { Pain: 'Stuck' }, money: 8, pitch: 'pay in full', heat: 9, bucket: '#2 The Family Provider', setOn: 'Text', precall: [['Assets watched', true], ['Booking confirmed', false], ['Prospect hyped', true]], sent: false, manual: true } }]); S.posts.length = 0;
    assert.equal((await post('handoff', { id: ana.id })).status, 200); const m = S.posts.find((p) => p[0].startsWith('/discord'))[1].embeds[0];
    assert.deepEqual(m.fields.filter((f) => f.inline).map((f) => [f.name, f.value]).slice(0, 4), [['💰 Money Read', '8/10 · pay in full'], ['🔥 Heat Score', '9/10 🔥🔥🔥🔥🔥'], ['📡 Set On', '💬 Text'], ['🏷️ Lead Bucket', '#2 The Family Provider']]);
    assert.match(m.description, /1 of 3 pre-call checks are still open/); assert.ok(m.fields.some((f) => f.name.endsWith('Booking confirmed') && f.value === '❌ No'));
  });

  await t.test('Fathom and Claude: closing calls log themselves', async () => {
    const day = noon, rec = (id, email, o) => ({ recording_id: id, title: 'Strategy call', meeting_title: 'Strategy call', share_url: 'https://fathom.video/share/' + id, created_at: iso(day), scheduled_start_time: iso(day), recorded_by: { name: 'Ben Carter', email: 'ben@x.co' }, calendar_invitees: [{ name: 'P', email, is_external: true }, { name: 'Ben', email: 'ben@x.co', is_external: false }], ...o });
    for (const [id, email, o] of [['f1', 'p1@x.co'], ['f2', 'p2@x.co', { outcome: 'No Close' }]]) await save(['calls', id, { id, offer: IB, prospect: email, email, phone: '', date: yesterday, time: '12:00', type: 'first', closer: 'Ben', setter: '', funnel: 'VSL', outcome: null, pitched: false, plan: '', revenue: 0, payments: [], bookedOn: yesterday, ...o }]);
    S.recordings = [rec(11, 'p1@x.co'), rec(12, 'p2@x.co'), rec(13, 'onboarding@x.co', { share_url: 'javascript:alert(1)' })]; const had = S.asked.length, n = (await calls()).length;
    assert.match((await connect('fathom', 'fathom-bad')).body.error, /didn’t accept/); await good('fathom', 'fathom-good'); await run('fathom'); let all = await calls(); const one = all.find((c) => c.id === 'f1');
    assert.deepEqual([one.outcome, one.pitched, one.plan, one.revenue, one.auto, one.recording], ['Closed', true, 'deposit', 5000, 'Fathom', 'https://fathom.video/share/11']); assert.equal(all.find((c) => c.id === 'f2').outcome, 'No Close', 'a person’s outcome stays'); assert.equal(all.length, n); assert.equal(S.asked.length, had + 2, 'the call that needed it, and the logged one once for who the prospect is');
    assert.deepEqual(one.lead, { who: 'Runs a small agency', problems: ['No steady leads', 'x'.repeat(60)], desires: ['Steady $20k months'], objections: ['Price'], score: 8, why: 'Has the budget' }); assert.equal(all.find((c) => c.id === 'f2').lead.score, 8, 'read for Lead DNA, outcome kept');
    await run('fathom'); assert.equal(S.asked.length, had + 2);
    // a client with no calendar: the recording itself becomes the call, if it was a sales call
    await save(['clients', 'solo', { id: 'solo', name: 'Solo', team: [{ name: 'Ben', role: 'closer' }] }]); await good('fathom', 'fathom-good', {}, 'solo'); await run('fathom', 'solo'); all = (await calls()).filter((c) => c.offer === 'solo'); assert.equal(all.length, 3); assert.deepEqual([all[0].closer, all[0].date, all[0].outcome], ['Ben', yesterday, 'Closed']); assert.ok(all.every((c) => !/javascript/.test(c.recording)));
    // the first update goes back four days, and being told to slow down clears by itself
    await save(['clients', 'few', { id: 'few', name: 'Few', team: [{ name: 'Ben', role: 'closer' }] }]); S.recordings.push(rec(14, 'old@x.co', { created_at: iso(noon - 6 * DAY), scheduled_start_time: iso(noon - 6 * DAY) }));
    await good('fathom', 'fathom-good', {}, 'few'); S.fathomBusy = true; await post('sync', { offer: 'few', service: 'fathom', now: true }); const few = async () => (await data()).links.find((l) => l.offer === 'few'); assert.match((await few()).error, /slow down/);
    S.fathomBusy = false; await run('fathom', 'few'); assert.equal((await few()).error, ''); assert.equal((await calls()).filter((c) => c.offer === 'few').length, 3); const back = (Date.now() - Date.parse(S.fathomFrom)) / DAY; assert.ok(back > 2.9 && back < 4.1, String(back)); S.recordings.pop();
    S.verdict = { ...S.verdict, sales_call: false }; await save(['clients', 'duo', { id: 'duo', name: 'Duo', team: [] }]); await good('fathom', 'fathom-good', {}, 'duo'); await run('fathom', 'duo'); assert.equal((await calls()).filter((c) => c.offer === 'duo').length, 0);
  });

  await t.test('no recording, or a nearly empty one, is a no-show', async () => {
    const offer = 'ns', at = (h) => wall(`${yesterday}T${h}:00`), kept = [S.events.splice(0), S.recordings, S.verdict], of = async (e) => (await calls()).find((c) => c.offer === offer && c.email === e + '@x.co'), out = async (e) => (await of(e)).outcome;
    const host = (n) => ({ event_memberships: [{ user_name: n, user_email: '' }], event_type: 'x' }), rec = (id, h, email, by = 'Ben') => ({ recording_id: id, title: 'Call', created_at: iso(at(h)), scheduled_start_time: iso(at(h)), recorded_by: { name: by, email: '' }, calendar_invitees: email ? [{ name: 'P', email: email + '@x.co', is_external: true }] : [] });
    await save(['clients', offer, { id: offer, name: 'NS', team: [{ name: 'Ben', role: 'closer' }, { name: 'Zed', role: 'closer' }] }]);
    const book = (id, h, who = 'Ben', o) => { event(id, at(h), { ...host(who), ...o }); invitee(id, id + '@x.co'); };
    book('gone', '08:00'); book('quiet', '10:00'); book('blank', '12:00'); book('real', '14:00'); book('other', '16:00'); book('unshared', '08:00', 'Zed'); book('off', '09:00', 'Ben', { status: 'canceled' }); book('late', '18:00'); event('future', soon, host('Ben')); invitee('future', 'future@x.co');
    S.verdict = { sales_call: true, outcome: 'No Close', offer_made: true, deal_value: 0, plan: 'none', summary: 'x' }; S.recordings = [rec(21, '10:00', 'quiet'), rec(22, '12:00', 'blank'), rec(23, '14:00', 'real'), rec(24, '15:20', 'nobody-booked')];
    await good('calendly', 'calendly-good', {}, offer); await good('fathom', 'fathom-good', {}, offer); await run('fathom', offer); await run('calendly', offer); assert.equal(await out('gone'), null, 'the calendar had not been read yet');
    await run('fathom', offer); const gone = await of('gone'); assert.deepEqual([gone.outcome, gone.auto, gone.pitched], ['No-Show', 'Missed', false]);
    assert.deepEqual([await out('quiet'), await out('blank'), await out('real'), await out('off'), await out('future'), await out('late')], ['No-Show', 'No-Show', 'No Close', 'Cancelled', null, 'No-Show']);
    assert.equal(await out('unshared'), null, 'nothing of Zed’s ever arrives'); assert.equal(await out('other'), null, 'an unexplained recording is close by');
    // a late recording, a cancellation and a person each undo it
    S.recordings.push(rec(25, '18:05')); await run('fathom', offer); assert.deepEqual([await out('late'), (await of('late')).auto], ['No Close', 'Fathom'], 'matched by closer and time');
    const { auto, summary, ...plain } = gone; await save(['calls', gone.id, { ...plain, outcome: null }]); await run('fathom', offer); assert.equal(await out('gone'), null, 'a person’s change is kept');
    book('drop', '20:00'); await run('calendly', offer); await run('fathom', offer); assert.equal(await out('drop'), 'No-Show'); Object.assign(S.events.find((e) => /drop$/.test(e.uri)), { status: 'canceled', updated_at: 'u2' }); await run('calendly', offer); const drop = await of('drop'); assert.deepEqual([drop.outcome, drop.auto], ['Cancelled', undefined]);
    S.events.splice(0, S.events.length, ...kept[0]); S.recordings = kept[1]; S.verdict = kept[2];
  });

  await t.test('Close: meetings, leads and transcripts', async () => {
    await save(['clients', 'cl', { id: 'cl', name: 'Cl', team: [{ name: 'Ben', role: 'closer' }, { name: 'Alonzo', role: 'setter' }] }]); assert.match((await connect('close', 'wrong-key', {}, 'cl')).body.error, /api_/);
    await good('close', 'api_goodkey', {}, 'cl'); await run('close', 'cl'); const c = (await calls()).filter((x) => x.offer === 'cl'); assert.deepEqual(c.map((x) => [x.prospect, x.email, x.phone, x.closer, x.setter, x.time, x.handoff?.auto, x.handoff?.sent]), [['Cy Young', 'cy@x.co', '+13055550133', 'Ben', 'Alonzo', '15:00', true, false]], 'written, with nowhere to post it');
    const e = await map('entries'); assert.deepEqual(['leads', 'fast', 'newDials', 'answered', 'bookings'].map((m) => e[`cl|Alonzo|${yesterday}|${m}`]), [1, 1, 1, 1, 1]); assert.equal((await items('leads')).map((i) => i[2]).find((l) => l.offer === 'cl').called, true);
  });

  await t.test('Meta, Typeform and VTurb: funnel numbers', async () => {
    const f = async (kind, m) => (await map('funnel'))[`${IB}|${kind}|${yesterday}|${m}`];
    assert.match((await connect('meta', 'meta-bad-token', { account: '1234567890' })).body.error, /token/); assert.match((await connect('meta', 'meta-good-token', {})).body.error, /account ID/); assert.match((await connect('meta', 'meta-good-token', { account: '5555555555' })).body.error, /EUR/); assert.match((await connect('meta', 'meta-good-token', { account: '9999999999' })).body.error, /Check the account ID/);
    await good('meta', 'meta-good-token', { account: 'act_1234567890' }); await run('meta'); const got = []; for (const m of ['meta', 'clicks', 'visits', 'cpm', 'ctr', 'hook']) got.push(await f('VSL', m)); assert.deepEqual(got, [220, 60, 45, 73.33, 2, 30]); // every campaign counts, whatever its name
    await save(['funnel', `${IB}|VSL|${yesterday}|clicks`, 41]); S.spend = 120; await run('meta'); assert.deepEqual([await f('VSL', 'meta'), await f('VSL', 'clicks')], [240, 41]);
    assert.match((await connect('typeform', 'tfp_goodtoken', { form: 'https://x.typeform.com/to/nothere1' })).body.error, /isn’t in/); await good('typeform', 'tfp_goodtoken', { form: 'https://x.typeform.com/to/abc123XY?utm=1' }); await run('typeform'); assert.deepEqual([await f('VSL', 'started'), await f('VSL', 'submitted')], [4, 2]);
    assert.match((await connect('vturb', 'vt_live_' + 'a'.repeat(40), {})).body.error, /separate key for stats/); assert.match((await connect('vturb', 'vturb-noplan', {})).body.error, /plan/); assert.match((await connect('vturb', 'vturb-wrong', {})).body.error, /didn’t accept/);
    assert.match((await connect('vturb', 'vturb-good', {})).body.error, /Main VSL, Thanks video/); await good('vturb', 'vturb-good', { video: 'main', confirm: 'Thanks video' }); await run('vturb'); assert.deepEqual([await f('VSL', 'vslVisits'), await f('VSL', 'play'), await f('VSL', 'engage'), await f('VSL', 'confirm')], [200, 50, 45.5, 80]);
    // a custom page
    const site = 'site_' + 'ab'.repeat(12), hit = (b, type = 'text/plain') => fetch(`${base}/api/collect`, { method: 'POST', headers: { 'Content-Type': type, origin: 'https://elsewhere.example' }, body: JSON.stringify(b) });
    assert.equal((await connect('custom', 'site_short', {})).status, 400); await good('custom', site, { page: 'https://apply.example.com' }); assert.equal((await link('custom')).extra.label, 'https://apply.example.com');
    for (const b of [{ e: 'view' }, { e: 'view' }, { e: 'start' }, { e: 'step', step: 'Monthly income', n: 2 }, { e: 'step', step: 'Name', n: 1 }, { e: 'submit' }]) { const r = await hit({ site, ...b }); assert.equal(r.status, 204); assert.equal(r.headers.get('access-control-allow-origin'), '*'); }
    for (const b of [{ site, e: 'buy' }, { site, e: 'step', step: 'x', n: 99 }, { site: 'site_' + 'cd'.repeat(12), e: 'view' }]) assert.notEqual((await hit(b)).status, 500);
    assert.equal((await hit({ site, e: 'step', step: 'Bad|name', n: 3 })).status, 204);
    await run('custom'); const tf = async (m) => (await map('funnel'))[`${IB}|VSL|${today}|${m}`];
    assert.deepEqual([await tf('visits'), await tf('started'), await tf('submitted'), await tf('step:01:Name'), await tf('step:02:Monthly income'), await tf('step:03:Bad name')], [2, 1, 1, 1, 1, 1]);
    assert.equal(Object.keys(await map('funnel')).filter((k) => k.includes('cdcd')).length, 0, 'an unknown site code adds nothing');
    assert.equal((await fetch(`${base}/track.js`)).status, 200);
    // Lead DNA: answers from Typeform and the custom form, without who people are, then Claude's read
    assert.equal((await hit({ site, e: 'submit', a: [['Monthly income', '$10k+'], ['Your email', 'x@y.z'], ['Goals', ['More leads', 'Hire']], ['', 'x']] })).status, 204);
    const dna = (await post('dna', { offer: IB, days: 30 })).body; assert.equal(dna.responses, 3);
    assert.deepEqual(dna.questions, [{ q: 'Monthly income', kind: 'choice', n: 3, top: [['$5k-$10k', 2], ['$10k+', 1]] }, { q: 'Goals', kind: 'choice', n: 1, top: [['More leads', 1], ['Hire', 1]] }, { q: 'Biggest challenge, …?', kind: 'text', n: 1, texts: ['No steady leads'] }, { q: 'How ready are you?', kind: 'number', n: 2, avg: 7 }]);
    assert.doesNotMatch(JSON.stringify(dna), /Jordan|j@x\.co|x@y\.z/);
    assert.equal((await post('dnaread', { offer: IB })).status, 200); const read = (await map('settings'))[`${IB}|dna`];
    assert.deepEqual([read.forms, read.problems, read.fix], [3, [{ theme: 'No steady leads', share: 100 }], 'Ask about budget on the form.']); assert.match(S.profiled.messages[0].content, /Monthly income: \$5k-\$10k \(2\)/);
  });

  await t.test('a Discord channel for each kind of update', async () => {
    const hook = (n) => `https://discord.com/api/webhooks/${n}${'0'.repeat(16)}/` + 'b'.repeat(60), to = (n) => S.posts.filter((p) => p[0].includes(`/${n}${'0'.repeat(16)}/`)).map((p) => p[1]); S.posts.length = 0; S.postFails = false;
    assert.match((await connect('discordcal', hook(3), { target: 'lots' })).body.error, /number from 1/); for (const [i, s] of ['discordops', 'discordboard', 'discordcal', 'discordwins', 'discordeod'].entries()) await good(s, hook(i + 1), s === 'discordcal' ? { target: '8' } : {});
    for (let i = 1; i < 6; i++) assert.equal(to(i).length, 1, 'one hello each'); assert.match(to(1)[0].content, /^Sales updates for/);
    const one = { id: 'disc1', offer: IB, prospect: 'Dee', email: '', phone: '', date: today, time: '00:00', type: 'first', closer: 'Ben', setter: 'Alonzo', funnel: 'VSL', outcome: null, pitched: false, plan: '', revenue: 0, payments: [], bookedOn: today };
    await save(['calls', 'disc1', one]); for (let i = 1; i < 6; i++) assert.equal(to(i).length, 1, 'the first look is quiet');
    const team = (await map('clients'))[IB]; await save(['clients', IB, { ...team, team: team.team.map((p) => (p.name === 'Alonzo' ? { ...p, discord: '123456789012345678' } : p)) }]);
    S.postFails = true; await save(['calls', 'disc1', { ...one, outcome: 'No-Show' }]); assert.ok((await link('discordops')).error); S.postFails = false;
    await save(['calls', 'disc1', { ...one, outcome: 'No-Show' }]); assert.equal(to(1).length, 2, 'sent once Discord answers again'); assert.match(to(1)[1].content, /Dee\*\* \*\*no-showed/); assert.deepEqual(to(1)[1].allowed_mentions, { parse: [], users: ['123456789012345678'] }); assert.equal((await link('discordops')).error, '');
    await save(['calls', 'disc1', { ...one, outcome: 'No-Show' }]); assert.equal(to(1).length, 2); for (const s of ['discordeod', 'discordcal']) assert.equal((await post('announce', { offer: IB, service: s })).status, 200);
    assert.match(to(5)[1].content, /End of day sales overview/); assert.match(to(3)[1].content, /of 8 confirmed/); assert.equal((await post('announce', { offer: IB, service: 'discordops' })).status, 400); assert.equal((await post('announce', { offer: IB, service: 'discordeod' }, '')).status, 401);
    const n = S.seen.length, tick = async () => { const r = await fetch(base + '/api/tick'); assert.deepEqual([r.status, await r.json()], [200, {}]); }; await tick(); assert.ok(S.seen.length >= n); const m = S.seen.length; await tick(); assert.equal(S.seen.length, m, 'at most once a minute');
  });

  await t.test('the same channels on Slack', async () => {
    const hook = (n) => `https://hooks.slack.com/services/T000/B00${n}/` + 'C'.repeat(24), to = (n) => S.posts.filter((p) => p[0].includes(`/B00${n}/`)).map((p) => p[1].text); S.posts.length = 0;
    assert.match((await connect('slackops', 'https://discord.com/api/webhooks/12345678901234/' + 'a'.repeat(60))).body.error, /hooks\.slack\.com/); assert.match((await connect('slackcal', hook(3), { target: '0' })).body.error, /number from 1/);
    for (const [i, s] of ['slackops', 'slackboard', 'slackcal', 'slackwins', 'slackeod'].entries()) { await good(s, hook(i + 1), s === 'slackcal' ? { target: '7' } : {}); assert.equal(to(i + 1).length, 1); }
    const one = { id: 'slk1', offer: IB, prospect: '<!channel> *A* & _b_', email: '', phone: '', date: today, time: '00:00', type: 'first', closer: 'Ben', setter: 'Alonzo', funnel: 'VSL', outcome: null, pitched: false, plan: '', revenue: 0, payments: [], bookedOn: today };
    await save(['calls', 'slk1', one]); const team = (await map('clients'))[IB]; await save(['clients', IB, { ...team, team: team.team.map((p) => (p.name === 'Alonzo' ? { ...p, slack: 'U01ABC2DEF3' } : p)) }]); await save(['calls', 'slk1', { ...one, outcome: 'No-Show' }]);
    const text = to(1).at(-1); assert.equal(to(1).length, 2); assert.ok(text.startsWith('👻 *&lt;!channel&gt; A &amp; _b_* *no-showed*'), text); assert.ok(text.includes('<@U01ABC2DEF3>, call them now') && !/\*\*|\\/.test(text), text);
    for (const s of ['slackeod', 'slackcal', 'slackboard']) assert.equal((await post('announce', { offer: IB, service: s })).status, 200); assert.match(to(5)[1], /\*End of day sales overview/); assert.match(to(3)[1], /of 7 confirmed/); assert.match(to(2)[1], /\*Setter leaderboard\*/); assert.equal((await post('announce', { offer: IB, service: 'slackwins' })).status, 400);
  });

  await t.test('who can do what, and what is left behind', async () => {
    const token = (await post('invite', { name: 'M', email: 'm@x.co', offers: [IB] })).body.link.split('=')[1], rep = (await post('join', { token, password: 'member-password' }, '')).cookie, view = await data(rep);
    assert.ok(view.links.length > 5 && view.links.every((l) => l.offer === IB && !('hint' in l) && !('extra' in l))); assert.ok(!JSON.stringify(await data()).match(/pit-good|calendly-good|hooks\.slack|sk-ant/));
    const cl = (await calls()).find((c) => c.offer === 'cl').id; assert.equal((await post('handoff', { id: cl }, rep)).status, 404); assert.equal((await post('connect', { offer: IB, service: 'slack', key: 'x' }, rep)).status, 403); assert.equal((await post('handoff', { id: cl }, '')).status, 401);
    const n = (await calls()).length; await post('disconnect', { offer: IB, service: 'calendly' }); assert.equal((await calls()).length, n, 'calls stay'); await good('calendly', 'calendly-good', { only: 'strategy' }); await run('calendly'); assert.equal((await calls()).length, n, 'and connecting again adds nothing twice');
    await post('save', { del: [['clients', IB]] }); const left = await data(); assert.ok(!left.links.some((l) => l.offer === IB)); assert.ok(left.links.some((l) => l.service === 'claude')); assert.equal((await calls()).filter((c) => c.offer === IB).length, 0);
  });
});
