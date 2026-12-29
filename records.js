// Turns what a service sent into calls, leads and daily numbers, without overwriting what people typed.
// The rule: the portal remembers the last value each service sent. A field changes only when the service sends something new
// and the field is empty or still holds that last value. Anything a person changed stays theirs.
const crypto = require('node:crypto');
const { dayOf, wall, str, low, tel } = require('./common.js');
const C = require('./web/calc.js');

const blank = (v) => v == null || v === '';
// The last 9 digits, so a local number (0410 …) and the same number with its country code (+61 410 …) match.
const nine = (v) => { const d = String(v ?? '').replace(/\D/g, ''); return d.length >= 9 ? d.slice(-9) : ''; };
const same = (a, b) => { const x = low(a.email), p = nine(a.phone); return (!!x && x === low(b.email)) || (!!p && p === nine(b.phone)); };
// A name as first and last word, lower case, so "Ana Test", "ana test" and "Ana Maria Test" are the same. One word isn't enough.
const fullName = (v) => { const w = low(v).replace(/[^\p{L}\p{N} ]+/gu, ' ').trim().split(/\s+/).filter(Boolean); return w.length > 1 ? `${w[0]} ${w.at(-1)}` : ''; };
// The setter calls with this person, newest first. Any one of email, phone or full name is enough: they don't all have to match.
function talksFor(b, call) {
  const n = fullName(call.prospect);
  return [...b.known].filter(([k, v]) => k.startsWith('talk:') && (same(v, call) || (!!n && fullName(v.name) === n))).sort((x, y) => y[1].at - x[1].at);
}
const took = (c) => !['No-Show', 'Cancelled', 'Rescheduled'].includes(c.outcome);
const newId = (service, ref) => `${service}-${crypto.createHash('sha256').update(String(ref)).digest('hex').slice(0, 20)}`;
const starts = (c) => `${c.date} ${c.time || '99'}`;

// Finds a person on the client's team by email, full name, or first name when only one person has it.
function rep(team, who = {}) {
  const parts = (n) => low(n).split(/\s+/).filter(Boolean), [first, last] = parts(who.name), email = low(who.email);
  const exact = team.find((p) => email && low(p.email) === email) || team.find((p) => low(p.name) === low(who.name)); if (exact || !first) return exact;
  const near = team.filter((p) => { const [f, l] = parts(p.name); return f === first && (!l || !last || l.startsWith(last) || last.startsWith(l.replace('.', ''))); });
  return near.length === 1 ? near[0] : undefined;
}

// One client's calls and leads, opened for one service. save() writes only what changed.
async function open(q, offer, service) {
  const rows = (await q.all("SELECT kind, id, value FROM items WHERE offer=$1 AND kind IN ('clients','calls','leads') ORDER BY seq", offer)).map((r) => [r.kind, r.id, r.value]);
  const of = (kind) => new Map(rows.filter((r) => r[0] === kind).map(([, id, v]) => [id, kind === 'calls' ? C.normalise(JSON.parse(v)) : JSON.parse(v)]));
  const before = new Map(rows.map(([k, id, v]) => [`${k}|${id}`, v])), client = [...of('clients').values()][0], calls = of('calls'), leads = of('leads'), touched = new Set();
  const known = new Map((await q.all("SELECT ref, value FROM synced WHERE offer=$1 AND service=$2 AND ref NOT LIKE 'n:%'", offer, service)).map((r) => [r.ref, JSON.parse(r.value)])), was = new Map([...known].map(([k, v]) => [k, JSON.stringify(v)]));
  return {
    offer, service, team: client?.team || [], name: client?.name || '', calls, leads, known, touch: (kind, id) => touched.add(`${kind}|${id}`),
    async save() {
      const set = [...touched].map((k) => { const [kind, id] = k.split('|'), v = (kind === 'calls' ? calls : leads).get(id); return [kind, id, v && JSON.stringify(v)]; });
      const put = set.filter(([k, id, v]) => v && v !== before.get(`${k}|${id}`)), del = set.filter(([k, id, v]) => !v && before.has(`${k}|${id}`));
      if (put.length) await q.run('INSERT INTO items(kind, id, offer, value) SELECT kind, id, $1, value FROM unnest($2::text[], $3::text[], $4::text[]) AS t(kind, id, value) ON CONFLICT(kind, id) DO UPDATE SET value=excluded.value', offer, ...[0, 1, 2].map((i) => put.map((x) => x[i])));
      if (del.length) await q.run('DELETE FROM items USING unnest($1::text[], $2::text[]) AS t(k, i) WHERE kind=t.k AND id=t.i', del.map((x) => x[0]), del.map((x) => x[1]));
      await remember(q, offer, service, [...known].filter(([k, v]) => JSON.stringify(v) !== was.get(k)));
      const gone = [...was.keys()].filter((k) => !known.has(k)); if (gone.length) await q.run('DELETE FROM synced WHERE offer=$1 AND service=$2 AND ref=ANY($3::text[])', offer, service, gone);
      return put.length + del.length > 0;
    },
  };
}
// Only what a service last sent, without opening the client's calls and leads: much less to read.
const knownOf = async (q, offer, service) => new Map((await q.all("SELECT ref, value FROM synced WHERE offer=$1 AND service=$2 AND ref NOT LIKE 'n:%'", offer, service)).map((r) => [r.ref, JSON.parse(r.value)]));
const remember = async (q, offer, service, rows) => { if (rows.length) await q.run('INSERT INTO synced(offer, service, ref, value) SELECT $1, $2, ref, value FROM unnest($3::text[], $4::text[]) AS t(ref, value) ON CONFLICT(offer, service, ref) DO UPDATE SET value=excluded.value', offer, service, rows.map((x) => x[0]), rows.map((x) => JSON.stringify(x[1]))); };
function merge(b, kind, record, now, last) {
  for (const [k, v] of Object.entries(now)) {
    if (v === (last[k] ?? (k === 'outcome' ? null : '')) || (blank(v) && k !== 'outcome')) continue;
    if (!blank(record[k]) && record[k] !== last[k]) continue;
    record[k] = v; b.touch(kind, record.id);
  }
}

