// Connects each client's services, keeps their keys encrypted, and runs the updates.
const crypto = require('node:crypto');
const { one, all, run, transaction } = require('./db.js');
const { Stop, need } = require('./stop.js');
const { dayOf, clockOf, dayStart, pool, str } = require('./common.js');
const { addDays } = require('./web/calc.js');
const payments = require('./payments.js'), { CALENDARS, SITE, PRIVATE, ...sources } = require('./sources.js'), records = require('./records.js'), bulletin = require('./bulletin.js'), C = require('./web/calc.js'), reader = require('./reader.js');

// ---------- keys ----------
// CONNECTIONS_KEY lives in Vercel, not in the database, so a copy of the database alone can't open the keys.
const secret = () => { const k = process.env.CONNECTIONS_KEY || ''; return k.length >= 32 ? crypto.createHash('sha256').update(k).digest() : null; };
function lock(text, tied) {
  const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', secret(), iv); c.setAAD(Buffer.from(tied));
  return Buffer.concat([iv, c.update(text, 'utf8'), c.final(), c.getAuthTag()]).toString('base64');
}
function unlock(saved, tied) {
  const b = Buffer.from(saved, 'base64'), key = secret();
  try {
    const d = crypto.createDecipheriv('aes-256-gcm', key, b.subarray(0, 12)); d.setAAD(Buffer.from(tied)); d.setAuthTag(b.subarray(-16));
    return Buffer.concat([d.update(b.subarray(12, -16)), d.final()]).toString('utf8');
  } catch { throw new Stop(400, 'The saved key can’t be opened because CONNECTIONS_KEY changed. Connect it again.'); }
}

const SERVICES = { ...payments, ...sources }, START = { step: 'payments', cursor: '' }, OVERLAP = 30 * 864e5; // a bank payment can take days to clear, so each update looks back a month
const service = (s) => { need(typeof s === 'string' && Object.hasOwn(SERVICES, s), 'Bad request.'); return SERVICES[s]; };
const isPay = (name) => Object.hasOwn(payments, name);
const SHARED = '*'; // Claude's key covers every client

// ---------- saving ----------
// Saves one step and its place, but only if the connection is still the one this update started with.
const keep = (c, state, done, fn) => transaction(async (q) => {
  await q.one('SELECT v FROM meta FOR UPDATE'); // same order as a normal save, so the two never block each other
  if (!await q.one('SELECT 1 AS x FROM connections WHERE id=$1', c.id)) return false;
  if (await fn(q)) await q.run('UPDATE meta SET v=v+1');
  await q.run('UPDATE connections SET state=$1, ready=ready OR $2, error=$3 WHERE id=$4', JSON.stringify(state), done, '', c.id);
  return true;
});
async function savePayments(q, c, rows) {
  const want = new Map(rows.map(([id, v]) => { const key = `${c.offer}|${c.service}|${str(id)}`; return [key, v && JSON.stringify({ id: key, offer: c.offer, source: c.service, ...v, ...(v.of ? { of: `${c.offer}|${c.service}|${v.of}` } : {}) })]; }));
  const old = new Map((await q.all("SELECT id, value FROM items WHERE kind='payments' AND id=ANY($1::text[])", [...want.keys()])).map((x) => [x.id, x.value]));
  const set = [...want].filter(([id, v]) => v && v !== old.get(id)), del = [...want].filter(([id, v]) => !v && old.has(id)).map(([id]) => id);
  if (set.length) await q.run("INSERT INTO items(kind, id, offer, value) SELECT 'payments', id, $1, value FROM unnest($2::text[], $3::text[]) AS t(id, value) ON CONFLICT(kind, id) DO UPDATE SET value=excluded.value", c.offer, set.map((x) => x[0]), set.map((x) => x[1]));
  if (del.length) await q.run("DELETE FROM items WHERE kind='payments' AND id=ANY($1::text[])", del);
  return set.length + del.length > 0;
}
// Form answers for Lead DNA: [id, when, [[question, kind, value], ...]]. One response is saved once.
const saveAnswers = (q, offer, rows) => q.run('INSERT INTO answers(offer, id, at, value) SELECT $1, id, at, value FROM unnest($2::text[], $3::bigint[], $4::text[]) AS t(id, at, value) ON CONFLICT DO NOTHING', offer, rows.map((x) => x[0]), rows.map((x) => x[1]), rows.map((x) => JSON.stringify(x[2])));
async function saveFound(q, c, found, calendar) {
  const b = await records.open(q, c.offer, c.service); let changed = false;
  if (found.meetings) records.meetings(b, found.meetings);
  if (found.unpicked) records.unpick(b, found.unpicked);
  const dialer = found.day && !!await q.one("SELECT 1 FROM connections WHERE offer=$1 AND service='cloudtalk'", c.offer);
  const nums = found.dialer ? records.dialerDay(b, found.dialer) : found.day ? records.crmDay(b, found, (id) => SERVICES[c.service].crmPage(JSON.parse(c.extra), id), dialer) : (found.funnel || []).map(([k, n]) => ['funnel', `${c.offer}|${k}`, n]);
  const day = found.day || found.dialer?.day;
  if (day && day === dayOf(Date.now())) { // what today's read saw, for the king admin on Integrations
    const row = await q.one('SELECT extra FROM connections WHERE offer=$1 AND service=$2', c.offer, c.service);
    if (row) await q.run('UPDATE connections SET extra=$1 WHERE offer=$2 AND service=$3', JSON.stringify({ ...JSON.parse(row.extra), calls: records.callers(b, found.dialer ? { leads: [], ...found.dialer } : found) }), c.offer, c.service);
  }
  if (found.recordings) records.recordings(b, found.recordings);
  if (found.claims) records.dialled(b, found.claims, Date.now());
  if (found.match) { records.matchRecordings(b, calendar); if (calendar) records.noShows(b, found.match); }
  if (found.read) records.logCall(b, ...found.read);
  if (found.answers?.length) await saveAnswers(q, c.offer, found.answers);
  changed = await b.save();
  return await records.numbers(q, c.offer, c.service, nums) || changed;
}

