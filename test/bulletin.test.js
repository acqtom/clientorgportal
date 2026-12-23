const test = require('node:test'), assert = require('node:assert/strict');
const B = require('../bulletin.js'), M = require('../web/metrics.js');

const T = '2026-12-20', KIM = '123456789012345678';
const call = (id, o) => ({ id, offer: 'o', prospect: `Lead ${id}`, date: T, time: '15:00', type: 'first', closer: 'Ben', setter: 'Kim', outcome: null, payments: [], revenue: 0, bookedOn: T, ...o });
const paid = (n, date = T) => [{ date, amount: n, kind: 'new', worth: n, value: n }];
const data = (calls, o) => ({ offer: 'o', today: T, hour: 12, extra: {}, daily: null, entries: {}, calls, sales: calls, team: [{ name: 'Ben', role: 'closer' }, { name: 'Kim', role: 'setter', rate: 10, discord: KIM }, { name: 'Lou', role: 'setter', rate: 10 }], ...o });
const base = (k, d) => B[k](d, {}).state;

test('sales ops: says each change once, starting quiet', () => {
  const before = data([call('a'), call('b'), call('c'), call('d'), call('old', { date: '2026-12-10' })]), first = B.discordops(before, {});
  assert.equal(first.text, undefined); assert.equal(B.discordops(before, first.state).text, '');
  const after = data([call('a', { outcome: 'No-Show' }), call('b', { outcome: 'Closed', revenue: 5000 }), call('c', { outcome: 'Cancelled', setter: '' }), call('d', { time: '17:30' }), call('old', { date: '2026-12-10', outcome: 'No-Show' }), call('e', { prospect: '@everyone [x](http://x) **' })]);
  const r = B.discordops(after, first.state), lines = r.text.split('\n');
  assert.equal(lines.length, 5, 'a result from ten days ago is not news'); assert.match(r.text, /Lead a\*\* \*\*no-showed\*\* Sun, Dec 20 at 3:00 PM ET with \*\*Ben\*\*\. <@123456789012345678>, call them now/);
  assert.match(r.text, /closed\*\* with \*\*Ben\*\* for \$5,000/); assert.match(r.text, /No setter on this one/); assert.match(r.text, /rescheduled\*\* to Sun, Dec 20 at 5:30 PM ET with \*\*Ben\*\*\. This is <@\d+>’s lead\./); assert.match(r.text, /booked a call for Sun, Dec 20 at 3:00 PM ET with \*\*Ben\*\*\. Booked by <@\d+>\. ✅ That’s their booked KPI hit today/); assert.ok(!/[^\\]@everyone/.test(r.text) && !r.text.includes('](http'));
  assert.deepEqual(r.users, [KIM]); assert.equal(B.discordops(after, r.state).text, '');
  const many = data(Array.from({ length: 30 }, (_, i) => call('n' + i))); assert.match(B.discordops(many, base('discordops', data([]))).text, /^📅 \*\*30 new calls\*\*/);
});

test('wins: closes and full KPIs, once each', () => {
  const d0 = data([call('a')]), s0 = base('discordwins', d0), d1 = data([call('a', { outcome: 'Closed', revenue: 2000, payments: paid(2000) })], { daily: { setter: { dials: 10, booked: 1 } }, entries: { [`o|Kim|${T}|newDials`]: 12 } });
  const r = B.discordwins(d1, s0); assert.match(r.text, /Ben\*\* closed \*\*Lead a\*\* for \*\*\$2,000\*\*/); assert.match(r.text, /Kim\*\* leads by \$2,000/); assert.match(r.text, /hit \*\*2 of 2 KPIs\*\* today: 12\/10 dials, 1\/1 booked/); assert.equal(B.discordwins(d1, r.state).text, '');
});

test('leaderboard: new leader, the evening table, and last month’s winner', () => {
  const d = (hour, o) => data([call('a', { payments: paid(900) })], { hour, ...o }), s0 = base('discordboard', data([])), lead = B.discordboard(d(12), s0); assert.match(lead.text, /early lead/);
  assert.equal(B.discordboard(d(18), lead.state).text, ''); const night = B.discordboard(d(19), lead.state); assert.match(night.text, /December · 11 days left/); assert.match(night.text, /🥇 \*\*Kim\*\* · \$90 commission\n/); assert.doesNotMatch(night.text, /unit/); assert.equal(B.discordboard(d(20), night.state).text, '');
  assert.match(B.discordboard(d(1, { today: '2027-01-01' }), night.state).text, /December winner:\*\* <@123456789012345678> with \$900 collected/); assert.match(B.discordboard(d(9), {}, true).text, /Setter leaderboard/);
});