// ---------- booked calls ----------
// A call marked as a no-show only because it had no recording. Anything firmer replaces it: a late recording, a cancellation, a new time or a person.
const MISSED = 'Missed', unmiss = (b, c) => { if (c.rebook) { const z = b.calls.get(c.nextId); part(b, c); if (c.outcome !== 'Cancelled') { c.outcome = null; delete c.auto; delete c.summary; } if (z && !z.movedFrom) z.type = typeOf(b, z); return; } if (c.auto !== MISSED) return; c.outcome = null; delete c.auto; delete c.summary; b.touch('calls', c.id); };
// Who a call belongs to, and why: they booked it, spoke to the person, or dialled them. Booking it beats the other two. What someone picked by hand stays, even "no setter".
function claim(b, call, name, how) {
  if (!call || !name || call.setBy === 'hand' || (call.setter && !(how === 'booked' && ['spoke', 'dialled'].includes(call.setBy)))) return;
  call.setter = name; call.setBy = how; b.touch('calls', call.id);
}
const setterOf = (b, u) => { const p = rep(b.team, u); return p?.role === 'setter' ? p.name : ''; };
const fresh = (b, id, o) => ({ id, offer: b.offer, prospect: '', email: '', phone: '', date: '', time: '', type: 'first', closer: '', setter: '', funnel: 'VSL', outcome: null, pitched: false, plan: '', revenue: 0, payments: [], bookedOn: '', ...o });
const typeOf = (b, c) => ([...b.calls.values()].some((x) => x.id !== c.id && same(x, c) && took(x) && starts(x) < starts(c)) ? 'second' : 'first');
const closerOf = (b, who) => { const p = rep(b.team.filter((x) => x.role !== 'admin'), who), all = b.team.filter((x) => x.role === 'closer'); return p?.name || (all.length === 1 ? all[0].name : str(who?.name)); };
// Two bookings by one person: the same email, or the same phone when one of them has no email.
const person = (a, b) => (low(a.email) && low(b.email) ? low(a.email) === low(b.email) : same(a, b));
// Someone who books again has moved their call, unless the first one took place: then it is a 2nd call.
// rebook holds what the first call said before, and first what the new one said, so the pair can be taken apart again.
function part(b, a) {
  const z = b.calls.get(a.nextId), { outcome, auto, summary } = a.rebook;
  Object.assign(a, { outcome, ...(auto ? { auto } : {}), ...(summary ? { summary } : {}) }); for (const k of ['rebook', 'nextId', 'movedTo']) delete a[k]; b.touch('calls', a.id);
  if (z?.movedFrom === a.id) { Object.assign(z, { bookedOn: z.first?.bookedOn || z.bookedOn }); delete z.movedFrom; delete z.first; z.type = typeOf(b, z); b.touch('calls', z.id); }
}
function rebooked(b, now = Date.now()) {
  const all = [...b.calls.values()].filter((c) => c.date && (c.email || tel(c.phone)));
  for (const a of all) if (a.rebook) { const z = b.calls.get(a.nextId); if (!z || (z.outcome === 'Cancelled' && !z.nextId) || (a.live && !a.rebook.outcome)) part(b, a); else if (a.movedTo.date !== z.date || a.movedTo.time !== z.time) { a.movedTo = { date: z.date, time: z.time }; b.touch('calls', a.id); } }
  const booked = (c) => c.first?.bookedOn || c.bookedOn || '';
  for (const z of [...all].sort((x, y) => (starts(x) < starts(y) ? -1 : 1))) {
    if (z.movedFrom || (z.outcome === 'Cancelled' && !z.nextId) || (z.outcome === 'Rescheduled' && !z.nextId)) continue;
    const from = all.filter((a) => {
      if (a === z || a.nextId || a.apart || a.live || a.payments.length || starts(a) === starts(z) || !person(a, z)) return false;
      if (booked(a) === booked(z) ? starts(a) > starts(z) : booked(a) > booked(z)) return false; // the one booked first is the one that moved
      if (starts(z) < starts(a) && (z.outcome || startOf(z) < now)) return false; // a call after one that has been is a follow-up
      return a.outcome ? ['Cancelled', 'Rescheduled', 'No-Show'].includes(a.outcome) : !a.recording && (startOf(a) > now || booked(z) < a.date); // one that has begun may have taken place, so it waits for its result
    }).sort((x, y) => !!x.outcome - !!y.outcome || (starts(x) < starts(y) ? 1 : -1))[0];
    if (!from) continue;
    const a = from; a.rebook = { outcome: a.outcome, ...(a.auto ? { auto: a.auto } : {}), ...(a.summary ? { summary: a.summary } : {}) };
    z.first = { bookedOn: z.bookedOn }; Object.assign(z, { movedFrom: a.id, bookedOn: a.bookedOn, type: a.type }); Object.assign(a, { nextId: z.id, movedTo: { date: z.date, time: z.time } });
    // A no-show who books again on a later day still didn't show, and so does one a person marked.
    if (a.outcome !== 'No-Show' || (a.auto && booked(z) <= a.date)) { a.outcome = 'Rescheduled'; delete a.auto; delete a.summary; }
    if (a.setter && !z.setter && !z.setBy) Object.assign(z, { setter: a.setter, ...(a.setBy ? { setBy: a.setBy } : {}) });
    b.touch('calls', a.id); b.touch('calls', z.id);
  }
}
const zoneOk = (z) => { try { return !!z && !!new Intl.DateTimeFormat('en-US', { timeZone: z }); } catch { return false; } };
function meetings(b, list) {
  const taken = new Set([...b.known].filter(([k]) => k.startsWith('call:')).map(([, v]) => v.to)), at = (ref) => b.calls.get(b.known.get('call:' + ref)?.to);
  for (const m of [...list].sort((x, y) => x.at - y.at)) {
    const ref = 'call:' + m.ref, had = b.known.get(ref), last = had?.to ? had : null;
    if (!last && rep(b.team, m.host)?.role === 'setter') { b.known.set(ref, { to: '', ...(m.up ? { up: m.up } : {}) }); continue; } // a setter's own triage call isn't a sales call
    const now = { date: m.date, time: m.time, prospect: m.prospect || 'No name', email: m.email, phone: m.phone, closer: closerOf(b, m.host), outcome: m.outcome, ...(zoneOk(m.zone) ? { zone: m.zone } : {}) }; // the prospect's own timezone, for reminders
    let to = last?.to;
    if (last) { const call = b.calls.get(to); if (call) { if (now.outcome !== last.was.outcome || now.date !== last.was.date || now.time !== last.was.time) unmiss(b, call); merge(b, 'calls', call, now, last.was); } } // a call someone deleted stays deleted
    else {
      const match = [...b.calls.values()].find((c) => !taken.has(c.id) && c.date === m.date && (!c.time || c.time === m.time) && same(c, m));
      if (match) { to = match.id; merge(b, 'calls', match, now, {}); } else {
        to = newId(b.service, m.ref); const call = fresh(b, to, { ...now, funnel: m.funnel, bookedOn: m.booked < m.date ? m.booked : m.date }); call.type = typeOf(b, call);
        b.calls.set(to, call); b.touch('calls', to);
      }
      taken.add(to);
    }
    // Whether the calendar still has this booking on. One it still has isn't taken to have moved, even when they book a second time.
    const on = b.calls.get(to); if (on && on.live !== !m.outcome) { on.live = !m.outcome; b.touch('calls', to); }
    claim(b, b.calls.get(to), setterOf(b, m.by), 'booked');
    b.known.set(ref, { to, was: now, ...(m.up ? { up: m.up } : {}) });
  }
  // A rescheduled call points at the one that replaced it, and keeps its first booking date.
  for (const m of list) for (const [a, z] of [[m.before && at(m.before), at(m.ref)], [at(m.ref), m.next && at(m.next)]]) {
    if (!a || !z || a === z || z.movedFrom || a.nextId) continue;
    unmiss(b, a);
    Object.assign(z, { movedFrom: a.id, bookedOn: a.bookedOn, type: a.type }); Object.assign(a, { nextId: z.id, movedTo: { date: z.date, time: z.time } }); if (!a.outcome || a.outcome === 'Cancelled') a.outcome = 'Rescheduled';
    if (a.setter && !z.setter && !z.setBy) Object.assign(z, { setter: a.setter, ...(a.setBy ? { setBy: a.setBy } : {}) }); // a moved call stays with its setter
    b.touch('calls', a.id); b.touch('calls', z.id);
  }
  // Every booking this calendar knows, not only the ones read just now: an unchanged booking isn't read again until it starts.
  for (const [k, v] of b.known) { const c = k.startsWith('call:') && v.to && v.was && b.calls.get(v.to); if (c && c.live !== !v.was.outcome) { c.live = !v.was.outcome; b.touch('calls', c.id); } }
  rebooked(b);
}
// Takes out calls from events that are no longer ticked, unless someone has worked on them. Ticking the event again brings them back.
function unpick(b, refs) {
  for (const ref of refs.map((r) => 'call:' + r)) {
    const had = b.known.get(ref), call = had?.to && b.calls.get(had.to); if (!call || !had.to.startsWith(b.service + '-')) continue;
    const start = fresh(b, had.to, had.was), worked = Object.keys(call).some((k) => !['type', 'bookedOn', 'funnel', 'live'].includes(k) && JSON.stringify(call[k]) !== JSON.stringify(start[k]));
    if (!worked) { b.calls.delete(had.to); b.touch('calls', had.to); b.known.delete(ref); }
  }
}