// ---------- reading calls with Claude ----------
const claudeKey = async () => { const c = await one("SELECT * FROM connections WHERE offer=$1 AND service='claude'", SHARED); return c && unlock(c.key, `${SHARED}|claude`); };
const claudeWorks = () => run("UPDATE connections SET error='' WHERE offer=$1 AND service='claude' AND error<>''", SHARED);
const direct = { one, all, run }, ENOUGH = 200; // characters: shorter transcripts have nothing to read
const spoken = (t) => t.split('\n').reduce((n, l) => n + l.slice(l.indexOf(': ') + 1).split(/\s+/).filter(Boolean).length, 0), BARELY = 40; // words: with fewer than this, nobody came
const EMPTY = { sales_call: true, outcome: 'No-Show', offer_made: false, deal_value: 0, plan: 'none', summary: 'Barely anything was said on the recording.', lead: null };
const TOOK = (call) => call?.outcome && !['No-Show', 'Cancelled', 'Rescheduled'].includes(call.outcome); // a call that happened
// The next recording that hasn't been read. One per step, because each takes a few seconds.
async function readNext(c, s, ctx, at) {
  const key = await claudeKey(); if (!key) return { next: null };
  const b = await records.open(direct, c.offer, c.service), closer = (r) => r.by.name, oldest = s.reach ? dayStart([at.from, addDays(dayOf(Date.now()), 1 - s.reach)].filter(Boolean).sort()[0]) : 0;
  for (const [ref, r] of [...b.known].filter(([k, v]) => k.startsWith('rec:') && (!v.done ? v.call || !ctx.calendar : v.call && !v.lead && TOOK(b.calls.get(v.call)) && !b.calls.get(v.call).lead) && v.at >= oldest && k > at.after).sort((x, y) => (x[0] < y[0] ? -1 : 1))) {
    const transcript = await s.transcript(ctx, ref.slice(4)), call = b.calls.get(r.call);
    if (spoken(transcript) < BARELY) { if (r.at > Date.now() - records.SETTLE) continue; return { read: [ref, r.call ? EMPTY : null], next: { ...at, after: ref } }; } // Fathom may still be writing it
    const said = await reader.outcome(key, { title: r.title, closer: call?.closer || closer(r), prospect: call?.prospect || r.guests[0]?.name, transcript }); await claudeWorks();
    return { read: [ref, said], next: { ...at, after: ref } };
  }
  return { next: null };
}
// The next few booked calls with no setter. Two at a time, to stay inside the CRM's limit.
async function claimNext(c, s, ctx, at) {
  const due = records.unclaimed(await records.open(direct, c.offer, c.service), dayOf(Date.now()), at.after).slice(0, 8);
  return due.length ? { claims: await pool(due, (call) => s.dialled(ctx, call), 2), next: { step: 'claim', after: due.at(-1).id } } : { next: { step: 'hand', after: '' } };
}
// The next booked call whose setter call can be turned into a handoff.
async function handNext(c, s, ctx, at) {
  const key = await claudeKey(); if (!key) return { next: null };
  const b = await records.open(direct, c.offer, c.service), today = dayOf(Date.now());
  const due = [...b.calls.values()].filter((x) => !x.outcome && !x.handoff && x.date >= today && x.date <= addDays(today, 14) && x.id > at.after).sort((x, y) => (x.id < y.id ? -1 : 1));
  for (const call of due) {
    // The setter's newest call with them first. It can be from before the booking or after it, like a triage call days later.
    for (const [ref, t] of records.talksFor(b, call).slice(0, 3)) {
      const was = b.known.get('hand:' + call.id); if (was?.talk === ref && (was.done || was.tries >= TRIES)) break; // read already, with nothing to say
      const transcript = await s.transcript(ctx, ref.slice(5)); if (transcript.length < ENOUGH) continue;
      const read = await reader.handoff(key, { prospect: call.prospect, setter: t.by, transcript, ...(await formOf(c.offer)) }); await claudeWorks();
      return { hand: { call: call.id, talk: ref, answers: read?.answers, money: read?.money, heat: read?.heat, pitch: read?.pitch, bucket: read?.bucket }, next: { ...at, after: call.id } };
    }
  }
  return { next: null };
}
const QUESTIONS = require('./web/questions.js'), TRIES = 3;
async function saveHandoff(q, c, { call: id, talk, answers, money, heat, pitch, bucket }) {
  // A read that came back empty is tried again on later passes, up to TRIES times, in case Claude was busy or declined once.
  const b = await records.open(q, c.offer, c.service), call = b.calls.get(id), ok = !!(answers && Object.keys(answers).length), was = b.known.get('hand:' + id);
  b.known.set('hand:' + id, ok ? { talk, done: true } : { talk, tries: (was?.talk === talk ? was.tries || 0 : 0) + 1 });
  if (call && !call.handoff && ok) { call.handoff = { answers, ...(money ? { money } : {}), ...(heat ? { heat } : {}), ...(pitch ? { pitch } : {}), ...(bucket ? { bucket } : {}), sent: false, auto: true }; b.touch('calls', id); }
  return b.save();
}

