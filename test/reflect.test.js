const test = require('node:test');
const assert = require('node:assert/strict');
const H = require('../web/reflect.js');
const C = require('../web/calc.js');
const D = '2026-12-10', stats = (calls) => C.stats(calls.map((o, i) => ({ id: String(i), date: D, bookedOn: D, time: '', type: 'first', outcome: null, pitched: false, revenue: 0, plan: '', payments: [], ...o })), D, D);

test('a setter’s day against KPIs', () => {
  const day = (e, goals, past) => { const s = stats([{ outcome: 'No Close' }, { outcome: 'No-Show' }]), list = H.rows('setter', H.values('setter', s, e, 5), goals, past); return { list, v: H.verdict(list), back: H.feedback('setter', list, s) }; };
  let r = day({ newDials: 20, outDials: 42, answered: 31, bookings: 3 }, { dials: 140, booked: 3 });
  assert.deepEqual(r.list.slice(0, 5).map((x) => x.value), [62, 50, 3, 1, 50]); assert.equal(r.v, 'no');
  assert.deepEqual([r.back.stage, r.back.bad, r.back.well], ['dials', ['Dials: 62 against a KPI of 140'], ['Calls booked: 3, KPI hit']]);
  assert.equal(day({ newDials: 140, answered: 30, bookings: 3 }, { dials: 140, booked: 3 }).v, 'yes');
  r = day({}, { dials: 140 }); assert.deepEqual([r.v, r.back.stage], ['wait', 'unlogged'], 'missing numbers are not a miss');
  assert.equal(day({ newDials: 5 }, {}).v, 'none');
  const past = Array.from({ length: 6 }, () => ({ dials: 50, booked: 2 })); r = day({ newDials: 30, bookings: 4 }, {}, past);
  assert.deepEqual([r.back.stage, r.back.well], ['dials', ['Calls booked: 4, their best day in the last 30']], 'without a KPI the usual day is the measure');
});
test('a closer’s day and how close it was', () => {
  const s = stats([{ outcome: 'Closed', pitched: true, revenue: 5000, payments: [{ date: D, amount: 1000, kind: 'new' }] }, { outcome: 'No Close' }, { outcome: 'No Close' }, {}]), list = H.rows('closer', H.values('closer', s, {}, 10), { closes: 2, cash: 4000 });
  assert.deepEqual(Object.fromEntries(list.map((x) => [x.k, x.value && Math.round(x.value)])), { scheduled: 4, shown: 3, showRate: 100, closes: 1, closeRate: 33, cash: 1000, commission: 100 });
  assert.equal(H.feedback('closer', list, s).stage, 'offers'); assert.equal(H.score(list), 0.375);
  const none = H.rows('closer', H.values('closer', stats([]), {}, 0), { showRate: 60 }); assert.equal(H.verdict(none), 'none'); assert.equal(H.score(none), null);
});