// ---------- leads, dials and the setter scorecard ----------
const shown = (t) => new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(t);
const FIVE = 5 * 6e4, TALK = 2 * 60, WEEKS = 21 * 864e5;
// Returns the day's numbers as [kind, id, n].
function crmDay(b, { day, leads, dials }, link, dialer) { // dialer: CloudTalk counts the dials instead
  const setters = b.team.filter((p) => p.role === 'setter'), who = (u) => setterOf(b, u), only = setters.length === 1 ? setters[0].name : '', out = dials.filter((d) => d.out).sort((x, y) => x.at - y.at);
  for (const l of leads) {
    const ref = 'lead:' + l.ref, last = b.known.get(ref), now = { name: l.name || 'No name', email: l.email, phone: l.phone };
    if (!l.email && !l.phone) continue;
    let to = last?.to;
    if (last) { const x = b.leads.get(to); if (x) merge(b, 'leads', x, now, last.was); } else {
      const match = [...b.leads.values()].find((x) => same(x, l)); to = match?.id || newId(b.service, 'lead' + l.ref);
      if (!match) { b.leads.set(to, { id: to, offer: b.offer, ...now, at: shown(l.at), called: false }); b.touch('leads', to); }
    }
    b.known.set(ref, { ...last, to, was: now, at: l.at });
  }
  // Each waiting lead carries when it came in and its page in the CRM. This also fills them in on leads saved before they did.
  for (const [k, v] of b.known) { const x = k.startsWith('lead:') && b.leads.get(v.to); if (x && !x.called && !(x.when && x.link)) { x.when ||= v.at; x.link ||= link(k.slice(5)); b.touch('leads', x.id); } }
  for (const d of out) { const v = b.known.get('lead:' + d.lead); if (!v || v.called) continue; const x = b.leads.get(v.to); if (x && !x.called) { x.called = true; b.touch('leads', x.id); } b.known.set('lead:' + d.lead, { ...v, called: true }); }
  for (const d of dials) if (d.who && who(d.user)) b.known.set('talk:' + d.id, { at: d.at, by: who(d.user), name: d.who.name || '', email: d.who.email, phone: d.who.phone, secs: d.secs });
  credit(b);
  // Old leads that were called are only history in the CRM, so they don't pile up here.
  for (const [k, v] of b.known) if ((k.startsWith('talk:') && v.at < Date.now() - WEEKS) || (k.startsWith('lead:') && v.at < Date.now() - 3 * WEEKS && b.leads.get(v.to)?.called !== false)) { b.known.delete(k); if (k.startsWith('lead:') && b.leads.delete(v.to)) b.touch('leads', v.to); }

  const n = new Map(), add = (p, k) => { if (p) n.set(`${p}|${k}`, (n.get(`${p}|${k}`) || 0) + 1); }, born = (id) => { const v = b.known.get('lead:' + id); return v && dayOf(v.at) === day; }, reached = new Set(), talked = new Set();
  for (const d of out) {
    const p = who(d.user); if (!p) continue;
    add(p, born(d.lead) ? 'newDials' : 'outDials');
    if (d.answered && !reached.has(p + d.lead)) { reached.add(p + d.lead); add(p, 'answered'); }
    if (d.answered && d.secs >= TALK && !talked.has(p + d.lead)) { talked.add(p + d.lead); add(p, 'conversations'); }
  }
  for (const l of leads) { const first = out.find((d) => d.lead === l.ref && d.at >= l.at), p = (first && who(first.user)) || who(l.owner) || only; add(p, 'leads'); if (first && first.at - l.at <= FIVE) add(p, 'fast'); }
  for (const c of b.calls.values()) if (c.bookedOn === day && !c.movedFrom && setters.some((p) => p.name === c.setter)) add(c.setter, 'bookings');
  return setters.flatMap(({ name }) => ['conversations', 'bookings', 'leads', 'newDials', 'outDials', 'answered', 'fast'].filter((k) => !dialer || !DIALS.includes(k)).map((k) => ['entries', `${b.offer}|${name}|${day}|${k}`, n.get(`${name}|${k}`) || 0]));
}
// A dialler's day (CloudTalk): each setter's dials, connections and conversations, matched to the team by the dialler's user.
// Leads are ticked off as called by phone number, since the dialler doesn't know the CRM's ids.
const DIALS = ['newDials', 'outDials', 'answered', 'conversations'], tail = (p) => String(p || '').replace(/\D/g, '').slice(-9);
function dialerDay(b, { day, dials }) {
  const setters = b.team.filter((p) => p.role === 'setter'), out = dials.filter((d) => d.out).sort((x, y) => x.at - y.at), byPhone = new Map();
  for (const x of b.leads.values()) if (tail(x.phone).length >= 7) byPhone.set(tail(x.phone), x);
  for (const d of out) { const x = tail(d.phone).length >= 7 && byPhone.get(tail(d.phone)); if (x && !x.called) { x.called = true; b.touch('leads', x.id); } }
  const n = new Map(), add = (p, k) => n.set(`${p}|${k}`, (n.get(`${p}|${k}`) || 0) + 1), reached = new Set(), talked = new Set();
  for (const d of out) {
    const p = setterOf(b, d.user); if (!p) continue; const lead = byPhone.get(tail(d.phone)), who = tail(d.phone) || d.id;
    add(p, lead?.when && dayOf(lead.when) === day ? 'newDials' : 'outDials');
    if (d.answered && !reached.has(p + who)) { reached.add(p + who); add(p, 'answered'); }
    if (d.answered && d.secs >= TALK && !talked.has(p + who)) { talked.add(p + who); add(p, 'conversations'); }
  }
  return setters.flatMap(({ name }) => DIALS.map((k) => ['entries', `${b.offer}|${name}|${day}|${k}`, n.get(`${name}|${k}`) || 0]));
}
// Today's calls by who made them in the CRM, for the Integrations page, so a caller who isn't matched to the team shows up.
// Only CRM user names and counts: no lead details.
function callers(b, { day, leads, dials, staff = [] }) {
  const out = dials.filter((d) => d.out), by = new Map();
  for (const d of out) { const k = str(d.user?.name) || str(d.user?.email); by.set(k, (by.get(k) || 0) + 1); }
  const people = [...by].map(([name, n]) => { const p = name && rep(b.team, { name, email: [...dials].find((d) => (str(d.user?.name) || str(d.user?.email)) === name)?.user?.email }); return [name, n, p?.name || '', p?.role || '']; }).sort((x, y) => y[1] - x[1]).slice(0, 12);
  const rung = new Set(out.map((d) => d.lead));
  // Every user in the CRM or dialler, who they're matched to on the Team page, and their calls today. Staff names and emails only.
  const same = (u, d) => (u.email && d.user?.email ? u.email === low(d.user.email) : !!u.name && str(d.user?.name) === u.name);
  const users = staff.filter((u) => u.name || u.email).slice(0, 60).map((u) => { const p = rep(b.team, u), mine = out.filter((d) => same(u, d)); return [u.name, u.email, p?.name || '', p?.role || '', mine.length, mine.filter((d) => d.answered).length]; }).sort((x, y) => y[4] - x[4] || (x[0] < y[0] ? -1 : 1));
  return { day, out: out.length, in: dials.length - out.length, people, users, nobody: out.filter((d) => !str(d.user?.name) && !str(d.user?.email)).length, leads: leads.length, rung: leads.filter((l) => rung.has(l.ref)).length };
}
// A booked call belongs to the setter who last spoke to that person in the two weeks before it.
function credit(b) {
  const from = dayOf(Date.now() - 14 * 864e5);
  for (const c of b.calls.values()) {
    if (c.setter || c.setBy === 'hand' || c.date < from) continue;
    const t = talksFor(b, c).map(([, v]) => v).find((x) => dayOf(x.at) <= c.date && dayOf(x.at + 14 * 864e5) >= c.date);
    if (t) claim(b, c, t.by, 'spoke');
  }
}
// Calls nobody has claimed, so the CRM can be asked who has been dialling that person. A call that has begun is asked about once more, then left.
const CLAIM = 14, PAST = 60; // days ahead, and days back
const startOf = (c) => wall(`${c.date}T${c.time || '23:59'}:00`);
const CLAIMS = 2; // 2: the CRM's calls are read newest first, across pages. Calls checked the old way get one more look.
const unclaimed = (b, today, after) => [...b.calls.values()].filter((c) => !c.setter && c.setBy !== 'hand' && c.id > after && (c.email || tel(c.phone)) && c.date >= C.addDays(today, -PAST) && c.date <= C.addDays(today, CLAIM) && !(b.known.get('claim:' + c.id)?.done && b.known.get('claim:' + c.id).v >= CLAIMS)).sort((x, y) => (x.id < y.id ? -1 : 1));
// asked: [{ id, contact, dials }]. The last setter to dial before it was booked gets it, or else the first to dial after. Someone who got through comes before someone who didn't.
function dialled(b, asked, now) {
  for (const { id, contact, dials } of asked) {
    const c = b.calls.get(id); if (!c) continue;
    const mine = dials.map((d) => ({ ...d, by: setterOf(b, d.user) })).filter((d) => d.by && d.at <= startOf(c)).sort((x, y) => y.at - x.at), before = mine.filter((d) => dayOf(d.at) <= c.bookedOn);
    claim(b, c, (before.find((d) => d.answered) || before[0] || mine.at(-1))?.by, 'dialled');
    b.known.set('claim:' + id, { at: startOf(c), v: CLAIMS, ...(contact ? { contact } : {}), ...(startOf(c) < now ? { done: true } : {}) });
  }
  for (const [k, v] of b.known) if (k.startsWith('claim:') && v.at < now - (PAST + 15) * 864e5) b.known.delete(k);
}
// Daily numbers follow the same rule as fields. Zeros are saved only to correct an earlier number.
async function numbers(q, offer, service, list) {
  const want = list.filter((x) => Number.isFinite(x[2])); if (!want.length) return false;
  const ids = want.map(([k, id]) => `n:${k}|${id}`), sent = await q.all('SELECT service, ref, value FROM synced WHERE offer=$1 AND ref=ANY($2::text[])', offer, ids), last = new Map(sent.filter((r) => r.service === service).map((r) => [r.ref, JSON.parse(r.value)]));
  const auto = (ref, v) => sent.some((r) => r.ref === ref && JSON.parse(r.value) === v); // written by some connection, not typed by hand
  const now = new Map((await q.all("SELECT kind, id, value FROM items WHERE offer=$1 AND kind IN ('entries','funnel') AND id=ANY($2::text[])", offer, want.map((x) => x[1]))).map((r) => [`n:${r.kind}|${r.id}`, JSON.parse(r.value)]));
  const news = want.map(([kind, id, n], i) => [kind, id, n, ids[i]]).filter(([, , n, ref]) => n !== last.get(ref) && (n || last.has(ref))), set = news.filter(([, , , ref]) => !now.has(ref) || auto(ref, now.get(ref)));
  if (set.length) await q.run('INSERT INTO items(kind, id, offer, value) SELECT kind, id, $1, value FROM unnest($2::text[], $3::text[], $4::text[]) AS t(kind, id, value) ON CONFLICT(kind, id) DO UPDATE SET value=excluded.value', offer, set.map((x) => x[0]), set.map((x) => x[1]), set.map((x) => String(x[2])));
  await remember(q, offer, service, news.map(([, , n, ref]) => [ref, n]));
  return set.length > 0;
}

