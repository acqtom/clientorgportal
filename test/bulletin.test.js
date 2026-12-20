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
  assert.match(r.text, /closed\*\* with \*\*Ben\*\* for \$5,000/); assert.match(r.text, /No setter on this one/); assert.match(r.text, /moved\*\* to Sun, Dec 20 at 5:30 PM/); assert.ok(!/[^\\]@everyone/.test(r.text) && !r.text.includes('](http'));
  assert.deepEqual(r.users, [KIM]); assert.equal(B.discordops(after, r.state).text, '');
  const many = data(Array.from({ length: 30 }, (_, i) => call('n' + i))); assert.match(B.discordops(many, base('discordops', data([]))).text, /^📅 \*\*30 new calls\*\*/);
});

test('wins: closes and full KPIs, once each', () => {
  const d0 = data([call('a')]), s0 = base('discordwins', d0), d1 = data([call('a', { outcome: 'Closed', revenue: 2000, payments: paid(2000) })], { daily: { setter: { dials: 10, booked: 1 } }, entries: { [`o|Kim|${T}|newDials`]: 12 } });
  const r = B.discordwins(d1, s0); assert.match(r.text, /Ben\*\* closed \*\*Lead a\*\* for \*\*\$2,000\*\*/); assert.match(r.text, /Kim\*\* leads by \$2,000/); assert.match(r.text, /hit \*\*2 of 2 KPIs\*\* today: 12\/10 dials, 1\/1 booked/); assert.equal(B.discordwins(d1, r.state).text, '');
});

test('leaderboard: new leader, the evening table, and last month’s winner', () => {
  const d = (hour, o) => data([call('a', { payments: paid(900) })], { hour, ...o }), s0 = base('discordboard', data([])), lead = B.discordboard(d(12), s0); assert.match(lead.text, /early lead/);
  assert.equal(B.discordboard(d(18), lead.state).text, ''); const night = B.discordboard(d(19), lead.state); assert.match(night.text, /December · 11 days left/); assert.match(night.text, /🥇 \*\*Kim\*\* · \$900/); assert.equal(B.discordboard(d(20), night.state).text, '');
  assert.match(B.discordboard(d(1, { today: '2027-01-01' }), night.state).text, /December winner:\*\* <@123456789012345678> with \$900 collected/); assert.match(B.discordboard(d(9), {}, true).text, /Setter leaderboard/);
});

test('tomorrow: how full it is and who has to act', () => {
  const next = '2026-12-21', d = (hour) => data([call('a', { date: next }), call('b', { date: next, time: '09:00', handoff: { sent: true } }), call('x', { date: next, outcome: 'Cancelled' })], { hour, extra: { target: '10' } }), s0 = base('discordcal', data([]));
  assert.equal(B.discordcal(d(16), s0).text, undefined); const r = B.discordcal(d(17), s0); assert.match(r.text, /1 of 10 calls confirmed/, 'an unconfirmed call does not count'); assert.match(r.text, /confirm 1 call, then book and confirm 8 more\./); assert.ok(r.text.indexOf('9:00 AM') < r.text.indexOf('3:00 PM')); assert.match(r.text, /⚠️ 3:00 PM · \*\*Lead a\*\*/);
  assert.match(r.text, /Lou\*\*, you’re at 0 of 3 bookings today\. 3 more calls to go/); assert.match(r.text, /confirm \*\*Lead a\*\*/); assert.equal(B.discordcal(d(18), r.state).text, undefined);
  const two = (sent) => B.discordcal(data([call('a', { date: next, handoff: { sent: true } }), call('b', { date: next, handoff: { sent } })], { extra: { target: '1' } }), {}, true).text; assert.match(two(false), /1 of 1 calls confirmed\*\*\nStill to do tonight: confirm 1 call\./, 'not done while one is unconfirmed'); assert.match(two(true), /Every call is confirmed/);
});

test('end of day: the numbers, each person, the month and tomorrow', () => {
  const calls = [call('a', { outcome: 'Closed', live: true, payments: paid(3000) }), call('b', { outcome: 'No Close' }), call('c', { outcome: 'No-Show' }), call('late', { time: '20:00' }), call('miss', { time: '10:00' }), call('gone', { outcome: 'Cancelled' }),
    call('again', { date: '2026-12-01', bookedOn: '2026-12-01', outcome: 'Closed', live: true, payments: [...paid(1000, '2026-12-01'), { date: T, amount: 500, kind: 'remainder' }] }), call('next', { date: '2026-12-21' })];
  const d = (hour, o) => data(calls, { hour, ...o }), s0 = base('discordeod', data([])); assert.equal(B.discordeod(d(18), s0).text, undefined);
  const r = B.discordeod(d(19, { monthGoal: 31000 }), s0), has = (x) => assert.ok(r.text.includes(x), `${x}\n\n${r.text}`);
  ['Sunday, Dec 20', 'Cash collected: **$3,500**', 'AOV: **$3,000** from 1 new sale', 'calendar: **5**, plus 1 cancelled or moved', 'Showed: **2** · No-shows: **1** · Not logged: **1** · Still to come tonight: **1**', 'Show rate: **67%**', 'Close rate: **50%** · Closed: **1**',
    '❌ **Kim**', '❌ **Lou** · hit 0 of 4 KPIs', '**Ben** · 5 calls · 2 showed · 1 closed · 50% close rate · $3,500', 'December target: $4,500 of $31,000** (14%)', 'Off track, $15,500 behind', 'Run rate: $225 a day, on pace for $6,975', 'Needed: $2,410 a day for the next 11 days',
    'Confirm 1 call for tomorrow: **Lead next**', 'log the result of 1 call from today: **Lead miss**', 'about 14 more sales'].forEach(has);
  for (const [k, h] of [['discordeod', 19], ['discordcal', 17]]) { const held = B[k](d(h, { fresh: false }), s0); assert.equal(held.text, undefined, 'waits for today’s numbers'); assert.ok(B[k](d(h), held.state).text); }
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