// ---------- updating ----------
async function step(c, s, ctx, at, state, done) {
  if (isPay(c.service)) {
    const { rows, next } = await s.page(ctx.key, at, s.everything ? 0 : state.since);
    return { next, alive: await keep(c, next ? { since: state.since, began: state.began, at: next } : done, !next, (q) => savePayments(q, c, rows)) };
  }
  const found = at.step === 'match' ? { match: { from: dayStart(state.range.from), began: state.began, seen: ctx.calendarSeen }, next: { step: 'read', after: '', from: state.range.from } } : at.step === 'read' ? await readNext(c, s, ctx, at) : at.step === 'claim' ? await claimNext(c, s, ctx, at) : at.step === 'hand' ? await handNext(c, s, ctx, at) : await s.page(ctx, at, state.range);
  const next = found.next, alive = await keep(c, next ? { ...state, at: next } : done, !next, (q) => (found.hand ? saveHandoff(q, c, found.hand) : saveFound(q, c, found, ctx.calendar)));
  if (alive && found.hand) await post(c.offer, found.hand.call).catch((e) => { if (!(e instanceof Stop)) throw e; }); // the problem is shown on the Slack or Discord row
  return { next, alive };
}
// Booked calls go back further, once, because a payment processor brings in its whole history and each payment needs its call.
const BACK = 60;
// The first update goes back two weeks, or as far as the service says. Later ones look again at the last few days, and further if nobody had the portal open.
function range(state, days = 14) {
  const today = dayOf(Date.now()), back = (n) => addDays(today, -n), last = state.seen && addDays(dayOf(state.seen), -1);
  return { today, from: !last ? back(days - 1) : last < back(60) ? back(60) : last < back(2) ? last : back(2) };
}
// Reads for a few seconds and remembers its place, so a long history comes in over several calls.
// When the way a service is read changes, its last two weeks are read once more. Raise the number to do it again.
const REREAD = { ghl: 1 }; // 1: call length and result moved to meta.call
async function update(c) {
  const s = SERVICES[c.service], saved = JSON.parse(c.state), state = (REREAD[c.service] || 0) > (saved.reread || 0) && !saved.at ? { ...(saved.deep ? { deep: true } : {}) } : saved;
  if (REREAD[c.service]) state.reread = REREAD[c.service]; pay = isPay(c.service), stop = Date.now() + 15000;
  state.began ||= Date.now();
  if (s.reach && !state.seen && state.range?.from < addDays(dayOf(Date.now()), -s.reach)) { delete state.range; delete state.at; } // a first update that began further back starts again
  if (!pay && !state.range) { state.range = range(state, s.reach); if (CALENDARS.includes(c.service) && !state.deep) state.range.back = addDays(state.range.today, -BACK); }
  let at = state.at || (pay ? START : s.first(state.range));
  const done = pay ? { since: state.began - OVERLAP } : { seen: state.began, ...(state.deep ? { deep: true } : {}), ...(state.reread ? { reread: state.reread } : {}) };
  try {
    const ctx = { key: unlock(c.key, `${c.offer}|${c.service}`), extra: JSON.parse(c.extra), memo: {} };
    if (!pay) {
      const on = new Map((await all('SELECT service, state FROM connections WHERE offer=$1', c.offer)).map((x) => [x.service, x.state])), first = CALENDARS.find((x) => on.has(x));
      ctx.calendar = CALENDARS.includes(c.service) ? first === c.service : !!first; // booked calls come from one calendar only, so none is added twice
      if (ctx.calendar && state.range.back) done.deep = true;
      ctx.calendarSeen = first ? JSON.parse(on.get(first)).seen || 0 : 0;
    }
    do {
      if (!pay) ctx.known = await records.knownOf(direct, c.offer, c.service);
      const r = await step(c, s, ctx, at, state, done); if (!r.alive) return { more: false };
      at = r.next;
    } while (at && Date.now() < stop);
    return { more: !!at };
  } catch (e) {
    if (!(e instanceof Stop)) throw e;
    if (e.claude) { // the service itself is fine: finish its update and show the problem on Claude's row
      await run("UPDATE connections SET error=$1 WHERE offer=$2 AND service='claude'", e.message, SHARED); await keep(c, done, true, async () => false); return { more: false };
    }
    // A saved place can go stale between updates. The next try starts this update over.
    await run('UPDATE connections SET error=$1, state=$2 WHERE id=$3', e.message, !pay && [400, 404, 410, 422].includes(e.code) ? JSON.stringify({ seen: state.seen, ...(state.deep ? { deep: true } : {}), ...(state.reread ? { reread: state.reread } : {}) }) : (await one('SELECT state FROM connections WHERE id=$1', c.id))?.state ?? '{}', c.id);
    return { more: false, error: e.message };
  }
}

// ---------- handoffs ----------
const longDay = (d) => new Intl.DateTimeFormat('en-US', { weekday: 'long', month: 'short', day: 'numeric', timeZone: 'UTC' }).format(new Date(d + 'T00:00:00Z'));
const clock = (t) => { const [h, m] = t.split(':'); return `${+h % 12 || 12}:${m} ${h < 12 ? 'AM' : 'PM'}`; };
const mark = (id, fn) => transaction(async (q) => {
  await q.one('SELECT v FROM meta FOR UPDATE');
  const row = await q.one("SELECT value FROM items WHERE kind='calls' AND id=$1", id), call = row && JSON.parse(row.value); if (!call?.handoff || !fn(call)) return null;
  await q.run("UPDATE items SET value=$1 WHERE kind='calls' AND id=$2", JSON.stringify(call), id); await q.run('UPDATE meta SET v=v+1'); return call;
});
// Everything a handoff post shows: the steps the setter does on the call itself (later ones can't be done yet), the closer to tag, the scores and the answers.
const shortDay = (d) => new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' }).format(new Date(d + 'T00:00:00Z'));
async function handoffPost(offer, call) {
  const client = await one("SELECT value FROM items WHERE kind='clients' AND id=$1", offer), team = client ? JSON.parse(client.value).team || [] : [];
  const closer = call.closer && team.find((p) => p.name === call.closer);
  // A manual handoff carries the setter's own pre-call checks. Otherwise they're the setter's "on the call" steps on Today.
  const h = call.handoff, own = Array.isArray(h.precall) ? h.precall.filter((x) => Array.isArray(x) && typeof x[0] === 'string').map(([l, on]) => [l.slice(0, 80), !!on]) : null;
  // Sending it ticks Groupchat and Handoff, so the card shows them ticked.
  const steps = await stepsFor(offer), done = { ...call, checks: STEPS.afterHandoff(call, steps) || call.checks };
  const checks = own || steps.filter(([who, , when]) => who === 'setter' && (!when || /on the call/i.test(when))).map(([who, label]) => [label, STEPS.ticked(done, `${who}:${label}`)]);
  const money = h.money > 0 ? (h.pitch ? `${h.money}/10 · ${String(h.pitch).slice(0, 120)}` : h.money) : 0;
  return { name: call.prospect || 'New lead', closer: call.closer, closerId: closer?.discord || '', closerSlack: closer?.slack || '', setter: call.setter, phone: call.phone, when: `${shortDay(call.date)}${call.time ? ' · ' + clock(call.time) + ' ET' : ''}`,
    checks, money, heat: h.heat || 0, setOn: ['Phone', 'Text'].includes(h.setOn) ? h.setOn : h.auto ? 'Phone' : '', bucket: typeof h.bucket === 'string' ? h.bucket.slice(0, 80) : '', answers: Object.entries(h.answers) };
}
const STEPS = require('./web/steps.js');
const stepsFor = async (offer) => STEPS.stepsOf(Object.fromEntries((await all("SELECT id, value FROM items WHERE kind='settings' AND id=ANY($1::text[])", [`${offer}|steps`, `${offer}|checks`])).map((r) => [r.id.slice(offer.length + 1), JSON.parse(r.value)])));
// Marks the handoff sent before posting, so two updates at once can't post it twice.
async function post(offer, id, again = false) {
  const to = await all("SELECT * FROM connections WHERE offer=$1 AND service IN ('slack','discord') ORDER BY service", offer); if (!to.length) return [];
  const call = await mark(id, (c) => { if (c.offer !== offer || (c.handoff.sent && !again)) return false; c.handoff.sent = true; return true; }); if (!call) return [];
  const h = await handoffPost(offer, call);
  const sent = []; let problem;
  for (const c of to) {
    const s = SERVICES[c.service];
    try { await s.handoff(unlock(c.key, `${offer}|${c.service}`), h); sent.push(s.name); await run("UPDATE connections SET error='' WHERE id=$1 AND error<>''", c.id); } catch (e) { if (!(e instanceof Stop)) console.error(e); problem = e instanceof Stop ? e : new Stop(502, `${s.name} couldn’t be reached. Try again in a minute.`); await run('UPDATE connections SET error=$1 WHERE id=$2', problem.message, c.id); }
  }
  if (!sent.length) { await mark(id, (c) => { c.handoff.sent = false; return true; }); throw problem; }
  const steps = await stepsFor(offer); await mark(id, (c) => { const checks = STEPS.afterHandoff(c, steps); if (!checks) return false; c.checks = checks; return true; });
  return sent;
}
async function handoff(u, b) {
  const row = await one("SELECT offer FROM items WHERE kind='calls' AND id=$1", String(b.id)); need(row && (u.owner || u.offers.includes(row.offer)), 'Not found.', 404); need(secret(), NOT_SET, 503);
  const sent = await post(row.offer, String(b.id), true); need(sent.length, 'Write the handoff and connect Slack or Discord first.'); return { sent };
}

