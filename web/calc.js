// Pure funnel, date and sales maths. No DOM, so it can be tested in Node.
(function (root) {
  const div = (a, b) => (b ? a / b : null);

  const EXAMPLES = {
    vsl: { spend: 10000, cpc: 2.5, ctr: 2, hook: 35, connect: 90, play: 60, engage: 50, start: 40, complete: 70, dials: 80, book: 25, show: 70, dq: 15, close: 30, aov: 3000, deposits: 20000, cash: 22000 },
    webinar: { spend: 10000, cpc: 2.3, register: 23, attend: 30, retain: 50, book: 20, show: 70, close: 30, aov: 2000 },
  };

  // count -> the rate that drives it, and what it is a share of.
  const LINKS = {
    vsl: {
      clicks: ['cpc', 'spend'], visits: ['connect', 'clicks'], plays: ['play', 'visits'],
      engaged: ['engage', 'plays'], starts: ['start', 'engaged'], submitted: ['complete', 'starts'],
      calls: ['book', 'submitted'], shows: ['show', 'calls'], dqs: ['dq', 'shows'], units: ['close', 'qualified'],
    },
    webinar: {
      clicks: ['cpc', 'spend'], registrants: ['register', 'clicks'], attendees: ['attend', 'registrants'],
      retained: ['retain', 'attendees'], calls: ['book', 'retained'], shows: ['show', 'calls'], units: ['close', 'shows'],
    },
  };

  function funnel(kind, s) {
    const v = { ...s };
    for (const [count, [rate, parent]] of Object.entries(LINKS[kind])) {
      if (count === 'units' && kind === 'vsl') v.qualified = v.shows - v.dqs;
      v[count] = rate === 'cpc' ? (s.cpc ? s.spend / s.cpc : 0) : v[parent] * s[rate] / 100;
    }
    v.contract = v.units * s.aov;
    const leads = kind === 'vsl' ? v.submitted : v.registrants;
    // VSL earnings use cash collected; the webinar model uses total revenue.
    const earned = kind === 'vsl' ? s.cash : v.contract;
    v.cpl = div(s.spend, leads);
    v.costCall = div(s.spend, v.calls);
    v.costAttendee = div(s.spend, v.attendees);
    v.costShow = div(s.spend, v.shows);
    v.costDeal = div(s.spend, v.units);
    v.leads = leads;
    v.leadBook = leads ? v.calls / leads * 100 : null;
    v.cashPerCall = div(s.cash, v.qualified);
    v.clickSale = v.clicks ? v.units / v.clicks * 100 : null;
    v.leadSale = leads ? v.units / leads * 100 : null;
    v.epc = div(earned, v.clicks);
    v.epl = div(earned, leads);
    v.epCall = div(earned, v.calls);
    v.epAttendee = div(earned, v.attendees);
    v.profit = earned - s.spend;
    v.roas = div(earned, s.spend);
    return v;
  }

  // Typing a count back-solves its rate. Returns null when it cannot be solved.
  function solve(kind, s, count, value) {
    const [rate, parent] = LINKS[kind][count];
    const base = funnel(kind, s)[parent];
    if (rate === 'cpc') return value > 0 ? { ...s, cpc: base / value } : null;
    return base > 0 ? { ...s, [rate]: value / base * 100 } : null;
  }

  // Part-people round up, ignoring floating point dust.
  const people = (n) => Math.ceil(n - 1e-6) || 0;

  const parse = (iso) => new Date(iso + 'T00:00:00Z');
  const iso = (d) => d.toISOString().slice(0, 10);
  const addDays = (s, n) => { const d = parse(s); d.setUTCDate(d.getUTCDate() + n); return iso(d); };
  const daysInMonth = (s) => new Date(Date.UTC(+s.slice(0, 4), +s.slice(5, 7), 0)).getUTCDate();
  const addMonths = (s, n) => {
    const d = parse(s.slice(0, 7) + '-01');
    d.setUTCMonth(d.getUTCMonth() + n);
    const first = iso(d);
    return first.slice(0, 8) + String(Math.min(+s.slice(8), daysInMonth(first))).padStart(2, '0');
  };
  const span = (a, b) => Math.round((parse(b) - parse(a)) / 864e5) + 1;

  const OUTCOMES = ['Closed', 'No Close', 'Disqualified', 'No-Show', 'Cancelled', 'Rescheduled', '2nd Call'];
  const SHOWED = ['Closed', 'No Close', 'Disqualified', '2nd Call'];

  // Brings calls saved by the first version up to the current shape.
  function normalise(c) {
    if ('outcome' in c) return c;
    const { closed, showed, cash, type, ...rest } = c;
    return {
      ...rest, type: type === 'first' ? 'first' : 'second', outcome: closed ? 'Closed' : showed ? 'No Close' : 'No-Show',
      time: '', email: '', phone: '', setter: '', funnel: 'VSL', bookedOn: c.date, plan: closed ? 'full' : '',
      payments: cash ? [{ date: c.date, amount: cash, kind: 'new', atCall: true }] : [],
    };
  }

  // Calls count on the day they happen, bookings on the day they were booked, and cash on the day it was paid.
  // "Done" means the call is logged and was not cancelled or moved, so upcoming calls never drag a show rate down.
  function stats(calls, from, to) {
    const t = { cash: 0, newCash: 0, deposits: 0, remainder: 0, refunds: 0, refundCount: 0, revenue: 0, deals: 0, booked: 0, firstBooked: 0, secondBooked: 0, scheduled: 0, shown: 0, first: 0, firstDone: 0, firstShown: 0, second: 0, secondDone: 0, secondShown: 0, pitched: 0, closedFirst: 0, closedSecond: 0, depositDeals: 0, fullDeals: 0, planDeals: 0, noShow: 0, cancelled: 0, rescheduled: 0, dq: 0 };
    const closers = new Set(), inside = (d) => d >= from && d <= to;
    t.outcomes = Object.fromEntries(OUTCOMES.map((o) => [o, 0]));
    for (const c of calls) {
      for (const p of c.payments) {
        if (!inside(p.date)) continue;
        if (p.kind === 'refund') { t.refunds += p.amount; t.refundCount++; continue; }
        t.cash += p.amount;
        t[{ new: 'newCash', deposit: 'deposits', remainder: 'remainder' }[p.kind]] += p.amount;
      }
      const nth = c.type === 'first' ? 'first' : 'second';
      // A moved call keeps its original booking, so it is not counted as booked twice.
      if (!c.movedFrom && inside(c.bookedOn)) { t.booked++; if (nth === 'first') t.firstBooked++; }
      if (!inside(c.date)) continue;
      if (c.outcome) t.outcomes[c.outcome]++;
      if (c.outcome === 'Cancelled') { t.cancelled++; continue; }
      if (c.outcome === 'Rescheduled') { t.rescheduled++; continue; }
      t.scheduled++; t[nth]++; closers.add(c.closer);
      if (!c.outcome) continue;
      t[nth + 'Done']++;
      if (c.outcome === 'No-Show') { t.noShow++; continue; }
      t.shown++; t[nth + 'Shown']++;
      if (c.pitched) t.pitched++;
      if (c.outcome === 'Disqualified') t.dq++;
      if (c.outcome === '2nd Call' && nth === 'first') t.secondBooked++;
      if (c.outcome === 'Closed') {
        t.deals++; t.revenue += c.revenue;
        t[nth === 'first' ? 'closedFirst' : 'closedSecond']++;
        t[{ deposit: 'depositDeals', plan: 'planDeals' }[c.plan] || 'fullDeals']++;
      }
    }
    t.closers = closers.size;
    t.showRate = div(t.firstShown, t.firstDone);
    t.closeRate = div(t.deals, t.pitched);
    return t;
  }

  function buckets(calls, from, to, unit) {
    const out = [];
    for (let start = from; start <= to;) {
      const next = unit === 'Monthly' ? addMonths(start.slice(0, 8) + '01', 1) : addDays(start, unit === 'Weekly' ? 7 : 1);
      const end = addDays(next, -1) < to ? addDays(next, -1) : to;
      out.push({ start, end, revenue: 0, cash: 0 });
      start = next;
    }
    const add = (date, key, n) => { const b = out.find((x) => date >= x.start && date <= x.end); if (b) b[key] += n; };
    for (const c of calls) {
      if (c.outcome === 'Closed') add(c.date, 'revenue', c.revenue);
      for (const p of c.payments) if (p.kind !== 'refund') add(p.date, 'cash', p.amount);
    }
    return out;
  }
  const monday = (s) => addDays(s, -((parse(s).getUTCDay() + 6) % 7));
  const paid = (c) => c.payments.reduce((n, p) => n + (p.kind === 'refund' ? -p.amount : p.amount), 0);

  const api = { EXAMPLES, LINKS, funnel, solve, people, addDays, addMonths, daysInMonth, span, monday, OUTCOMES, SHOWED, normalise, stats, buckets, paid };
  if (typeof module !== 'undefined') module.exports = api; else root.Calc = api;
})(globalThis);
