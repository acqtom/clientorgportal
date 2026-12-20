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

  const upfront = (c) => c.payments.reduce((n, p) => n + (['new', 'deposit'].includes(p.kind) ? p.amount : 0), 0);

  // For a client with a payment processor connected: the processor's payments replace cash typed by hand.
  // A person is one unit however many times they pay, dated on their first payment. Their first payment carries
  // worth (that first payment: what a new sale brought in, so later payments never change AOV) and value (the deal value on their closed call, if that is more).
  // links: who paid -> the id of the call they belong to, or 'none', for people who paid with a different email.
  const phoneKey = (p) => { const d = String(p || '').replace(/\D/g, ''); return d.length >= 7 ? 'tel:' + d.slice(-10) : ''; };
  const payer = (p) => String(p.email || '').trim().toLowerCase() || phoneKey(p.phone) || (p.who ? `${p.source}:${p.who}` : p.id);
  // Cash changed by hand in Client Tracker sits on top of what the processor sent. Money added by hand only fills what is still owed,
  // so if the same payment turns up from the processor later, it isn't counted twice. i is its place in the call's own payments.
  function byHand(c, sent) {
    const own = (c.payments || []).map((p, i) => ({ ...p, i })).filter((p) => p.byHand); if (!own.length) return sent;
    let room = (c.revenue || 0) - paid({ payments: sent }) - own.reduce((n, p) => n + Math.min(0, p.amount), 0), first = !sent.some((p) => p.worth != null); const out = [...sent];
    for (const p of own) {
      const amount = p.amount < 0 ? p.amount : Math.round(Math.min(p.amount, Math.max(0, room)) * 100) / 100; if (!amount) continue;
      if (amount > 0) room -= amount;
      out.push({ ...p, amount, kind: 'remainder', ...(first && amount > 0 ? { kind: c.plan === 'deposit' ? 'deposit' : 'new', worth: amount, value: Math.max(amount, c.revenue) } : {}) }); if (amount > 0) first = false;
    }
    return out;
  }
  function live(calls, payments, links = {}) {
    const byId = new Map(calls.map((c) => [c.id, c])), byKey = new Map(), people = new Map(), refunds = new Map(), extra = new Map(), other = {};
    const order = (a, b) => (a.date + (a.time || '')).localeCompare(b.date + (b.time || ''));
    for (const c of [...calls].sort(order)) for (const k of [String(c.email || '').trim().toLowerCase(), phoneKey(c.phone)]) if (k) byKey.set(k, [...(byKey.get(k) || []), c]);
    for (const p of payments) {
      if (p.currency) { if (p.amount) other[p.currency] = (other[p.currency] || 0) + 1; continue; }
      if (p.refund) { refunds.set(p.of, [...(refunds.get(p.of) || []), p]); continue; }
      const key = payer(p), picked = byId.get(links[key]), own = links[key] === 'none' ? null : picked ? [picked] : byKey.get(key) || byKey.get(phoneKey(p.phone));
      const person = own ? String(own[0].email || '').trim().toLowerCase() || phoneKey(own[0].phone) || 'call:' + own[0].id : key;
      const x = people.get(person) || { key, own, paid: [] };
      x.own ||= own; x.paid.push(p); people.set(person, x);
    }
    const unmatched = [], loose = [];
    for (const x of people.values()) {
      x.paid.sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : 1));
      const first = x.paid[0], total = x.paid.reduce((n, p) => n + p.amount, 0);
      const took = (x.own || []).filter((c) => !['Cancelled', 'Rescheduled'].includes(c.outcome)), won = took.filter((c) => c.outcome === 'Closed'), from = won.length ? won : took.length ? took : x.own || [];
      const call = from.filter((c) => c.date <= first.date).at(-1) || from[0];
      const list = x.paid.map((p, i) => ({ date: p.date, amount: p.amount, source: p.source, kind: i ? 'remainder' : call?.plan === 'deposit' ? 'deposit' : 'new', ...(i ? {} : { worth: p.amount, value: Math.max(total, won.reduce((n, c) => n + c.revenue, 0)) }) }));
      for (const p of x.paid) for (const r of refunds.get(p.id) || []) list.push({ date: r.date, amount: r.refund, source: r.source, kind: 'refund' });
      if (call) extra.set(call.id, [...(extra.get(call.id) || []), ...list]); else loose.push(...list);
      if (!call && links[x.key] !== 'none') unmatched.push({ key: x.key, name: first.name, email: first.email, total, date: x.paid.at(-1).date });
    }
    const out = calls.map((c) => ({ ...c, live: true, payments: byHand(c, extra.get(c.id) || []) }));
    // Money with no booking still counts for the client. This record has no id and never shows as a call.
    if (loose.length) out.push({ id: null, offer: calls[0]?.offer, live: true, prospect: '', email: '', phone: '', date: '', time: '', bookedOn: '', type: 'first', closer: '', setter: '', funnel: '', outcome: null, pitched: false, plan: '', revenue: 0, payments: loose });
    return { calls: out, unmatched: unmatched.sort((a, b) => b.date.localeCompare(a.date)), other };
  }

  // Calls count on the day they happen, bookings on the day they were booked, and cash on the day it was paid.
  // "Done" means the call is logged and was not cancelled or moved, so upcoming calls never drag a show rate down.
  function stats(calls, from, to) {
    const t = { cash: 0, newCash: 0, deposits: 0, remainder: 0, refunds: 0, refundCount: 0, revenue: 0, deals: 0, worth: 0, closes: 0, booked: 0, firstBooked: 0, secondBooked: 0, scheduled: 0, shown: 0, first: 0, firstDone: 0, firstShown: 0, second: 0, secondDone: 0, secondShown: 0, pitched: 0, closedFirst: 0, closedSecond: 0, depositDeals: 0, fullDeals: 0, planDeals: 0, noShow: 0, cancelled: 0, rescheduled: 0, dq: 0 };
    const closers = new Set(), inside = (d) => d >= from && d <= to;
    t.outcomes = Object.fromEntries(OUTCOMES.map((o) => [o, 0]));
    for (const c of calls) {
      for (const p of c.payments) {
        if (!inside(p.date)) continue;
        if (p.kind === 'refund') { t.refunds += p.amount; t.refundCount++; continue; }
        t.cash += p.amount;
        if (p.worth != null) { t.deals++; t.worth += p.worth; t.revenue += p.value; }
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
        t.closes++;
        if (!c.live) { t.deals++; t.worth += upfront(c); t.revenue += c.revenue; }
        t[nth === 'first' ? 'closedFirst' : 'closedSecond']++;
        t[{ deposit: 'depositDeals', plan: 'planDeals' }[c.plan] || 'fullDeals']++;
      }
    }
    t.closers = closers.size;
    t.showRate = div(t.firstShown, t.firstDone);
    t.closeRate = div(t.closes, t.pitched);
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
      if (c.outcome === 'Closed' && !c.live) add(c.date, 'revenue', c.revenue);
      for (const p of c.payments) if (p.kind !== 'refund') { add(p.date, 'cash', p.amount); if (p.worth != null) add(p.date, 'revenue', p.value); }
    }
    return out;
  }
  const monday = (s) => addDays(s, -((parse(s).getUTCDay() + 6) % 7));
  const paid = (c) => c.payments.reduce((n, p) => n + (p.kind === 'refund' ? -p.amount : p.amount), 0);

  const api = { EXAMPLES, LINKS, funnel, solve, people, addDays, addMonths, daysInMonth, span, monday, OUTCOMES, SHOWED, normalise, stats, buckets, paid, live };
  if (typeof module !== 'undefined') module.exports = api; else root.Calc = api;
})(globalThis);