test('tomorrow: one short nudge at a time, taking turns', () => {
  const next = '2026-12-21', calls = (o) => [call('a', { date: next, setBy: 'dialled', ...o }), call('b', { date: next, time: '09:00', handoff: { sent: true } }), call('n', { date: next, setter: '', time: '16:00' }), call('x', { date: next, outcome: 'Cancelled' })];
  const d = (hour, minute, o, list = calls()) => data(list, { hour, minute, teamGoals: { confirmed: 10, dials: 200 }, ...o }), go = (x, st) => B.discordcal(x, st), s0 = base('discordcal', d(8, 0));
  assert.equal(go(d(8, 59), s0).text, undefined, 'quiet before 9'); assert.deepEqual(go(d(23, 0), s0).state, s0, 'and from 11');
  const said = []; let st = s0; for (let h = 9; h < 23; h++) for (const m of [1, 11, 31, 41]) { const r = go(d(h, m), st); st = r.state; if (m % 30 === 1) said.push(r.text); else assert.equal(r.text, '', 'one each half hour'); }
  assert.ok(said.every((x) => x && !x.includes('\n') && x.length < 170), said.join('\n'));
  assert.deepEqual(said.slice(0, 8), ['📅 1 of 10 confirmed for tomorrow. **9 to go** today.', '🙋 **Lead n** at 4:00 PM tomorrow has no setter. Who’s calling them?', '<@123456789012345678>, **Lead a** at 3:00 PM tomorrow still isn’t confirmed. I know you’ve tried them. Give it one more go today.', '**Lou**, you’re **3 bookings** off your KPI. Get them in today.',
    '👀 2 calls for tomorrow still aren’t confirmed. Let’s lock them in today.', said[1], '<@123456789012345678>, **80 more dials** to hit your KPI today.', '**Lou**, **80 more dials** to hit your KPI today.']);
  assert.ok(said.slice(-6).some((x) => / before bed\./.test(x)) && said.some((x) => x.includes('Team’s at 0 of 200 dials'))); assert.deepEqual(go(d(9, 31), go(d(9, 1), s0).state).users, []); assert.equal(go(d(9, 1, { fresh: false }), s0).text, '', 'waits for today’s numbers');
  const news = (list) => go(d(10, 10, { fresh: false }, list), s0).text; assert.equal(news([...calls(), call('new', { date: next })]), '🆕 **Lead new** is on for tomorrow at 3:00 PM. <@123456789012345678>, lock them in. 1 of 10 confirmed for tomorrow.');
  assert.equal(news(calls({ handoff: { sent: true } })), '✅ **Lead a** is confirmed at 3:00 PM. Nice one, **Kim**. 2 of 10 confirmed for tomorrow.'); assert.match(news(calls({ outcome: 'Cancelled' })), /^❌ \*\*Lead a\*\* is off tomorrow’s calendar\./);
  assert.equal(news([...calls({ handoff: { sent: true } }), call('p', { date: next }), call('q', { date: next })]), '📅 Tomorrow just changed: 2 added, 1 confirmed. 2 of 10 confirmed for tomorrow.');
  assert.ok(!/🆕|❌/.test(go(d(9, 0, { today: next }), s0).text), 'a new day starts clean'); assert.ok(go(d(17, 0), { base: 1, day: '2026-12-19', team: '2026-12-20 16', people: '' }).text, 'works from what was saved before');
  const full = (h) => d(h, 5, { teamGoals: { confirmed: 1 }, team: [] }, [call('b', { date: next, handoff: { sent: true } })]), f = go(full(10), { base: 1 }); assert.match(f.text, /locked in/); assert.equal(go(full(11), f.state).text, '', 'said once');
  assert.match(B.discordcal(d(3, 0, { teamGoals: null, extra: { target: '8' } }), {}, true).text, /^📅 1 of 8 confirmed/); assert.match(B.discordcal(d(12, 0, { teamGoals: null }), {}, true).text, /1 of 10 confirmed/);
});

