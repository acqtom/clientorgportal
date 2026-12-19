// Scorecard and funnel metric definitions. Pure, so it can be tested in Node.
// fmt: n = count, $ = money, % = percent (already x100), x = multiple. dir: 1 = higher is better, -1 = lower is better.
(function (root) {
  const per = (a, b) => (a == null || !b ? null : a / b);
  const pc = (a, b) => (a == null || !b ? null : a / b * 100);

  // ---------- rep scorecards ----------
  // manual metrics are typed in daily. The rest is f(stats, manual, commission rate).
  const m = (k, label, fmt, dir, f, top) => ({ k, label, fmt, dir, f, top: !!top, manual: !f });
  const dials = (e) => (e.newDials == null && e.outDials == null ? null : (e.newDials || 0) + (e.outDials || 0));
  const SETTER = [
    m('conversations', 'Conversations had', 'n', 1, null, true),
    m('bookings', 'Bookings / triages', 'n', 1, null, true),
    m('fastPct', 'Leads called within 5 min (%)', '%', 1, (s, e) => pc(e.fast, e.leads), true),
    m('showRate', 'Show rate', '%', 1, (s) => pc(s.firstShown, s.firstDone), true),
    m('qualRate', 'Qualified rate', '%', 1, (s) => pc(s.shown - s.dq, s.shown), true),
    m('leads', 'Leads received', 'n', 1),
    m('newDials', 'New lead dials', 'n', 1),
    m('outDials', 'Outbound dials', 'n', 1),
    m('answered', 'Prospects who answered', 'n', 1),
    m('fast', 'Leads called within 5 min', 'n', 1),
    m('firstBooked', 'First calls booked', 'n', 1, (s) => s.firstBooked),
    m('scheduled', 'Calls scheduled', 'n', 1, (s) => s.scheduled),
    m('first', 'First calls scheduled', 'n', 1, (s) => s.first),
    m('firstShown', 'First calls shown', 'n', 1, (s) => s.firstShown),
    m('noShow', 'No-shows', 'n', -1, (s) => s.noShow),
    m('rescheduled', 'Reschedules', 'n', -1, (s) => s.rescheduled),
    m('shown', 'Showed up to the closing call', 'n', 1, (s) => s.shown),
    m('qualified', 'Qualified', 'n', 1, (s) => s.shown - s.dq),
    m('deals', 'Bookings closed by the closer', 'n', 1, (s) => s.deals),
    m('cash', 'Cash collected from bookings', '$', 1, (s) => s.cash),
    m('refunds', 'Refunds', '$', -1, (s) => s.refunds),
    m('dq', 'Disqualified', 'n', -1, (s) => s.dq),
    m('pickup', 'Pickup rate', '%', 1, (s, e) => pc(e.answered, dials(e))),
    m('bookRate', 'Booking rate', '%', 1, (s, e) => pc(s.firstBooked, e.answered)),
    m('cashDial', 'Cash per dial', '$', 1, (s, e) => per(s.cash, dials(e))),
    m('commission', 'Estimated commission', '$', 1, (s, e, rate) => s.cash * rate / 100),
  ];
  const CLOSER = [
    m('cash', 'Cash collected', '$', 1, (s) => s.cash, true),
    m('refunds', 'Refunds / cancellations', '$', -1, (s) => s.refunds, true),
    m('showRate', 'Show rate', '%', 1, (s) => pc(s.firstShown, s.firstDone), true),
    m('closeRate', 'Close rate on pitched', '%', 1, (s) => pc(s.closes, s.pitched), true),
    m('cashShown', 'Cash per call shown', '$', 1, (s) => per(s.cash, s.shown), true),
    m('pitched', 'Offers made', 'n', 1, (s) => s.pitched),
    m('booked', 'Calls booked', 'n', 1, (s) => s.booked),
    m('scheduled', 'Calls scheduled', 'n', 1, (s) => s.scheduled),
    m('first', 'First calls scheduled', 'n', 1, (s) => s.first),
    m('firstShown', 'First calls shown', 'n', 1, (s) => s.firstShown),
    m('second', '2nd calls scheduled', 'n', 1, (s) => s.second),
    m('secondShown', '2nd calls shown', 'n', 1, (s) => s.secondShown),
    m('shown', 'Calls shown', 'n', 1, (s) => s.shown),
    m('noShow', 'No-shows', 'n', -1, (s) => s.noShow),
    m('cancelled', 'Cancels', 'n', -1, (s) => s.cancelled),
    m('rescheduled', 'Reschedules', 'n', -1, (s) => s.rescheduled),
    m('secondBooked', 'Second calls booked', 'n', 1, (s) => s.secondBooked),
    m('deals', 'Closed', 'n', 1, (s) => s.deals),
    m('closedFirst', 'Closed on first call', 'n', 1, (s) => s.closedFirst),
    m('depositDeals', 'Deposits taken', 'n', 1, (s) => s.depositDeals),
    m('fullDeals', 'Paid in full deals', 'n', 1, (s) => s.fullDeals),
    m('planDeals', 'Payment plan deals', 'n', 1, (s) => s.planDeals),
    m('dq', 'Disqualified', 'n', -1, (s) => s.dq),
    m('revenue', 'Revenue contracted', '$', 1, (s) => s.revenue),
    m('offerRate', 'Offer rate', '%', 1, (s) => pc(s.pitched, s.shown)),
    m('oneCall', 'One-call close rate', '%', 1, (s) => pc(s.closedFirst, s.firstShown)),
    m('twoCall', 'Two-call close rate', '%', 1, (s) => pc(s.closedSecond, s.secondShown)),
    m('secondBook', '2nd call booking rate', '%', 1, (s) => pc(s.secondBooked, s.firstShown)),
    m('secondShow', '2nd call show rate', '%', 1, (s) => pc(s.secondShown, s.secondDone)),
    m('firstShare', 'First-call close %', '%', 1, (s) => pc(s.closedFirst, s.closes)),
    m('aov', 'Average deal size', '$', 1, (s) => per(s.revenue, s.deals)),
    m('commission', 'Estimated commission', '$', 1, (s, e, rate) => s.cash * rate / 100),
  ];
  const TARGETS = { setter: { showRate: 60 }, closer: { showRate: 60, oneCall: 25, twoCall: 40, secondBook: 65, secondShow: 80 } };
  const repValue = (x, s, e, rate) => (x.manual ? e[x.k] ?? null : x.f(s, e, rate));
  // Rates and per-unit averages hold at any length of time; only totals scale up to a month.
  const isTotal = (x) => x.fmt !== '%' && !['cashDial', 'cashShown', 'aov'].includes(x.k);

  // ---------- funnel ----------
  // manual: 'sum' adds the days up, 'avg' averages them. band: [good from, on target at]. den: what a rate is a share of.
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
  const VSL_CAPTURE = [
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
  const WEBINAR_CAPTURE = [
    typed('visits', 'Registration Page Visits', 'n', 'sum'),
    typed('submitted', 'Registrants', 'n', 'sum'),
    calc('regRate', 'Registration Rate', '%', 'Registrants ÷ Page Visits', (v) => pc(v.submitted, v.visits)),
    calc('costReg', 'Cost per Registrant', '$', 'Total Ad Spend ÷ Registrants', (v) => per(v.spend, v.submitted), { dir: -1 }),
    typed('attendees', 'Attendees', 'n', 'sum'),
    calc('attendRate', 'Webinar Show Rate', '%', 'Attendees ÷ Registrants', (v) => pc(v.attendees, v.submitted)),
    calc('costAttend', 'Cost per Attendee', '$', 'Total Ad Spend ÷ Attendees', (v) => per(v.spend, v.attendees), { dir: -1 }),
    typed('retained', 'Stayed to the Pitch', 'n', 'sum'),
    calc('retain', 'Retention Rate', '%', 'Stayed to the Pitch ÷ Attendees', (v) => pc(v.retained, v.attendees)),
    calc('attendBook', 'Attendee to Booking Rate', '%', 'First calls booked ÷ Attendees', (v, s) => pc(s.firstBooked, v.attendees)),
    typed('open', 'Email Open Rate', '%', 'avg', { band: [40, 60] }),
    typed('emailCtr', 'Email CTR', '%', 'avg'),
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
  const stages = (capture) => [['TOFU Awareness', AWARE], ['TOFU Capture', capture], ['Sales Setting', SETTING], ['BOFU Closing', CLOSING]];
  const FUNNEL = { VSL: stages(VSL_CAPTURE), Webinar: stages(WEBINAR_CAPTURE) };

  // days: [{key: number}] typed entries. s: sales stats. e: rep scorecard entries added up.
  function funnelValues(kind, days, s, e) {
    const all = FUNNEL[kind].flatMap(([, list]) => list), v = {};
    for (const x of all.filter((y) => y.manual)) {
      const got = days.map((d) => d[x.k]).filter((n) => n != null);
      const sum = got.reduce((a, b) => a + b, 0);
      v[x.k] = got.length ? (x.manual === 'sum' ? sum : sum / got.length) : null;
    }
    for (const x of all.filter((y) => !y.manual)) v[x.k] = x.f(v, s, e);
    return v;
  }
  // band[0] is where "good" starts and band[1] is the target, for either direction.
  function score(x, v, band = x.band) {
    const n = v[x.k];
    if (n == null || !band) return 'none';
    if (x.den && (v[x.den] || 0) < 5) return 'low';
    const [good, target] = band, d = x.dir;
    if (n * d >= target * d) return 'at';
    if (n * d >= good * d) return 'good';
    return n * d >= good * (1 - 0.2 * d) * d ? 'watch' : 'work';
  }

  // What you keep after fees, turned into the price to charge, rounded up to the next $50.
  const charge = (keep, feePct, flat = 0.3) => Math.ceil((keep + (feePct ? flat : 0)) / (1 - feePct / 100) / 50 - 1e-9) * 50;

  const api = { SETTER, CLOSER, TARGETS, FUNNEL, repValue, isTotal, funnelValues, score, charge, per, pc, WEEKS: 52 / 12 };
  if (typeof module !== 'undefined') module.exports = api; else root.Metrics = api;
})(globalThis);