// The questions and buckets a client's handoffs use.
const formOf = async (offer) => { const rows = new Map((await all("SELECT id, value FROM items WHERE kind='settings' AND id=ANY($1::text[])", [`${offer}|questions`, `${offer}|buckets`])).map((r) => [r.id.slice(offer.length + 1), JSON.parse(r.value)])); return { questions: rows.get('questions') || QUESTIONS, buckets: rows.get('buckets') || QUESTIONS.BUCKETS }; };
// The setter's call with this person, with a transcript worth reading: one the minute-by-minute read has seen, or any answered call the CRM has with them.
// When there isn't one, it says why in plain words.
async function setterCall(offer, id) {
  const crms = (await all("SELECT * FROM connections WHERE offer=$1 AND service IN ('ghl','close') AND ready", offer)); need(crms.length, 'Connect GoHighLevel or Close on Integrations first.');
  let found = 0, short = 0, prospect = '';
  for (const c of crms) {
    const s = SERVICES[c.service], ctx = { key: unlock(c.key, `${c.offer}|${c.service}`), extra: JSON.parse(c.extra), memo: {} }, rb = await records.open(direct, c.offer, c.service), call = rb.calls.get(id);
    if (!call) continue; prospect = call.prospect; ctx.known = rb.known;
    const seen = records.talksFor(rb, call).map(([ref, t]) => ({ ref, at: t.at, by: t.by }));
    if (s.dialled && (call.email || call.phone)) for (const d of (await s.dialled(ctx, call)).dials) if (d.id && d.answered && d.secs >= 60 && !seen.some((x) => x.ref === 'talk:' + d.id)) seen.push({ ref: 'talk:' + d.id, at: d.at, by: records.rep(rb.team, d.user)?.name || d.user.name || '' });
    found += seen.length;
    for (const t of seen.sort((x, y) => y.at - x.at).slice(0, 4)) { const transcript = await s.transcript(ctx, t.ref.slice(5)); if (transcript.length >= ENOUGH) return { c, call, transcript, talk: t.ref, by: t.by }; short++; }
  }
  const who = prospect || 'this person', crm = crms.map((c) => SERVICES[c.service].name).join(' or ');
  need(found, `No call with ${who} found in ${crm}. It looks for their email, phone or full name, and needs an answered call of a minute or more.`);
  need(false, `Found ${found === 1 ? 'a call' : found + ' calls'} with ${who}, but ${crm} has no transcript for ${found === 1 ? 'it' : 'them'}. Check that call recording and transcription are on in ${crm}.`);
}
const callOf = async (u, id) => { const row = await one("SELECT offer, value FROM items WHERE kind='calls' AND id=$1", String(id)); need(row && (u.owner || u.offers.includes(row.offer)), 'Not found.', 404); return { offer: row.offer, call: JSON.parse(row.value) }; };
// Handoffs → "Write from setter call": the automatic handoff for one call, right now.
async function autoHand(u, b) {
  const id = String(b.id), { offer, call } = await callOf(u, id); need(secret(), NOT_SET, 503); need(!call.handoff, 'This call already has a handoff. Use Send again to post it.');
  const key = await claudeKey(); need(key, 'Connect Claude on Integrations first.');
  const t = await setterCall(offer, id), form = await formOf(offer);
  const read = await reader.handoff(key, { prospect: call.prospect, setter: t.by, transcript: t.transcript, ...form }); await claudeWorks();
  need(read && Object.keys(read.answers).length, `Claude read the call with ${call.prospect || 'them'} but found nothing to write. Try again, or write it by hand.`);
  await saveHandoff(direct, t.c, { call: id, talk: t.talk, ...read });
  let posted = [], problem = ''; try { posted = await post(offer, id); } catch (e) { if (!(e instanceof Stop)) throw e; problem = e.message; }
  return { ok: true, from: t.by, posted, problem };
}
// Manual handoff: fill the form from a transcript someone drops in, or from the setter's call in the CRM. Nothing is saved: the form is.
async function readHand(u, b) {
  const id = String(b.id), { offer, call } = await callOf(u, id); need(secret(), NOT_SET, 503);
  const key = await claudeKey(); need(key, 'Connect Claude on Integrations first.');
  const given = typeof b.transcript === 'string' ? b.transcript.trim().slice(0, 200000) : '';
  if (b.transcript != null) need(given.length >= ENOUGH, 'That transcript is too short to read. Drop the whole call.');
  const t = given ? { transcript: given, by: String(b.setter || '').slice(0, 80) } : await setterCall(offer, id);
  const read = await reader.handoff(key, { prospect: call.prospect, setter: t.by, transcript: t.transcript, ...(await formOf(offer)) }); await claudeWorks();
  need(read && Object.keys(read.answers).length, 'Claude read the call but found nothing to write. Fill it in by hand.');
  return { ...read, from: t.by || '' };
}