test('end of day: the numbers, each person, the month and tomorrow', () => {
  const calls = [call('a', { outcome: 'Closed', live: true, payments: paid(3000) }), call('b', { outcome: 'No Close' }), call('c', { outcome: 'No-Show' }), call('late', { time: '20:00' }), call('miss', { time: '10:00' }), call('gone', { outcome: 'Cancelled' }),
    call('again', { date: '2026-12-01', bookedOn: '2026-12-01', outcome: 'Closed', live: true, payments: [...paid(1000, '2026-12-01'), { date: T, amount: 500, kind: 'remainder' }] }), call('next', { date: '2026-12-21' })];
  const d = (hour, o) => data(calls, { hour, ...o }), s0 = base('discordeod', data([])); assert.equal(B.discordeod(d(18), s0).text, undefined);
  const r = B.discordeod(d(19, { monthGoal: 31000 }), s0), has = (x) => assert.ok(r.text.includes(x), `${x}\n\n${r.text}`);
  ['Sunday, Dec 20', 'Cash collected: **$3,500**', 'AOV: **$3,000** from 1 new sale', 'calendar: **5**, plus 1 cancelled or moved', 'Showed: **2** · No-shows: **1** · Not logged: **1** · Still to come tonight: **1**', 'Show rate: **67%**', 'Close rate: **50%** · Closed: **1**',
    '❌ **Kim**', '❌ **Lou** · hit 0 of 4 KPIs', '**Ben** · 5 calls · 2 showed · 1 closed · 50% close rate · $3,500', 'December target: $4,500 of $31,000** (14%)', 'Off track, $15,500 behind', 'Run rate: $225 a day, on pace for $6,975', 'Needed: $2,410 a day for the next 11 days',
    'Confirm 1 call for tomorrow: **Lead next**', 'log the result of 1 call from today: **Lead miss**', 'about 14 more sales'].forEach(has);
  for (const [k, h] of [['discordeod', 19]]) { const held = B[k](d(h, { fresh: false }), s0); assert.equal(held.text, undefined, 'waits for today’s numbers'); assert.ok(B[k](d(h), held.state).text); }
  const wide = data([call('y1', { date: '2026-12-19', bookedOn: '2026-12-19', outcome: 'Closed', payments: paid(800, '2026-12-19') })], { hour: 19, entries: { [`o|Kim|2026-12-19|newDials`]: 90, [`o|Kim|${T}|newDials`]: 7 } }); assert.match(B.discordeod(wide, s0).text, /7\/80 dials · 0\/15 connections · 0\/3 booked · \$0\/\$150 commission · 0 showed/, 'yesterday is never counted');
  assert.equal(B.discordeod(d(20), r.state).text, undefined, 'once a day'); assert.ok(!B.discordeod(d(19), s0).text.includes('target:')); assert.match(B.discordeod(data([], { team: [] }), {}, true).text, /Nothing missed today/);
});

test('monthly pace: first day, last day and a target already hit', () => {
  const a = M.pace(0, 3100, '2026-12-01', 31); assert.deepEqual([a.on, a.short, Math.round(a.need)], [false, 100, 103]); const b = M.pace(3000, 3100, '2026-12-31', 31); assert.deepEqual([b.left, b.need, b.on], [0, 100, false]);
  const c = M.pace(4000, 3100, '2026-12-10', 31); assert.deepEqual([c.rest, c.need, c.on], [0, 0, true]); assert.equal(M.pace(1000, 3100, '2026-12-10', 31).on, true);
});

test('sales ops: says whose call it is, once', () => {
  const s0 = base('discordops', data([call('a', { setter: '' }), call('b', { setter: '', outcome: 'Cancelled' }), call('c', { setter: 'Lou' }), call('old', { setter: '', date: '2026-12-18' })]));
  const d = data([call('a', { setBy: 'dialled' }), call('b', { setBy: 'hand', outcome: 'Cancelled' }), call('c', { setBy: 'booked' }), call('old', { date: '2026-12-18' })]), r = B.discordops(d, s0), l = r.text.split('\n'); assert.equal(l.length, 3);
  assert.equal(l[0], '🙋 **Lead a** (Sun, Dec 20 at 3:00 PM ET) is now <@123456789012345678>’s call (has been dialling this lead).'); assert.match(l[1], /call\. It still needs a new time\.$/); assert.match(l[2], /call, not \*\*Lou\*\*’s \(booked it\)/); assert.equal(B.discordops(d, r.state).text, '');
  const many = (setter) => data(Array.from({ length: 9 }, (_, i) => call('n' + i, { setter }))); assert.equal(B.discordops(many('Kim'), base('discordops', many(''))).text, '🙋 **9 calls now have a setter:** **Kim** 9.');
  const before = base('discordops', many('')); for (const k in before.calls) before.calls[k].length = 3; assert.equal(B.discordops(many('Kim'), before).text, '', 'quiet the first time after this was added');
});

