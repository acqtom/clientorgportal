const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../web/calc.js');
const near = (a, b, d = 0.005) => assert.ok(Math.abs(a - b) <= d, `${a} != ${b}`);

test('VSL example matches the reference portal', () => {
  const v = C.funnel('vsl', C.EXAMPLES.vsl);
  const counts = { clicks: 4000, visits: 3600, plays: 2160, engaged: 1080, starts: 432, submitted: 303, calls: 76, shows: 53, dqs: 8, qualified: 45, units: 14 };
  for (const k in counts) assert.equal(C.people(v[k]), counts[k], k);
  near(v.cpl, 33.07); near(v.costCall, 132.28); near(v.contract, 40484, 0.5); near(v.cashPerCall, 489.08);
  near(v.clickSale, 0.34); near(v.leadSale, 4.46); near(v.costDeal, 741.04);
  near(v.epc, 5.5); near(v.epl, 72.75); near(v.epCall, 291.01); near(v.profit, 12000); near(v.roas, 2.2);
});
test('webinar example matches the reference portal', () => {
  const v = C.funnel('webinar', C.EXAMPLES.webinar);
  const counts = { clicks: 4348, registrants: 1000, attendees: 300, retained: 150, calls: 30, shows: 21, units: 7 };
  for (const k in counts) assert.equal(C.people(v[k]), counts[k], k);
  near(v.cpl, 10); near(v.costAttendee, 33.33); near(v.costCall, 333.33); near(v.costShow, 476.19); near(v.costDeal, 1587.3);
  near(v.contract, 12600); near(v.profit, 2600); near(v.epc, 2.9); near(v.epl, 12.6); near(v.epAttendee, 42);
});
test('every count back-solves its rate', () => {
  for (const kind of ['vsl', 'webinar']) for (const count in C.LINKS[kind]) {
    const s = C.solve(kind, C.EXAMPLES[kind], count, 5);
    assert.equal(C.people(C.funnel(kind, s)[count]), 5, `${kind} ${count}`);
  }
});
test('zero inputs never give NaN or Infinity', () => {
  for (const kind of ['vsl', 'webinar']) {
    const zero = Object.fromEntries(Object.keys(C.EXAMPLES[kind]).map((k) => [k, 0]));
    for (const n of Object.values(C.funnel(kind, zero))) assert.ok(n === null || n === undefined || Number.isFinite(n));
    assert.equal(C.solve(kind, zero, 'units', 5), null);
  }
});
test('dates', () => {
  assert.equal(C.addDays(C.addMonths('2026-12-18', -3), 1), '2026-09-19');
  assert.equal(C.addMonths('2026-03-31', -1), '2026-02-28');
  assert.equal(C.span('2026-09-19', '2026-12-18'), 91);
});
const M = require('../web/metrics.js');
const call = (o) => C.normalise({ id: '1', date: '2026-12-10', bookedOn: '2026-12-08', type: 'first', closer: 'Ben', setter: 'Alonzo', funnel: 'VSL', outcome: 'Closed', pitched: true, plan: 'full', revenue: 3000, payments: [{ date: '2026-12-10', amount: 1000, kind: 'new' }], ...o });