// ---------- what the portal calls ----------
const WAIT = 6e4, STUCK = 9e4; // each connection is read again a minute after its last read
// Members learn only that a service is connected. The king admin also sees the last four characters and any problem.
async function links(u) {
  const rows = await all('SELECT offer, service, hint, ready, error, synced, busy, state, extra FROM connections WHERE $1::boolean OR offer=ANY($2::text[]) ORDER BY offer, service', u.owner, u.offers), now = Date.now();
  return rows.filter((r) => Object.hasOwn(SERVICES, r.service)).map((r) => ({
    offer: r.offer, service: r.service, ready: r.ready, due: !SERVICES[r.service].push && Number(r.busy) < now - STUCK && (Number(r.synced) < now - WAIT || (!r.error && !!JSON.parse(r.state).at)),
    ...(u.owner ? { hint: r.hint, error: r.error, extra: JSON.parse(r.extra) } : {}),
  }));
}
// Any signed-in person's open portal keeps the numbers fresh. One update per connection runs at a time.
async function sync(u, b) {
  const s = service(b.service); need(typeof b.offer === 'string' && (u.owner || u.offers.includes(b.offer)), 'Not found.', 404); if (s.push) return { more: false };
  need(secret(), NOT_SET, 503);
  const now = Date.now(), c = await one(`UPDATE connections SET busy=$1 WHERE offer=$2 AND service=$3 AND busy<$4 AND ($5::boolean OR synced<$6 OR state LIKE '%"at"%') RETURNING *`, now, b.offer, b.service, now - STUCK, u.owner && b.now === true, now - WAIT);
  if (!c) return { more: false };
  let r; try { r = await update(c); } finally { await run('UPDATE connections SET busy=0, synced=$1 WHERE id=$2 AND busy=$3', Date.now(), c.id, now); }
  if (!r.more) await announce(b.offer);
  return u.owner ? r : { more: r.more };
}

