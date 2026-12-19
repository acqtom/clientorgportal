// What a rep's day says: the numbers against their KPIs, and plain feedback on them. Pure, so it can be tested in Node.
(function (root) {
  const pc = (a, b) => (a == null || !b ? null : a / b * 100), per = (a, b) => (b ? a / b : null);
  const dials = (e) => (e.newDials == null && e.outDials == null ? null : (e.newDials || 0) + (e.outDials || 0)), done = (s) => s.firstDone + s.secondDone;
  const m = (k, label, fmt, f) => ({ k, label, fmt, f }); // f(stats, daily numbers, commission rate)
  const METRICS = {
    setter: [
      m('dials', 'Dials', 'n', (s, e) => dials(e)),
      m('connect', 'Connection rate', '%', (s, e) => pc(e.answered, dials(e))),
      m('booked', 'Calls booked', 'n', (s, e) => e.bookings ?? s.booked),
      m('shown', 'Calls shown', 'n', (s) => s.shown),
      m('showRate', 'Show rate', '%', (s) => pc(s.shown, done(s))),
      m('closes', 'Calls closed', 'n', (s) => s.closes),
      m('commission', 'Commission', '$', (s, e, rate) => s.cash * rate / 100),
    ],
    closer: [
      m('scheduled', 'Calls on calendar', 'n', (s) => s.scheduled),
      m('shown', 'Calls shown', 'n', (s) => s.shown),
      m('showRate', 'Show rate', '%', (s) => pc(s.shown, done(s))),
      m('closes', 'Calls closed', 'n', (s) => s.closes),
      m('closeRate', 'Close rate', '%', (s) => pc(s.closes, s.shown)),
      m('cash', 'Cash collected', '$', (s) => s.cash),
      m('commission', 'Commission', '$', (s, e, rate) => s.cash * rate / 100),
    ],
    team: [
      m('scheduled', 'Calls on calendar', 'n', (s) => s.scheduled),
      m('shown', 'Calls shown', 'n', (s) => s.shown),
      m('showRate', 'Show rate', '%', (s) => pc(s.shown, done(s))),
      m('closes', 'Calls closed', 'n', (s) => s.closes),
      m('closeRate', 'Close rate', '%', (s) => pc(s.closes, s.shown)),
      m('cash', 'Cash collected', '$', (s) => s.cash),
      m('perClose', 'Cash per close', '$', (s) => per(s.cash, s.closes)),
    ],
  };
  // Where a day broke down, and the next step for each.
  const STAGES = {
    unlogged: ['Dials aren’t recorded for this day, so the rest can’t be judged.', 'Log today’s dials, or connect the CRM so they come in by themselves.'],
    dials: ['Not enough dials. Everything after it depends on this number.', 'Block out dial time first thing, and work the old CRM pipeline as well as new leads.'],
    connect: ['The dials went out but people didn’t pick up.', 'Call new leads within 5 minutes, try no-answers again at a different time of day, and text before the second call.'],
    booked: ['People picked up, but the conversations didn’t turn into bookings.', 'Listen back to two calls that didn’t book and role-play the moment you ask for the call.'],
    shown: ['Not enough calls took place.', 'Pull calls that are far out forward, and confirm every call the day before.'],
    showRate: ['The calls were booked, but people didn’t turn up.', 'Follow the pre-call process on every call: group chat, resources, then the prep texts. Nobody stays unconfirmed.'],
    scheduled: ['There weren’t enough calls on the calendar.', 'Ask the setters to pull calls forward, and go back to old no-closes for second calls.'],
    offers: ['People showed, but the offer wasn’t made on every call.', 'Make the offer to everyone who is qualified, and review where those calls stopped.'],
    closeRate: ['People showed, but the calls didn’t close.', 'Review one lost call together, and drill the objection that came up most.'],
    closes: ['There weren’t enough closes from the calls that took place.', 'Follow up with everyone who didn’t close today, and book second calls before the first one ends.'],
    cash: ['Deals closed, but little was collected up front.', 'Ask for the full payment first, then the largest deposit they can make.'],
    commission: ['Less was collected from this person’s calls.', 'Work back from the commission they want to the dials or calls it takes.'],
  };
  const ORDER = { setter: ['dials', 'connect', 'booked', 'showRate', 'shown', 'closes', 'commission'], closer: ['scheduled', 'showRate', 'shown', 'closeRate', 'closes', 'cash', 'commission'], team: ['scheduled', 'showRate', 'shown', 'closeRate', 'closes', 'cash'] };
  const show = (n, fmt) => { if (n == null) return '—'; const t = n.toLocaleString('en-US', { maximumFractionDigits: fmt === '$' ? 0 : Math.abs(n % 1) < 0.05 ? 0 : 1 }); return fmt === '$' ? '$' + t : fmt === '%' ? t + '%' : t; };

  // past: the same numbers on earlier days, newest first, with days off left out.
  function rows(role, value, goals = {}, past = []) {
    return METRICS[role].map((x) => {
      const before = past.map((p) => p[x.k]).filter((n) => n != null), goal = goals[x.k] ?? null, v = value[x.k] ?? null;
      const avg = before.length >= 3 ? before.slice(0, 14).reduce((a, n) => a + n, 0) / Math.min(before.length, 14) : null;
      return { k: x.k, label: x.label, fmt: x.fmt, value: v, goal, avg, best: before.length >= 5 && v > 0 && x.fmt !== '%' && v > Math.max(...before), hit: goal == null || v == null ? null : v >= goal };
    });
  }
  const values = (role, s, e, rate) => Object.fromEntries(METRICS[role].map((x) => [x.k, x.f(s, e, rate)]));
  // yes, no, wait (a KPI has no number yet) or none (no KPI could be judged).
  function verdict(list) {
    if (list.some((x) => x.hit === false)) return 'no';
    if (list.some((x) => x.goal != null && x.value == null && ['dials', 'connect'].includes(x.k))) return 'wait';
    return list.some((x) => x.hit) ? 'yes' : 'none';
  }
  // How close to KPI the day was, from 0 to 1. Without KPIs it's judged against the usual day.
  function score(list) {
    const of = (f) => { const got = list.filter((x) => x.value != null && f(x) > 0).map((x) => Math.min(1, x.value / f(x))); return got.length ? got.reduce((a, n) => a + n, 0) / got.length : null; };
    return of((x) => x.goal) ?? of((x) => x.avg);
  }
  const against = (x) => `${x.label}: ${show(x.value, x.fmt)}${x.goal != null ? ` against a KPI of ${show(x.goal, x.fmt)}` : `, when the usual is ${show(x.avg, x.fmt)}`}`;
  function feedback(role, list, stats = {}) {
    const by = Object.fromEntries(list.map((x) => [x.k, x])), low = (x) => x.hit === false || (x.goal == null && x.value != null && x.avg > 0 && x.value < x.avg * 0.8), high = (x) => x.hit || (x.goal == null && x.value != null && x.avg > 0 && x.value > x.avg * 1.1);
    const bad = list.filter(low), well = list.filter((x) => high(x) || x.best);
    let stage = '';
    if (role === 'setter' && by.dials.value == null) stage = bad.length || by.dials.goal != null ? 'unlogged' : '';
    else stage = ORDER[role].find((k) => low(by[k])) || '';
    if (role === 'closer' && ['closeRate', 'closes'].includes(stage) && stats.shown && stats.pitched < stats.shown) stage = 'offers';
    const [why, fix] = STAGES[stage] || ['', ''];
    return { well: well.map((x) => `${x.label}: ${show(x.value, x.fmt)}${x.best ? ', their best day in the last 30' : x.hit ? ', KPI hit' : `, above the usual ${show(x.avg, x.fmt)}`}`), bad: bad.map(against), stage, why, fix };
  }
  const api = { METRICS, STAGES, rows, values, verdict, score, feedback, against, show };
  if (typeof module !== 'undefined') module.exports = api; else root.Huddle = api;
})(globalThis);