// ---------- recordings ----------
// Setter recordings feed handoffs. Everyone else's wait here to be matched to a call and read.
function recordings(b, list) {
  for (const r of list) {
    const p = rep(b.team, r.by), guest = r.guests.find((g) => g.email);
    if (p?.role === 'setter') { if (guest) b.known.set('talk:' + r.id, { at: r.at, by: p.name, email: guest.email, phone: '', secs: 0 }); continue; }
    if (!b.known.has('rec:' + r.id)) b.known.set('rec:' + r.id, { at: r.at, title: r.title, url: r.url, by: r.by, guests: r.guests, found: Date.now() });
  }
  credit(b);
}
const KEEP = 3 * 864e5, isBy = (b, by, c) => !!c.closer && low(rep(b.team, by)?.name || by.name) === low(c.closer);
// With a calendar connected, a recording with no booking is ignored: it's an onboarding or a team call. Without one, it may be a sales call.
function matchRecordings(b, calendar) {
  const linked = new Set([...b.known].filter(([k, v]) => k.startsWith('rec:') && v.call).map(([, v]) => v.call)), mins = (c) => (c.time ? +c.time.slice(0, 2) * 60 + +c.time.slice(3) : null);
  for (const [k, r] of b.known) {
    if (!k.startsWith('rec:') || r.done) continue;
    let call = r.call && b.calls.get(r.call);
    if (!call) {
      const day = dayOf(r.at), clock = new Intl.DateTimeFormat('en-GB', { timeZone: 'America/New_York', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(r.at), far = (c) => (mins(c) == null ? 0 : Math.abs(mins(c) - mins({ time: clock })));
      const names = r.guests.map((g) => low(g.name)).filter(Boolean), title = low(r.title);
      call = [...b.calls.values()].filter((c) => c.date === day && !linked.has(c.id) && (r.guests.some((g) => same(g, c)) || (far(c) <= 90 && c.time && low(c.prospect).includes(' ') && (names.includes(low(c.prospect)) || title.includes(low(c.prospect)))))).sort((x, y) => far(x) - far(y))[0];
      if (!call) { const near = [...b.calls.values()].filter((c) => c.date === day && c.time && !linked.has(c.id) && (c.rebook ? c.rebook.outcome !== 'Cancelled' : !['Cancelled', 'Rescheduled'].includes(c.outcome)) && far(c) <= 15 && isBy(b, r.by, c)); if (near.length === 1) call = near[0]; } // that closer, at that time, and only one booking it could be
      if (call) { unmiss(b, call); linked.add(call.id); b.known.set(k, { ...r, call: call.id }); if (r.url && !call.recording) { call.recording = r.url; b.touch('calls', call.id); } }
    }
    const given = call ? !!call.outcome : calendar ? r.found < Date.now() - KEEP : !r.guests.length;
    if (given) b.known.set(k, { ...b.known.get(k), done: true });
  }
  for (const [k, v] of b.known) if ((k.startsWith('rec:') && v.done && v.at < Date.now() - 4 * WEEKS) || (k.startsWith('talk:') && v.at < Date.now() - WEEKS)) b.known.delete(k);
}
// A booked call that was never recorded is a no-show. It is left alone unless that is certain:
// its closer's recordings do reach us, the calendar was read after it began (so it wasn't cancelled), and no unexplained recording is close to it.
const SETTLE = 3 * 36e5; // time for a long call to end and Fathom to finish with it
function noShows(b, { from, began, seen }) {
  const recs = [...b.known].filter(([k]) => k.startsWith('rec:')).map(([, v]) => v), linked = new Set(recs.map((r) => r.call).filter(Boolean));
  for (const c of b.calls.values()) {
    if (c.outcome || !c.date || !c.time || c.recording || c.payments.length || linked.has(c.id)) continue;
    const at = wall(`${c.date}T${c.time}:00`), ref = 'miss:' + c.id, theirs = recs.filter((r) => isBy(b, r.by, c));
    if (!(at >= from && at + SETTLE <= began && at <= seen) || !theirs.length || theirs.some((r) => !r.call && Math.abs(r.at - at) <= 90 * 6e4)) continue;
    if (b.known.get(ref)?.at === at) continue; // marked before, and someone took it off
    b.known.set(ref, { at }); Object.assign(c, { outcome: 'No-Show', auto: MISSED, summary: 'Fathom has no recording of this call.' }); b.touch('calls', c.id);
  }
  for (const [k, v] of b.known) if (k.startsWith('miss:') && v.at < Date.now() - 4 * WEEKS) b.known.delete(k);
  rebooked(b);
}
// Who the prospect is, as Claude heard it on the call, for Lead DNA. Nobody types this, so a new reading replaces it.
const clip = (v, n) => String(v || '').replace(/\s+/g, ' ').trim().slice(0, n);
function setLead(b, call, l) {
  if (!call || !l || typeof l !== 'object') return;
  const list = (x) => (Array.isArray(x) ? x : []).map((y) => clip(y, 60)).filter(Boolean).slice(0, 3);
  const lead = { who: clip(l.who, 200), problems: list(l.problems), desires: list(l.desires), objections: list(l.objections), score: Number.isInteger(l.qualification) && l.qualification >= 1 && l.qualification <= 10 ? l.qualification : 0, why: clip(l.why, 160) };
  if (!lead.who && !lead.problems.length && !lead.desires.length && !lead.score) return;
  call.lead = lead; b.touch('calls', call.id);
}
// Logs what Claude read. A call someone already logged is left alone.
// A recording read before Lead DNA existed is read once more, only for who the prospect is.
function logCall(b, ref, r) {
  const rec = b.known.get(ref); if (!rec || (rec.done && rec.lead)) return;
  const again = rec.done; b.known.set(ref, { ...rec, done: true, lead: true });
  if (again) { if (r?.sales_call) setLead(b, b.calls.get(rec.call), r.lead); return; }
  if (!r || !r.sales_call || r.outcome === 'Unclear') return;
  let call = b.calls.get(rec.call);
  if (!call) {
    if (rec.call) return; // deleted by someone
    const g = rec.guests[0], id = newId(b.service, ref), date = dayOf(rec.at), time = new Intl.DateTimeFormat('en-GB', { timeZone: 'America/New_York', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(rec.at);
    call = fresh(b, id, { prospect: g.name || g.email || 'No name', email: g.email, date, time, bookedOn: date, closer: closerOf(b, rec.by), recording: rec.url }); call.type = typeOf(b, call); b.calls.set(id, call); b.known.set(ref, { ...rec, done: true, lead: true, call: id });
  }
  setLead(b, call, r.lead);
  if (call.outcome) return;
  const closed = r.outcome === 'Closed';
  Object.assign(call, { outcome: r.outcome, pitched: closed || (r.offer_made && r.outcome !== 'No-Show'), plan: closed ? (r.plan === 'none' ? 'full' : r.plan) : '', revenue: closed && r.deal_value > 0 && r.deal_value < 1e7 ? Math.round(r.deal_value * 100) / 100 : 0, auto: 'Fathom', summary: String(r.summary || '').trim().slice(0, 600) });
  b.touch('calls', call.id); rebooked(b);
}
module.exports = { callers, dialerDay, knownOf, open, rebooked, person, unclaimed, dialled, meetings, unpick, crmDay, numbers, recordings, matchRecordings, noShows, SETTLE, logCall, same, starts, talksFor, rep };