// ---------- Discord and Slack channels ----------
// Everything bulletin.js needs to know about one client.
// fresh: every service has been read in the last 20 minutes, so a daily post has the whole day in it. force: post with what there is.
async function brief(q, offer, extra, force) {
  const now = Date.now(), today = dayOf(now), client = await q.one("SELECT value FROM items WHERE kind='clients' AND id=$1", offer); if (!client) return null;
  const rows = await q.all("SELECT kind, id, value FROM items WHERE offer=$1 AND (kind IN ('calls','payments') OR (kind='settings' AND id=ANY($2::text[])) OR (kind='entries' AND split_part(id,'|',3) IN ($3,'goal'))) ORDER BY seq", offer, ['daily', 'payers', 'monthGoal', 'teamGoals', 'adjust', 'steps', 'checks'].map((k) => `${offer}|${k}`), today);
  const of = (kind) => rows.filter((r) => r.kind === kind), set = (k) => { const r = of('settings').find((x) => x.id === `${offer}|${k}`); return r && JSON.parse(r.value); };
  const calls = of('calls').map((r) => C.normalise(JSON.parse(r.value))), on = (await q.all('SELECT service FROM connections WHERE offer=$1 AND ready', offer)).map((x) => x.service).filter(isPay);
  const read = (await q.all('SELECT service, synced, state, error FROM connections WHERE offer=$1', offer)).filter((x) => Object.hasOwn(SERVICES, x.service) && !SERVICES[x.service].push);
  return {
    fresh: !!force || read.every((x) => Number(x.synced) > now - 2 * WAIT && (x.error || !JSON.parse(x.state).at)), offer, today, hour: +clockOf(now).slice(0, 2), minute: +clockOf(now).slice(3), extra, team: JSON.parse(client.value).team || [], daily: set('daily'), steps: STEPS.stepsOf({ steps: set('steps'), checks: set('checks') }), monthGoal: set('monthGoal'), teamGoals: set('teamGoals'), adjust: set('adjust'), calls,
    sales: on.length ? C.live(calls, of('payments').map((r) => JSON.parse(r.value)).filter((p) => on.includes(p.source)), set('payers')).calls : calls, // the same cash the portal shows
    entries: Object.fromEntries(of('entries').map((r) => [r.id, JSON.parse(r.value)])),
  };
}
// Posts whatever is new to a client's channels. What was said is saved before posting, so two updates at once can't say it twice.
// only: a channel whose regular message someone asked for now.
async function announce(offer, only, force) {
  if (!secret()) return;
  for (const { id } of await all('SELECT id FROM connections WHERE offer=$1 AND service=ANY($2::text[]) ORDER BY service', offer, only ? [only] : Object.keys(bulletin))) {
    let out, s;
    try {
      out = await transaction(async (q) => {
        const c = await q.one('SELECT * FROM connections WHERE id=$1 FOR UPDATE', id), d = c && await brief(q, offer, JSON.parse(c.extra), force); if (!d) return null; d.app = c.service.startsWith('slack') ? 'slack' : 'discord';
        const r = bulletin[c.service](d, JSON.parse(c.state), !!only), next = JSON.stringify(r.state);
        if (next !== c.state) await q.run('UPDATE connections SET state=$1 WHERE id=$2', next, id);
        return r.text ? { c, next, text: r.text, users: r.users } : null;
      });
      if (!out) continue;
      s = SERVICES[out.c.service]; await s.say(unlock(out.c.key, `${offer}|${out.c.service}`), out.text, out.users);
      if (out.c.error) await run("UPDATE connections SET error='' WHERE id=$1", id);
    } catch (e) {
      if (!(e instanceof Stop)) console.error(e);
      // It wasn't posted, so it is still news next time.
      if (out) await run('UPDATE connections SET error=$1, state=CASE WHEN state=$2 THEN $3 ELSE state END WHERE id=$4', e instanceof Stop ? e.message : 'The last update couldn’t be posted. It will try again.', out.next, out.c.state, id);
      if (only) throw e;
    }
  }
}
async function announceNow(b) {
  need(/^(discord|slack)(board|cal|eod)$/.test(b.service) && typeof b.offer === 'string', 'Bad request.'); need(secret(), NOT_SET, 503);
  need(await one('SELECT 1 AS x FROM connections WHERE offer=$1 AND service=$2', b.offer, b.service), 'Connect that channel first.', 404);
  await announce(b.offer, b.service); return {};
}
// Does what an open portal does, for every client: reads what is due, then posts. Vercel calls it twice a day, and anything else may
// call it more often. It takes no input, tells the caller nothing and runs at most once a minute, so it needs no password.
async function tick() {
  const start = Date.now(); if (!secret() || !await one("INSERT INTO tries VALUES('tick',1,$1) ON CONFLICT(key) DO UPDATE SET expires=excluded.expires WHERE tries.expires<$2 RETURNING key", start + 6e4, start)) return {};
  const rows = (await all('SELECT offer, service FROM connections ORDER BY synced')).filter((x) => Object.hasOwn(SERVICES, x.service) && !SERVICES[x.service].push), first = (x) => (CALENDARS.includes(x.service) ? 0 : 1);
  for (const x of rows.sort((a, b) => first(a) - first(b))) { // calendars first, so a cancelled call isn't taken for a no-show
    if (Date.now() - start > 3e4) break; // Vercel stops a request at 60 seconds, and one update can take 25
    try { await sync({ owner: true, offers: [] }, { offer: x.offer, service: x.service }); } catch (e) { if (!(e instanceof Stop)) console.error(e); }
  }
  for (const { offer } of await all('SELECT DISTINCT offer FROM connections WHERE service=ANY($1::text[])', Object.keys(bulletin))) await announce(offer, undefined, true); // nothing else may run tonight, so the daily posts don't wait any longer
  await run('DELETE FROM answers WHERE at<$1', start - 200 * 864e5);
  await alerts().catch((e) => { if (!(e instanceof Stop)) console.error(e); });
  if (Date.now() - start < 15e3) await dailyDna().catch((e) => { if (!(e instanceof Stop)) console.error(e); }); // Claude can take half a minute, and Vercel stops at 60 seconds
  return {};
}
const NOT_SET = 'One setup step first: add CONNECTIONS_KEY in Vercel, then redeploy. After that you can connect services.';
const FIELDS = ['location', 'account', 'form', 'video', 'confirm', 'only', 'target', 'page'];
// Copying can bring along line breaks, invisible characters or the word Bearer. No key has any of those in it.
const tidy = (v) => (typeof v === 'string' ? v.trim().replace(/^Bearer\s+/i, '').replace(/[\s\u200b-\u200f\u2060\ufeff]/g, '') : '');
async function connect(b) {
  const s = service(b.service); let key = tidy(b.key); const offer = s.shared ? SHARED : String(b.offer);
  need(secret(), NOT_SET, 503);
  const word = `${s.name} ${s.keyName || 'API key'}`;
  need(key, `Paste the ${word}.`);
  need(/^[\x21-\x7e]+$/.test(key), `That ${word} has characters in it that don’t belong, such as dots from a hidden key. Copy it again with the copy button.`);
  need(key.length >= 8, `That ${word} is too short. Copy the whole thing.`);
  need(key.length <= 8000, `That is too long to be a ${word}. Copy only the key.`);
  const typed = Object.fromEntries(FIELDS.map((k) => [k, str(b.extra?.[k])]).filter((x) => x[1])); let extra = typed;
  if (s.pair) { const second = tidy(b.extra?.secret); need(second, `Paste the ${s.name} Access Key Secret too.`); key = `${key}:${second}`; } // two halves, encrypted together
  const client = s.shared ? null : await one("SELECT value FROM items WHERE kind='clients' AND id=$1", offer); need(s.shared || client, 'That client has been deleted.', 409);
  if (isPay(b.service)) { // a key that can't read payments is refused here, before anything is saved
    s.check(key); await s.page(key, START, 0); if (!s.everything) await s.page(key, { step: 'refunds', cursor: '' }, 0);
  } else extra = { ...typed, ...await s.check(key, typed, client && JSON.parse(client.value).name) };
  await transaction(async (q) => {
    await q.one('UPDATE meta SET v=v+1 RETURNING v');
    const old = s.events && await q.one('SELECT extra FROM connections WHERE offer=$1 AND service=$2', offer, b.service), was = old ? JSON.parse(old.extra) : {};
    if (was.uri && was.uri === extra.uri) extra = { ...(was.pick ? { pick: was.pick } : was.only ? { only: was.only } : {}), ...extra }; // a new key for the same account keeps the ticked events
    need(s.shared || await q.one("SELECT 1 AS x FROM items WHERE kind='clients' AND id=$1", offer), 'That client has been deleted.', 409);
    await drop(q, offer, b.service); // a new key may be a different account, so its payments start from scratch
    await q.run("INSERT INTO connections(id, offer, service, key, hint, state, extra, ready) VALUES($1,$2,$3,$4,$5,'{}',$6,$7)", crypto.randomUUID(), offer, b.service, lock(key, `${offer}|${b.service}`), key.slice(-4), JSON.stringify(extra), !!s.push);
  });
  return {};
}
// Payments go with their connection. Calls, leads and daily numbers already brought in stay, because people have worked on them.
async function drop(q, offer, name) {
  await q.run('DELETE FROM connections WHERE offer=$1 AND service=$2', offer, name);
  if (isPay(name)) await q.run("DELETE FROM items WHERE kind='payments' AND offer=$1 AND starts_with(id, $2)", offer, `${offer}|${name}|`);
}
async function disconnect(b) {
  const s = service(b.service); need(typeof b.offer === 'string', 'Bad request.');
  await transaction(async (q) => { await q.one('UPDATE meta SET v=v+1 RETURNING v'); await drop(q, s.shared ? SHARED : b.offer, b.service); });
  return {};
}
// ---------- choosing which events to bring in ----------
async function eventsOf(b) {
  const s = service(b.service); need(s.events && typeof b.offer === 'string', 'Bad request.'); need(secret(), NOT_SET, 503);
  const c = await one('SELECT * FROM connections WHERE offer=$1 AND service=$2', b.offer, b.service); need(c, `Connect ${s.name} first.`, 404);
  return { s, c, extra: JSON.parse(c.extra) };
}
async function events(b) { const { s, c, extra } = await eventsOf(b); return s.events({ key: unlock(c.key, `${c.offer}|${c.service}`), extra }); }
// An empty pick means every event, including ones made later. The new id stops an update that is still running with the old choice.
async function choose(b) {
  need(Array.isArray(b.pick) && b.pick.length <= 1000 && b.pick.every((p) => p && typeof p.id === 'string' && p.id && p.id.length <= 200 && typeof p.name === 'string'), 'Bad request.');
  const { c, extra } = await eventsOf(b), { only, pick, ...rest } = extra;
  const next = { ...rest, ...(b.pick.length ? { pick: b.pick.map((p) => ({ id: p.id, name: str(p.name) })) } : {}) };
  const row = await one("UPDATE connections SET id=$1, extra=$2, state='{}', error='', busy=0, synced=0 WHERE id=$3 RETURNING id", crypto.randomUUID(), JSON.stringify(next), c.id);
  need(row, 'This connection was just changed somewhere else. Open Edit again.', 409); await run('UPDATE meta SET v=v+1'); return {};
}
// ---------- counts from a custom page (web/track.js) ----------
// Anyone can see a page's site code, so all it can do is add to that client's counts, a little at a time.
const SITES = new Map(), EVENTS = { view: 'visits', start: 'started', submit: 'submitted' };
async function collect(b, ip) {
  const site = String(b.site || ''), now = Date.now(), day = dayOf(now);
  need(SITE.test(site) && (Object.hasOwn(EVENTS, b.e) || b.e === 'step'), 'Bad request.');
  let k = EVENTS[b.e];
  if (b.e === 'step') {
    const n = Number(b.n), name = str(b.step).replace(/[|\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);
    need(Number.isInteger(n) && n >= 1 && n <= 40 && name, 'Bad request.'); k = `step:${String(n).padStart(2, '0')}:${name}`;
  }
  let known = SITES.get(site);
  if (!known || known.until < now) { known = { offer: (await one("SELECT offer FROM connections WHERE service='custom' AND extra LIKE $1", `%"site":"${site}"%`))?.offer, until: now + 6e4 }; SITES.set(site, known); }
  if (!known.offer) return;
  const t = await one(`INSERT INTO tries VALUES($1,1,$2) ON CONFLICT(key) DO UPDATE SET n=CASE WHEN tries.expires<$3 THEN 1 ELSE tries.n+1 END, expires=CASE WHEN tries.expires<$3 THEN excluded.expires ELSE tries.expires END RETURNING n`, 'collect|' + crypto.createHash('sha256').update(String(ip)).digest('hex'), now + 6e4, now);
  if (t.n > 120) return; // one address, a minute
  if (b.e === 'step' && !(await one('SELECT 1 AS x FROM hits WHERE site=$1 AND day=$2 AND k=$3', site, day, k)) && (await one("SELECT count(*)::int AS n FROM hits WHERE site=$1 AND day=$2 AND k LIKE 'step:%'", site, day)).n >= 60) return; // a form has only so many questions
  await run('INSERT INTO hits VALUES($1,$2,$3,1) ON CONFLICT(site, day, k) DO UPDATE SET n=hits.n+1', site, day, k);
  // What was picked on the form, for Lead DNA. Only options: the page never sends what people type.
  const clean = (v, n) => str(v).replace(/[\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
  const picked = b.e === 'submit' && Array.isArray(b.a) ? b.a.slice(0, 30).map((x) => Array.isArray(x) && [clean(x[0], 80), [].concat(x[1]).slice(0, 10).map((y) => clean(y, 80)).filter(Boolean)]).filter((x) => x && x[0] && x[1].length && !PRIVATE.test(x[0])) : [];
  if (picked.length) await saveAnswers({ run }, known.offer, [[`cp:${crypto.randomUUID()}`, now, picked.map(([q, v]) => [q, 'choice', v.length === 1 ? v[0] : v])]]);
}

// ---------- Lead DNA ----------
// Who the marketing brings in: what the forms add up to, and Claude's read of forms and sales calls together.
const DNA_DAYS = 30;
const answersSince = async (offer, days) => (await all('SELECT at, value FROM answers WHERE offer=$1 AND at>=$2 ORDER BY at DESC LIMIT 3000', offer, Date.now() - days * 864e5)).map((r) => JSON.parse(r.value));
// For each question: the top picks, the average, or the latest few written answers. Questions keep the form's order.
function tally(forms, keep = 4) {
  const qs = new Map();
  for (const f of forms) f.forEach(([q, kind, v], i) => {
    let x = qs.get(q); if (!x) qs.set(q, (x = { q, kind, n: 0, i, counts: new Map(), sum: 0, nums: 0, texts: [] }));
    x.n++; x.i = Math.min(x.i, i);
    if (kind === 'number') { if (Number.isFinite(v)) { x.sum += v; x.nums++; } } else if (kind === 'text') { if (x.texts.length < keep && String(v).trim()) x.texts.push(String(v).slice(0, 300)); } else for (const y of [].concat(v)) x.counts.set(y, (x.counts.get(y) || 0) + 1);
  });
  return [...qs.values()].sort((a, b) => a.i - b.i).slice(0, 40).map((x) => ({ q: x.q, kind: x.kind, n: x.n, ...(x.kind === 'number' ? { avg: x.nums ? Math.round((x.sum / x.nums) * 10) / 10 : null } : x.kind === 'text' ? { texts: x.texts } : { top: [...x.counts].sort((a, b) => b[1] - a[1]).slice(0, 8) }) }));
}
async function dna(u, b) {
  const offer = String(b.offer || ''), days = [7, 30, 90].includes(b.days) ? b.days : 30; need(u.owner || u.offers.includes(offer), 'Not found.', 404);
  const forms = await answersSince(offer, days); return { responses: forms.length, questions: tally(forms) };
}
async function profile(offer) {
  const key = await claudeKey(); need(key, 'Connect Claude on the Integrations page first. It reads the answers and calls.');
  const client = await one("SELECT value FROM items WHERE kind='clients' AND id=$1", String(offer)); need(client, 'Not found.', 404);
  const since = addDays(dayOf(Date.now()), -DNA_DAYS), forms = await answersSince(offer, DNA_DAYS);
  const calls = (await all("SELECT value FROM items WHERE kind='calls' AND offer=$1", offer)).map((r) => JSON.parse(r.value)).filter((c) => c.lead && c.date >= since).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 150);
  need(forms.length || calls.length, 'Nothing to read yet: no form answers or read sales calls in the last 30 days.');
  const formText = tally(forms, 60).map((x) => (x.kind === 'text' ? `${x.q}\n${x.texts.map((t) => '- ' + t).join('\n')}` : x.kind === 'number' ? `${x.q}: average ${x.avg}` : `${x.q}: ${x.top.map(([l, n]) => `${l} (${n})`).join(', ')}`)).join('\n\n');
  const callText = calls.map((c) => { const l = c.lead; return `- ${c.outcome || 'Not logged'}, fit ${l.score || '?'}/10. ${l.who} Problems: ${l.problems.join('; ') || '-'}. Wants: ${l.desires.join('; ') || '-'}. Objections: ${l.objections.join('; ') || '-'}.`; }).join('\n');
  const out = await reader.profile(key, { offer: JSON.parse(client.value).name, forms: { count: forms.length, text: formText.slice(0, 60000) }, calls: { count: calls.length, text: callText.slice(0, 60000) } }); await claudeWorks();
  need(out, 'Claude couldn’t read this one. Try again in a few minutes.', 502);
  const line = (v) => str(v).replace(/\s+/g, ' ').trim().slice(0, 400), themes = (l) => (Array.isArray(l) ? l : []).slice(0, 5).map((x) => ({ theme: line(x.theme).slice(0, 80), share: Math.max(0, Math.min(100, Math.round(Number(x.share) || 0))) })).filter((x) => x.theme);
  const value = { at: Date.now(), days: DNA_DAYS, forms: forms.length, calls: calls.length, average: line(out.average), problems: themes(out.problems), desires: themes(out.desires), objections: themes(out.objections), quality: line(out.quality), gap: line(out.gap), fix: line(out.fix) };
  await run("INSERT INTO items(kind, id, offer, value) VALUES('settings', $1, $2, $3) ON CONFLICT(kind, id) DO UPDATE SET value=excluded.value", `${offer}|dna`, offer, JSON.stringify(value)); await run('UPDATE meta SET v=v+1');
  return {};
}
// ---------- problems, posted to #org-notis ----------
// A problem is posted once it has lasted 20 minutes, so a busy moment isn't reported, and again when it's fixed.
const LASTS = 20 * 6e4;
async function alerts(now = Date.now()) {
  const a = await one("SELECT * FROM connections WHERE offer=$1 AND service='discordalerts'", SHARED); if (!a) return;
  const was = JSON.parse(a.state).seen || {}, seen = {}, bad = [], fixed = [];
  const names = new Map((await all("SELECT id, value FROM items WHERE kind='clients'")).map((r) => [r.id, JSON.parse(r.value).name]));
  const label = (k) => { const i = k.lastIndexOf('|'), offer = k.slice(0, i), s = k.slice(i + 1); return `${offer === SHARED ? 'Every client' : names.get(offer) || 'A deleted client'} · ${SERVICES[s]?.name || s}`; };
  for (const c of await all("SELECT offer, service, error FROM connections WHERE error<>'' AND service<>'discordalerts'")) {
    const k = `${c.offer}|${c.service}`, p = was[k]?.e === c.error ? was[k] : { e: c.error, at: now };
    if (!p.sent && now - p.at >= LASTS) { bad.push(`• ${label(k)}: ${c.error}`); p.sent = true; }
    seen[k] = p;
  }
  for (const [k, p] of Object.entries(was)) if (p.sent && !seen[k]) fixed.push(`• ${label(k)}`);
  const text = [bad.length && `**Needs fixing**\n${bad.join('\n')}`, fixed.length && `**Working again**\n${fixed.join('\n')}`].filter(Boolean).join('\n\n');
  if (text) {
    try { await SERVICES.discordalerts.say(unlock(a.key, `${SHARED}|discordalerts`), text); } catch (e) { if (e instanceof Stop) { await run('UPDATE connections SET error=$1 WHERE id=$2', e.message, a.id); return; } throw e; }
  }
  await run("UPDATE connections SET state=$1, error='' WHERE id=$2", JSON.stringify({ seen }), a.id);
}
// Once a day per client, on a tick with time to spare. Clients with nothing to read are skipped.
async function dailyDna() {
  if (!await claudeKey()) return;
  const at = new Map((await all("SELECT offer, value FROM items WHERE kind='settings' AND id LIKE '%|dna'")).map((r) => [r.offer, JSON.parse(r.value).at || 0]));
  const due = (await all("SELECT id FROM items WHERE kind='clients'")).map((r) => r.id).filter((o) => !(at.get(o) > Date.now() - 20 * 36e5)).sort((a, b) => (at.get(a) || 0) - (at.get(b) || 0));
  for (const o of due) { try { return await profile(o); } catch (e) { if (!(e instanceof Stop) || e.status !== 400) throw e; } }
}
module.exports = { alerts, dna, profile, collect, links, sync, connect, events, choose, disconnect, handoff, autoHand, readHand, announce, announceNow, tick, isSetUp: () => !!secret() };