test('a lone closer gets all the cash, and two closers only their own', () => {
  const calls = [call('a', { outcome: 'Closed', payments: paid(1000) }), call('loose', { closer: '', setter: '', date: '', bookedOn: '', payments: paid(400) })], two = data([]).team.concat({ name: 'Cy', role: 'closer' });
  for (const [k, one, own] of [['discordeod', /Ben\*\* .*close rate · \$1,400/, /Ben\*\* .*close rate · \$1,000/], ['discordboard', /Ben\*\* · \$1,400/, /Ben\*\* · \$1,000/]]) { assert.match(B[k](data(calls), {}, true).text, one); assert.match(B[k](data(calls, { team: two }), {}, true).text, own); }
});

test('leaderboard: a closer with a commission % shows commission and how far to their goal', () => {
  const d = data([call('a', { outcome: 'Closed', payments: paid(1000) })], { hour: 19 }); d.team = d.team.map((p) => (p.role === 'closer' ? { ...p, rate: 10 } : p));
  const name = d.team.find((p) => p.role === 'closer').name; assert.match(B.discordboard(d, {}, true).text, new RegExp(name + '\\*\\* · \\$100 commission$', 'm'));
  d.entries = { ...d.entries, [`${d.offer}|${name}|goal|commission`]: 400 }; assert.match(B.discordboard(d, {}, true).text, /\$100 commission · 25% of \$400 goal$/m);
});

test('leaderboard: touch-ups from the Scorecards page add on top of the calls', () => {
  const d = data([call('a', { payments: paid(900) })], { hour: 19, adjust: { '2026-12': { 'setter|Lou': { cash: 1500, closes: 2 }, 'setter|Kim': { cash: -100 } } } });
  const text = B.discordboard(d, {}, true).text; assert.match(text, /🥇 \*\*Lou\*\* · \$150 commission/); assert.match(text, /🥈 \*\*Kim\*\* · \$80 commission/);
  assert.equal(M.race(['Kim'], d.sales, '2026-12-01', T, require('../web/calc.js').stats, 'setter', { Kim: { cash: 50 } })[0].s.cash, 950);
});

test('wins: every $1,000 of commission this month, once each, quiet the first time', () => {
  const team = [{ name: 'Ben', role: 'closer', rate: 10 }, { name: 'Kim', role: 'setter', rate: 10, discord: KIM }, { name: 'Lou', role: 'setter' }];
  const cash = (n, more = []) => data([call('a', { payments: paid(n) }), ...more], { team });
  const old = { base: 1, closed: [], day: T, hit: [] }; // a channel from before milestones: it only learns where people are
  const s0 = B.discordwins(cash(15000), old); assert.equal(s0.text, ''); assert.deepEqual(s0.state.paid.at, { 'setter|Kim': 1, 'closer|Ben': 1 });
  const r = B.discordwins(cash(42000), s0.state); assert.match(r.text, new RegExp(`<@${KIM}> just hit \\*\\*\\$4,000 in commission\\*\\* this month!`)); assert.match(r.text, /\*\*Ben\*\* just hit \*\*\$4,000 in commission/); assert.deepEqual(r.users, [KIM]);
  assert.equal(B.discordwins(cash(42000), r.state).text, ''); assert.equal(B.discordwins(cash(39000), r.state).text, '', 'a refund doesn’t say it again');
  const self = B.discordwins(cash(42000, [call('b', { setter: '', payments: paid(10000) })]), r.state); assert.match(self.text, /Ben\*\* just hit \*\*\$5,000.*\n?/); assert.doesNotMatch(self.text, /Kim/, 'self-set cash is the closer’s, at 15%');
  const next = B.discordwins(data([call('c', { date: '2027-01-02', payments: paid(12000, '2027-01-02') })], { team, today: '2027-01-02' }), r.state); assert.match(next.text, new RegExp(`${KIM}> just hit \\*\\*\\$1,000`)); assert.doesNotMatch(next.text, /Lou/);
});

