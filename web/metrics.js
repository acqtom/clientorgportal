// Funnel metric definitions, and how rep numbers are added up. Pure, so it can be tested in Node.
// fmt: n = count, $ = money, % = percent (already x100), x = multiple. dir: 1 = higher is better, -1 = lower is better.
(function (root) {
  const per = (a, b) => (a == null || !b ? null : a / b);
  const pc = (a, b) => (a == null || !b ? null : a / b * 100);

  // What a setter does each day, from the CRM or typed in.
  const ENTRIES = ['conversations', 'bookings', 'leads', 'newDials', 'outDials', 'answered', 'fast'];
  const dials = (e) => (e.newDials == null && e.outDials == null ? null : (e.newDials || 0) + (e.outDials || 0));

  // What a setter should hit in a day: their own goals, else the client's Daily KPIs, else these.
  const GOALS = { dials: 80, answered: 15, booked: 3, commission: 150 };
  function goalsFor(daily, p) {
    const all = daily?.setter; if (p.goals || !all) return p.goals || GOALS;
    const { dials: d, connect, booked, commission } = all, answered = d && connect ? Math.round(d * connect / 100) : undefined;
    return Object.fromEntries(Object.entries({ dials: d, answered, booked, commission }).filter(([, n]) => n != null));
  }
  // Confirmed calls the team wants on tomorrow's calendar. Older clients set it with their Discord channel.
  const confirmGoal = (goals, old) => goals?.confirmed || Number(old) || 10;
  // The month's race. Most cash wins. Units closed, then calls booked, settle a tie. The prize is for setters.
  const PRIZE = 500;
  const race = (names, calls, from, to, stats, role = 'setter') => names.map((p) => ({ p, s: stats(calls.filter((c) => c[role] === p), from, to) })).sort((a, b) => b.s.cash - a.s.cash || b.s.closes - a.s.closes || b.s.booked - a.s.booked);

  // How a month is going against its cash target. Today counts as a day worked, so what is needed is spread over the days after it.
  function pace(cash, goal, today, days) {
    const n = +today.slice(8), left = days - n, run = cash / n, short = goal * n / days - cash, rest = Math.max(0, goal - cash);
    return { cash, goal, days, n, left, run, projected: run * days, share: cash / goal * 100, through: n / days * 100, short, rest, need: rest / (left || 1), on: short <= 0 };
  }

  // ---------- funnel ----------
  // manual: 'sum' adds the days up, 'avg' averages them. band: [red past this, KPI]. adds: grows through the week. den: what a rate is a share of.
  const typed = (k, label, fmt, manual, o) => ({ k, label, fmt, manual, note: manual === 'sum' ? 'Week total of daily entries' : 'Average of daily entries', dir: 1, ...o });
  const calc = (k, label, fmt, note, f, o) => ({ k, label, fmt, note, f, dir: 1, ...o });
  const board = (k, label, fmt, f, o) => calc(k, label, fmt, 'From the sales board', f, o);

  const AWARE = [
    typed('meta', 'Ad Spend (Meta)', '$', 'sum'),
    typed('google', 'Ad Spend (YouTube / Google)', '$', 'sum'),
    calc('spend', 'Total Ad Spend', '$', 'Meta + YouTube / Google', (v) => (v.meta == null && v.google == null ? null : (v.meta || 0) + (v.google || 0))),
    typed('cpm', 'CPM', '$', 'avg', { band: [80, 30], dir: -1 }),
    typed('ctr', 'CTR Link', '%', 'avg', { band: [1, 2] }),
    typed('clicks', 'Link Clicks', 'n', 'sum'),
    calc('cpc', 'Cost Per Click', '$', 'Total Ad Spend ÷ Link Clicks', (v) => per(v.spend, v.clicks), { dir: -1 }),
    typed('hook', 'Hook Rate', '%', 'avg'),
    board('booked', 'Booked Calls', 'n', (v, s) => s.booked),
    calc('costQual', 'Cost per Qualified Call Shown', '$', 'Total Ad Spend ÷ Qualified calls shown', (v, s) => per(v.spend, s.shown - s.dq), { dir: -1 }),
    calc('costBooked', 'Cost Per Booked Call', '$', 'Total Ad Spend ÷ Booked Calls', (v) => per(v.spend, v.booked), { band: [300, 100], dir: -1, den: 'booked' }),
    calc('clickBook', 'Click to Booked Call', '%', 'Booked Calls ÷ Link Clicks', (v) => pc(v.booked, v.clicks), { band: [3, 5], den: 'clicks' }),
    calc('roas', 'ROAS (blended)', 'x', 'Cash collected ÷ Total Ad Spend', (v, s) => per(s.cash, v.spend), { band: [2, 3] }),
  ];
  const CAPTURE = [
    typed('visits', 'Landing Page Visits', 'n', 'sum'),
    calc('connect', 'LP Connect Rate', '%', 'Landing Page Visits ÷ Link Clicks', (v) => pc(v.visits, v.clicks)),
    typed('started', 'Applications Started', 'n', 'sum'),
    typed('submitted', 'Apps Submitted', 'n', 'sum'),
    calc('clickApp', 'LP Click to App Rate', '%', 'Applications Started ÷ Page Visits', (v) => pc(v.started, v.visits)),
    calc('complete', 'App Completion Rate', '%', 'Apps Submitted ÷ Applications Started', (v) => pc(v.submitted, v.started)),
    calc('costVisit', 'Cost per Page Visit', '$', 'Total Ad Spend ÷ Page Visits', (v) => per(v.spend, v.visits), { dir: -1 }),
    calc('costApp', 'Cost per Application', '$', 'Total Ad Spend ÷ Apps Submitted', (v) => per(v.spend, v.submitted), { band: [60, 40], dir: -1, den: 'submitted' }),
    typed('vslVisits', 'VSL Page Visits', 'n', 'sum'),
    typed('play', 'VSL Play Rate', '%', 'avg', { band: [25, 50] }),
    typed('engage', 'VSL Engagement Rate', '%', 'avg', { band: [40, 50] }),
    calc('appBook', 'App to Booking Rate', '%', 'First calls booked ÷ Apps Submitted', (v, s) => pc(s.firstBooked, v.submitted), { band: [40, 50], den: 'submitted' }),
    typed('open', 'Email Open Rate', '%', 'avg', { band: [40, 60] }),
    typed('emailCtr', 'Email CTR', '%', 'avg'),
    typed('confirm', 'Confirmation Video Watch Rate', '%', 'avg'),
  ];
  const SETTING = [
    calc('dials', 'Dials', 'n', 'Added up from the rep scorecards', (v, s, e) => dials(e)),
    calc('connections', 'Connections', 'n', 'Added up from the rep scorecards', (v, s, e) => e.answered ?? null),
    calc('connRate', 'Connection Rate', '%', 'Connections ÷ Dials', (v) => pc(v.connections, v.dials)),
    calc('connBook', 'Connect to Booking Rate', '%', 'First calls booked ÷ Connections', (v, s) => pc(s.firstBooked, v.connections)),
    board('scheduled', 'Calls Scheduled', 'n', (v, s) => s.scheduled),
    board('shown', 'Calls Show', 'n', (v, s) => s.shown),
    board('showRate', 'Show Up Rate', '%', (v, s) => pc(s.firstShown, s.firstDone), { band: [45, 60], den: 'scheduled' }),
    board('dq', 'Calls Disqualified', 'n', (v, s) => s.dq, { dir: -1 }),
    board('closers', 'Closers taking calls', 'n', (v, s) => s.closers || null),
    calc('perCloser', 'Calls per Closer (week)', 'n', 'Calls scheduled ÷ Closers taking calls', (v) => per(v.scheduled, v.closers), { band: [26, 32] }),
    board('secondBooked', '2nd Calls Booked', 'n', (v, s) => s.secondBooked),
    board('secondBook', '2nd Call Booking Rate', '%', (v, s) => pc(s.secondBooked, s.firstShown), { band: [52, 65], den: 'shown' }),
    board('secondShow', '2nd Call Show Rate', '%', (v, s) => pc(s.secondShown, s.secondDone), { band: [64, 80], den: 'shown' }),
  ];
  const CLOSING = [
    board('dqRate', 'DQ Rate', '%', (v, s) => pc(s.dq, s.shown), { dir: -1 }),
    board('oneCall', 'Close Rate (one call)', '%', (v, s) => pc(s.closedFirst, s.firstShown), { band: [20, 25], den: 'shown' }),
    board('twoCall', 'Close Rate (two call)', '%', (v, s) => pc(s.closedSecond, s.secondShown), { band: [32, 40], den: 'shown' }),
    calc('offerRate', 'Offer Rate', '%', 'Offers made ÷ Calls shown', (v, s) => pc(s.pitched, s.shown)),
    board('closeRate', 'Close Rate on Pitched', '%', (v, s) => pc(s.closes, s.pitched)),
    board('cashLive', 'Cash / Live Call', '$', (v, s) => per(s.cash, s.shown)),
    board('aov', 'AOV', '$', (v, s) => per(s.worth, s.deals)),
    board('deals', 'Sales Units', 'n', (v, s) => s.deals),
    board('depos', 'Depos', 'n', (v, s) => s.depositDeals),
    board('refundCount', 'Refunds', 'n', (v, s) => s.refundCount, { dir: -1 }),
    calc('refundRate', 'Refund Rate', '%', 'Refunds ÷ Deals closed', (v, s) => pc(s.refundCount, s.deals), { dir: -1 }),
    board('cash', 'Cash Collected', '$', (v, s) => s.cash),
    board('revenue', 'Revenue Generated', '$', (v, s) => s.revenue),
  ];
  const FUNNEL = [['Marketing', AWARE], ['Funnel', CAPTURE], ['Sales', [...SETTING, ...CLOSING]]];

  const ADDS = ['spend', 'booked', 'dials', 'connections', 'scheduled', 'shown', 'perCloser', 'secondBooked', 'deals', 'depos', 'cash', 'revenue'];
  for (const x of FUNNEL.flatMap((g) => g[1])) x.adds = x.dir > 0 && (x.manual === 'sum' || ADDS.includes(x.k));

  // days: [{key: number}] typed entries. s: sales stats. e: rep scorecard entries added up.
  function funnelValues(days, s, e) {
    const all = FUNNEL.flatMap(([, list]) => list), v = {};
    for (const x of all.filter((y) => y.manual)) {
      const got = days.map((d) => d[x.k]).filter((n) => n != null);
      const sum = got.reduce((a, b) => a + b, 0);
      v[x.k] = got.length ? (x.manual === 'sum' ? sum : sum / got.length) : null;
    }
    for (const x of all.filter((y) => !y.manual)) v[x.k] = x.f(v, s, e);
    return v;
  }
  // green = on KPI, orange = between the two numbers, red = past the red one. done: how much of the week is over,
  // so a weekly total is held to what it should be by now and not to the whole week.
  function score(x, v, band = x.band, done = 1) {
    const n = v[x.k], d = x.dir, part = x.adds ? done : 1;
    if (!band) return 'none';
    if (n == null || (x.den && (v[x.den] || 0) < 5)) return 'low';
    const [red, kpi] = band;
    if (n * d >= kpi * d) return 'green';
    if (!part) return 'low';
    return n * d >= kpi * part * d ? 'green' : n * d >= red * part * d ? 'orange' : 'red';
  }
  // Two typed boxes into a band. With no red number, red starts 20% off the KPI. Returns a message when they don't fit.
  function bandFrom(x, kpi, red) {
    if (kpi == null) return red == null ? null : 'add the KPI too, or empty both boxes.';
    if (x.fmt === '%' && Math.max(kpi, red ?? 0) > 100) return 'a rate can’t be more than 100%.';
    if (red == null) return [Math.round(kpi * (1 - 0.2 * x.dir) * 100) / 100, kpi];
    return (kpi - red) * x.dir < 0 ? `red should start ${x.dir > 0 ? 'at or below' : 'at or above'} the KPI.` : [red, kpi];
  }

  // What you keep after fees, turned into the price to charge, rounded up to the next $50.
  const charge = (keep, feePct, flat = 0.3) => Math.ceil((keep + (feePct ? flat : 0)) / (1 - feePct / 100) / 50 - 1e-9) * 50;

  const api = { ENTRIES, dials, goalsFor, confirmGoal, PRIZE, race, pace, FUNNEL, funnelValues, score, bandFrom, charge, per, pc, WEEKS: 52 / 12 };
  if (typeof module !== 'undefined') module.exports = api; else root.Metrics = api;
})(globalThis);
