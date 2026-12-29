const test = require('node:test'), assert = require('node:assert/strict');
const R = require('../records.js'), B = require('../bulletin.js'), C = require('../web/calc.js'), { wall } = require('../common.js');
const NOW = wall('2026-12-20T14:10:00'), call = (id, o) => ({ id, offer: 'o', prospect: 'Jordan', email: 'by@x.co', phone: '', date: '2026-12-20', time: '11:00', type: 'first', closer: 'Ben', setter: '', outcome: null, payments: [], revenue: 0, bookedOn: '2026-12-18', ...o });
const run = (calls, now = NOW) => { const b = { calls: new Map(calls.map((c) => [c.id, c])), known: new Map(), team: [], touch() {} }; R.rebooked(b, now); return Object.fromEntries(calls.map((c) => [c.id, c])); };
const next = (o) => call('z', { date: '2026-12-21', time: '05:00', type: 'second', bookedOn: '2026-12-20', ...o });

test('booking again under the same email is a reschedule', () => {
  const { a, z } = run([call('a', { outcome: 'No-Show', auto: 'Missed', setter: 'Kim', setBy: 'dialled' }), next()]);
  assert.deepEqual([a.outcome, a.nextId, a.movedTo, z.movedFrom, z.type, z.bookedOn, z.setter], ['Rescheduled', 'z', { date: '2026-12-21', time: '05:00' }, 'a', 'first', '2026-12-18', 'Kim']);
  const s = C.stats([a, z], '2026-12-20', '2026-12-20'); assert.deepEqual([s.rescheduled, s.noShow, s.booked], [1, 0, 0]);
  const again = JSON.stringify([a, z]); run([a, z]); assert.equal(JSON.stringify([a, z]), again, 'settled');
  assert.equal(run([call('a', { outcome: 'Cancelled' }), next({ bookedOn: '2026-12-25', date: '2026-12-27' })]).a.outcome, 'Rescheduled'); assert.equal(run([call('a', { date: '2026-12-22' }), next({ date: '2026-12-23' })]).a.outcome, 'Rescheduled', 'before the first has happened');
  const early = run([call('a', { date: '2026-12-24' }), next()]); assert.deepEqual([early.a.outcome, early.z.movedFrom], ['Rescheduled', 'a'], 'moved to an earlier day');
  const phone = run([call('a', { email: '', phone: '+1 305 555 0100', outcome: 'Cancelled' }), next({ phone: '3055550100' })]); assert.equal(phone.z.movedFrom, 'a'); assert.equal(run([call('a', { email: 'one@x.co', phone: '3055550100', outcome: 'Cancelled' }), next({ phone: '3055550100' })]).z.movedFrom, undefined, 'two people on one phone');
});
test('a call that took place is followed by a 2nd call, not a reschedule', () => {
  for (const o of [{ outcome: 'No Close' }, { outcome: '2nd Call' }, { outcome: 'Closed' }, {}, { recording: 'https://f' }]) { const { a, z } = run([call('a', { ...o }), next()]); assert.deepEqual([a.outcome, z.movedFrom, z.type], [o.outcome || null, undefined, 'second'], JSON.stringify(o)); }
  const late = run([call('a', { outcome: 'No-Show', auto: 'Missed', date: '2026-12-15' }), next()]); assert.deepEqual([late.a.outcome, late.z.movedFrom], ['No-Show', 'a'], 'rebooked days later: still a no-show'); assert.equal(run([call('a', { outcome: 'No-Show' }), next()]).a.outcome, 'No-Show', 'marked by a person');
  assert.equal(run([call('a'), next({ email: 'else@x.co' })]).z.movedFrom, undefined); assert.equal(run([call('a', { date: '2026-12-22' }), next({ date: '2026-12-23', outcome: 'Cancelled' })]).a.outcome, null, 'a cancelled extra booking moves nothing'); assert.equal(run([call('a', { outcome: 'No-Show', auto: 'Missed', apart: true }), next()]).a.outcome, 'No-Show');
});
test('it can be taken apart: the new booking is cancelled, or a recording turns up', () => {
  const { a, z } = run([call('a', { outcome: 'No-Show', auto: 'Missed', summary: 'x' }), next()]); z.outcome = 'Cancelled'; run([a, z]); assert.deepEqual([a.outcome, a.auto, a.nextId, a.rebook, z.movedFrom, z.bookedOn], ['No-Show', 'Missed', undefined, undefined, undefined, '2026-12-20']);
  const p = run([call('a', { outcome: 'No-Show', auto: 'Missed' }), next()]), b = { calls: new Map([['a', p.a], ['z', p.z]]), team: [{ name: 'Ben', role: 'closer' }], touch() {}, known: new Map([['rec:1', { at: wall('2026-12-20T11:02:00'), title: '', url: 'https://f', by: { name: 'Ben' }, guests: [{ name: '', email: 'by@x.co' }], found: NOW }]]) };
  R.matchRecordings(b, true); assert.deepEqual([p.a.outcome, p.a.recording, p.a.nextId, p.z.movedFrom, p.z.type], [null, 'https://f', undefined, undefined, 'second']); R.logCall(b, 'rec:1', { sales_call: true, outcome: 'No Close', summary: '' }); assert.deepEqual([p.a.outcome, p.z.movedFrom], ['No Close', undefined]);
});
test('sales ops says moved, never new', () => {
  const d = (calls, hour, minute) => ({ offer: 'o', today: '2026-12-20', hour, minute, extra: {}, entries: {}, calls, sales: calls, team: [] }), s0 = B.discordops(d([call('a')], 10, 0), {}).state;
  const held = B.discordops(d([call('a'), next()], 13, 58), s0); assert.equal(held.text, '', 'waits to learn if the first call happened'); const { a, z } = run([call('a', { outcome: 'No-Show', auto: 'Missed' }), next()]);
  const r = B.discordops(d([a, z], 14, 9), held.state); assert.equal(r.text, '🔁 **Jordan** **rescheduled** to Mon, Dec 21 at 5:00 AM ET with **Ben**.'); assert.equal(B.discordops(d([a, z], 14, 20), r.state).text, '');
  assert.match(B.discordops(d([call('a'), next()], 15, 5), s0).text, /^📞 \*\*Jordan\*\* booked a \*\*2nd call\*\* for/); const late = run([call('a', { outcome: 'No-Show', auto: 'Missed', date: '2026-12-15' }), next()]), s1 = B.discordops(d([call('a', { outcome: 'No-Show', date: '2026-12-15' })], 10, 0), {}).state; assert.match(B.discordops(d([late.a, late.z], 10, 5), s1).text, /\*\*rebooked\*\* after a no-show: Mon/);
});
test('two bookings the calendar still has on are two calls: neither has moved', () => {
  const { a, z } = run([call('a', { date: '2026-12-22', live: true }), next({ date: '2026-12-23', live: true })]);
  assert.deepEqual([a.outcome, a.nextId, z.movedFrom], [null, undefined, undefined]);
  // One paired the old way is taken apart once the calendar says it's still on.
  const old = run([call('a', { date: '2026-12-22' }), next({ date: '2026-12-23' })]); assert.equal(old.a.outcome, 'Rescheduled');
  old.a.live = true; run([old.a, old.z]); assert.deepEqual([old.a.outcome, old.a.nextId, old.z.movedFrom], [null, undefined, undefined]);
  // A booking the calendar marked cancelled or moved still pairs with the new one.
  assert.equal(run([call('a', { outcome: 'Cancelled', live: false }), next({ live: true })]).a.outcome, 'Rescheduled');
});
test('a booking the calendar has on but didn\'t read again is put back too', () => {
  const p = run([call('a', { date: '2026-12-22' }), next({ date: '2026-12-23' })]); assert.equal(p.a.outcome, 'Rescheduled');
  const b = { service: 'cal', calls: new Map([['a', p.a], ['z', p.z]]), team: [], touch() {}, known: new Map([['call:1', { to: 'a', was: { outcome: null } }], ['call:2', { to: 'z', was: { outcome: null } }]]) };
  R.meetings(b, []); assert.deepEqual([p.a.outcome, p.a.nextId, p.a.live, p.z.movedFrom], [null, undefined, true, undefined]);
});