test('sales ops reminders: each unticked step at its time, in the prospect’s timezone, once, with a 🚨 follow-up', () => {
  const STEPS = require('../web/steps.js').STEPS, next = '2026-12-21';
  const booking = (o = {}) => call('r', { date: next, time: '16:00', bookedOn: T, setter: 'Kim', closer: 'Ben', zone: 'America/New_York', ...o });
  let state = B.discordops({ ...data([]), steps: STEPS, hour: 9, minute: 0 }, {}).state;
  const at = (day, h, m, c) => { const r = B.discordops({ ...data([c]), today: day, steps: STEPS, hour: h, minute: m }, state); state = r.state; return r.text || ''; };
  let c = booking();
  assert.match(at(T, 10, 0, c), /booked a call/); // seen at 10:00, nothing due yet
  assert.equal(at(T, 10, 10, c), '');
  const gc = at(T, 10, 15, c); assert.match(gc, new RegExp(`⏰ <@${KIM}> — \\*\\*Groupchat\\*\\* for \\*\\*Lead r\\*\\*`)); assert.match(gc, /Confirmation page/); assert.doesNotMatch(gc, /Closer vid/, 'the closer waits for the handoff');
  assert.equal(at(T, 10, 16, c), '', 'said once');
  c = booking({ handoff: { answers: { Pain: 'x' }, sent: true }, checks: { 'setter:Groupchat': true, 'call:Handoff': true } });
  const hand = at(T, 10, 40, c); assert.match(hand, /🎬 Handoff done for \*\*Lead r\*\* \(Mon, Dec 21 at 4:00 PM ET\)\. \*\*Ben\*\*, send the \*\*Closer vid\*\* in the GC now\./);
  assert.match(at(T, 10, 45, c), /🚨 <@\d+> — \*\*Confirmation page\*\* still isn’t done/);
  assert.match(at(T, 11, 10, c), /🚨 \*\*Ben\*\* — \*\*Closer vid\*\* still isn’t done/);
  assert.match(at(T, 13, 0, c), /⏰ <@\d+> — \*\*Resource \\?#1\*\* for \*\*Lead r\*\*.*It’s 1:00 PM their time/);
  const eve = at(T, 19, 0, c); assert.match(eve, /⏰ <@\d+> — \*\*Confirmed\*\* for \*\*Lead r\*\*/); assert.doesNotMatch(eve + at(T, 19, 40, c), /Resource \\?#2/, 'one asset a day: #1 already went today');
  c = { ...c, checks: { ...c.checks, 'closer:Closer vid': true, 'setter:Confirmation page': true, 'setter:Resource #1': true } };
  assert.match(at(next, 9, 0, c), /⏰ \*\*Ben\*\* — \*\*Morning asset\*\*/);
  assert.match(at(next, 14, 0, c), /⏰ \*\*Ben\*\* — \*\*Prep text\*\* for/);
  assert.match(at(next, 15, 40, c), /🚨 \*\*Ben\*\* — \*\*Prep text \+ video\*\* for/);
});

test('sales ops reminders: a prospect in London gets assets in London hours, and the first look is quiet', () => {
  const STEPS = require('../web/steps.js').STEPS;
  const c = call('u', { date: '2026-12-21', time: '12:00', setter: 'Kim', closer: 'Ben', phone: '+44 7700 900123' });
  let state = B.discordops({ ...data([c]), steps: STEPS, hour: 15, minute: 0 }, { base: 1, calls: {} }).state; // a channel from before reminders: quiet
  const at = (day, h, m) => { const r = B.discordops({ ...data([c]), today: day, steps: STEPS, hour: h, minute: m }, state); state = r.state; return r.text || ''; };
  assert.equal(at(T, 15, 1), '');
  assert.doesNotMatch(at(T, 18, 0), /Resource \\?#1/, '6 PM ET is 11 PM in London');
  assert.match(at('2026-12-21', 4, 0), /Resource \\?#1.*It’s 9:00 AM their time/, '9 AM in London is 4 AM ET');
});