test('calls saved by the first version still count', () => {
  const old = { id: 'a', offer: 'x', prospect: 'P', date: '2026-12-10', type: 'first', closer: 'Ben', showed: true, pitched: true, closed: true, revenue: 3000, cash: 1000 };
  const s = C.stats([C.normalise(old), C.normalise({ ...old, type: 'follow', closed: false, showed: false, pitched: false, cash: 0 })], '2026-12-01', '2026-12-31');
  assert.deepEqual([s.cash, s.revenue, s.deals, s.firstShown, s.second, s.noShow], [1000, 3000, 1, 1, 1, 1]);
});
test('stats count calls, bookings and cash on their own dates', () => {
  const calls = [
    call({ payments: [{ date: '2026-12-10', amount: 1000, kind: 'deposit' }, { date: '2027-01-05', amount: 2000, kind: 'remainder' }, { date: '2026-12-20', amount: 300, kind: 'refund' }], plan: 'deposit' }),
    call({ outcome: '2nd Call', payments: [], revenue: 0 }), call({ outcome: 'No-Show', pitched: false, payments: [], revenue: 0 }),
    call({ outcome: 'Cancelled', pitched: false, payments: [], revenue: 0 }), call({ outcome: 'Rescheduled', pitched: false, payments: [], revenue: 0 }),
    call({ outcome: null, pitched: false, payments: [], revenue: 0, movedFrom: 'z' }),
  ];
  const s = C.stats(calls, '2026-12-01', '2026-12-31');
  assert.deepEqual([s.cash, s.deposits, s.remainder, s.refunds], [1000, 1000, 0, 300]);
  assert.deepEqual([s.booked, s.scheduled, s.firstDone, s.firstShown, s.secondBooked], [5, 4, 3, 2, 1]);
  near(s.showRate, 2 / 3); near(s.closeRate, 0.5);
  assert.equal(C.stats(calls, '2027-01-01', '2027-01-31').cash, 2000);
  assert.equal(C.paid(calls[0]), 2700);
  for (const u of ['Daily', 'Weekly', 'Monthly']) assert.equal(C.buckets(calls, '2026-11-15', '2026-12-31', u).reduce((n, x) => n + x.cash, 0), 1000);
  assert.equal(C.monday('2026-12-18'), '2026-12-14'); assert.equal(C.monday('2026-12-20'), '2026-12-14');
});
test('payment link prices match the reference portal', () => {
  const full = { 1000: 1050, 1500: 1550, 2000: 2100, 2500: 2600, 3000: 3100, 3500: 3600, 4000: 4150, 4500: 4650, 5000: 5150, 5500: 5700, 6000: 6200 };
  const clarity = { 1000: 1400, 1500: 2100, 2000: 2800, 2500: 3500, 3000: 4150, 3500: 4850, 4000: 5550, 4500: 6250, 5000: 6950, 5500: 7650, 6000: 8300 };
  for (const k in full) { assert.equal(M.charge(+k, 2.7), full[k]); assert.equal(M.charge(+k, 27.7), clarity[k]); }
  assert.equal(M.charge(1000, 0), 1000);
});
test('funnel values and scoring', () => {
  const s = C.stats([call()], '2026-12-07', '2026-12-13');
  const v = M.funnelValues([{ meta: 500, clicks: 100, ctr: 1 }, { meta: 500, clicks: 100, ctr: 3 }], s, { newDials: 10, answered: 5 });
  assert.deepEqual([v.spend, v.clicks, v.ctr, v.cpc, v.roas, v.connRate, v.google], [1000, 200, 2, 5, 1, 50, null]);
  const x = (k) => M.FUNNEL.flatMap((g) => g[1]).find((y) => y.k === k);
  const at = (k, n) => M.score(x(k), { [k]: n });
  assert.deepEqual([at('ctr', 2), at('ctr', 1.5), at('ctr', 1), at('ctr', 0.9)], ['green', 'orange', 'orange', 'red']);
  assert.deepEqual([at('cpm', 30), at('cpm', 31), at('cpm', 80), at('cpm', 81)], ['green', 'orange', 'orange', 'red']);
  assert.equal(M.score(x('costBooked'), v), 'low'); assert.equal(at('hook', 5), 'none'); assert.equal(at('ctr', null), 'low');
  const part = (k, n, band, done) => M.score(x(k), { [k]: n, scheduled: 9 }, band, done);
  assert.deepEqual([part('deals', 30, [80, 100], 2 / 7), part('deals', 25, [80, 100], 2 / 7), part('deals', 20, [80, 100], 2 / 7), part('deals', 90, [80, 100], 1)], ['green', 'orange', 'red', 'orange'], 'weekly totals are held to the days so far');
  assert.deepEqual([part('deals', 0, [80, 100], 0), part('deals', 100, [80, 100], 0)], ['low', 'green'], 'the first day');
  assert.deepEqual([part('showRate', 40, [45, 60], 2 / 7), part('refundCount', 3, [2, 1], 2 / 7)], ['red', 'red'], 'rates and limits are never shared out');
  assert.deepEqual([M.bandFrom(x('deals'), 100, null), M.bandFrom(x('cpm'), 50, null), M.bandFrom(x('cpm'), 50, 70), M.bandFrom(x('cpm'), null, null)], [[80, 100], [60, 50], [70, 50], null]);
  for (const bad of [['deals', 50, 60], ['cpm', 50, 40], ['deals', null, 5], ['showRate', 120, 50]]) assert.equal(typeof M.bandFrom(x(bad[0]), bad[1], bad[2]), 'string');
  assert.deepEqual(M.FUNNEL[2][1].map((y) => y.label), ['Dials', 'Connections', 'Connection Rate', 'Calls Booked', 'Calls Show', 'Show Rate', 'Calls DQ', 'DQ Rate', 'Offer Rate', 'Close Rate on Pitched', 'Cash / Live Call', 'AOV', 'Sales Units', 'Deposits', 'Refunds']);
  for (const n of Object.values(M.funnelValues([], C.stats([], 'a', 'b'), {}))) assert.ok(n === null || Number.isFinite(n));
});
