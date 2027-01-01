// Scorecards and Funnel metrics.
(function () {
  const A = window.App, C = window.Calc, M = window.Metrics;
  const { $, esc, num, usdShort, pct, money, today, day, icon, db, put, callsFor, options, openDialog, lineChart, render, clientPages, ACT, CHANGE, FORMS } = A;
  const { page, cfg, setCfg, names, amount, box, outcomes, download, goalsFor, handed } = window.Client;

  let week = null; // a Monday, or null for this week
  const start = () => week || C.monday(today());
  const weekDays = (from = start()) => Array.from({ length: 7 }, (_, i) => C.addDays(from, i));
  const weekTools = () => {
    const from = start(), to = C.addDays(from, 6), now = C.monday(today());
    return `<div class="tools"><button class="arrow" data-act="week" data-n="-7" aria-label="Previous week">${icon('left')}</button><button class="pill chip" data-act="week" data-n="0">${from === now ? 'This week' : 'Go to this week'}</button><span class="pill chip num">${icon('cal')}<em>${day(from)} – ${from.slice(5, 7) === to.slice(5, 7) ? +to.slice(8) : day(to)}, ${to.slice(0, 4)}</em></span><button class="arrow" data-act="week" data-n="7" aria-label="Next week" ${from >= now ? 'disabled' : ''}>${icon('right')}</button></div>`;
  };
  ACT.week = (d) => { week = +d.n ? C.addDays(start(), +d.n) : null; render(); };
  const dayName = (d) => `${day(d, { weekday: 'short' })} ${+d.slice(8)}`;
  const trim = (n) => num(n, Math.abs(n % 1) < 0.05 || Math.abs(n % 1) > 0.95 ? 0 : 1);
  const show = (n, fmt) => (n == null ? '—' : fmt === '$' ? (n < 100 && n % 1 ? '$' + num(n, 2) : usdShort(Math.round(n))) : fmt === '%' ? trim(n) + '%' : fmt === 'x' ? trim(n) + 'x' : trim(n));
  // Saves one typed number, or clears it when the box is emptied.
  function saveEntry(store, key, v) {
    const n = amount(v), next = { ...db[store] };
    if (v.trim() && n == null) { alert('Enter a number of 0 or more.'); return render(); }
    if (v.trim()) next[key] = n; else delete next[key];
    put(store, next); render();
  }
  CHANGE.entry = (v, d) => saveEntry(d.store, d.key, v);
  const cell = (store, key, label, d) => { const v = db[store][key]; return `<input class="cell num" inputmode="decimal" data-change="entry" data-store="${store}" data-key="${esc(key)}" value="${v ?? ''}" aria-label="${esc(label)}, ${dayName(d)}" ${d > today() ? 'disabled' : ''}>`; };

  // Daily rep numbers, from the CRM or typed in, added up over some people and days.
  function typed(id, who, days) {
    const out = {};
    for (const k of M.ENTRIES) for (const p of who) for (const d of days) { const v = db.entries[`${id}|${p}|${d}|${k}`]; if (v != null) out[k] = (out[k] || 0) + v; }
    return out;
  }

  // ---------- scorecards ----------
  const PERIODS = [['Today', 1], ['Past 3 days', 3], ['Past 7 days', 7], ['Past 30 days', 30], ['Past 90 days', 90]];
  // The setters' race for the month. It always covers the calendar month, whatever dates are picked for the rest of the page.
  // Touch-ups: a number typed over what the calls add up to is kept as the difference, for that month only,
  // so new cash keeps adding on top. Only the owner and admins can make them.
  const monthOf = (d) => d.slice(0, 7), fixes = (o, d) => cfg(o.id).adjust?.[monthOf(d)] || {}, owner = () => !document.body.classList.contains('member');
  const fixOf = (o, d, role) => Object.fromEntries(Object.entries(fixes(o, d)).filter(([k]) => k.startsWith(role + '|')).map(([k, v]) => [k.slice(role.length + 1), v]));
  function saveFix(o, month, key, change) {
    const all = { ...(cfg(o.id).adjust || {}) }, now = { ...(all[month] || {}) }, x = { ...(now[key] || {}), ...change };
    for (const k of Object.keys(x)) if (!x[k]) delete x[k];
    if (Object.keys(x).length) now[key] = x; else delete now[key];
    if (Object.keys(now).length) all[month] = now; else delete all[month];
    for (const m of Object.keys(all)) if (m < monthOf(C.addMonths(today(), -3))) delete all[m]; // old months aren't shown any more
    setCfg(o.id, { adjust: all });
  }
  const cents = (n) => Math.round(n * 100) / 100, typedDelta = (v, real) => { const t = String(v ?? '').trim(); if (!t) return 0; const n = amount(t); return n == null ? null : cents(n - real); };
  const editBtn = (act, o, k = '') => (owner() ? `<button class="quiet" data-act="${act}" data-offer="${o.id}" data-k="${esc(k)}">Edit numbers</button>` : '');
  const fixNote = '<p class="mute wide">Type the right number for this month. New cash and closes keep adding on top of it. Empty a box to go back to what the calls add up to.</p>';
  // The setters' race for the month. It always covers the calendar month, whatever dates are picked for the rest of the page.
  function podium(o) {
    const t = today(), first = t.slice(0, 8) + '01', next = C.addMonths(first, 1), left = C.span(t, next) - 2, name = (d) => day(d, { month: 'long' });
    // Ranked by cash. Under it, what they made from it: their commission % of that cash.
    const rateOf = (p) => o.team.find((x) => x.name === p && x.role === 'setter')?.rate || 0, earned = (x) => (rateOf(x.p) ? `${usdShort(Math.round((x.s.cash * rateOf(x.p)) / 100))} commission` : '');
    const race = (from, to) => M.race(names(o, 'setter'), callsFor(o.id), from, to, C.stats, 'setter', fixOf(o, from, 'setter'));
    const list = race(first, t), top = list.filter((x) => x.s.cash > 0).slice(0, 3), units = (s) => `${s.closes} ${s.closes === 1 ? 'unit' : 'units'}${s.edited ? ' · edited' : ''}`;
    const spot = (n) => { const x = top[n]; return `<div class="spot p${n + 1}">${x ? `<span class="face">${esc(x.p.slice(0, 1).toUpperCase())}</span><b>${esc(x.p)}</b><span class="num"${x.s.edited ? ' title="Touched up by hand"' : ''}>${usdShort(x.s.cash)}</span>${earned(x) ? `<span class="earned">${earned(x)}</span>` : ''}` : '<span class="face open"></span><b class="mute">Open</b><small class="mute">No cash yet</small>'}<div class="step">${n ? `<b>${n + 1}</b>` : `${icon('cup')}<b>${usdShort(M.PRIZE)}</b>`}</div></div>`; };
    return `<section class="card pad"><div class="row"><h2 class="blue">Setter leaderboard</h2><span class="ends">${list.length ? editBtn('fixsetters', o) : ''}<span class="mute">${name(t)} · ${left ? `${left} ${left === 1 ? 'day' : 'days'} left` : 'last day'}</span></span></div><p class="mute">Most cash collected this month wins ${usdShort(M.PRIZE)} cash.${owner() && list.some((x) => !rateOf(x.p)) ? ` <a class="blue nowrap" href="#/offers/${o.id}/team">Set commission %</a>` : ''}</p>
      ${list.length ? `<div class="podium">${[1, 0, 2].map(spot).join('')}</div>${list.slice(top.length).map((x, i) => `<div class="leader"><span class="place mute">${x.s.cash > 0 ? i + 4 : '–'}</span><div>${esc(x.p)}</div><span class="lead-cash">${earned(x) ? `<span class="earned">${earned(x)}</span>` : ''}<b class="num"${x.s.edited ? ' title="Touched up by hand"' : ''}>${usdShort(x.s.cash)}</b></span></div>`).join('')}` : '<p class="mute gapt">Nobody in this seat yet.</p>'}</section>`;
  }
  ACT.fixsetters = (d) => {
    const o = A.db.clients.find((x) => x.id === d.offer); if (!o) return;
    const t = today(), first = t.slice(0, 8) + '01', month = monthOf(t), real = M.race(names(o, 'setter'), callsFor(o.id), first, t, C.stats), fix = fixOf(o, t, 'setter');
    const row = (x, i) => { const f = fix[x.p] || {}; return `<fieldset class="wide fixrow cash"><legend>${esc(x.p)}</legend><label>Cash collected<input name="c${i}" inputmode="decimal" value="${cents(x.s.cash + (f.cash || 0))}"></label>${f.cash ? `<small class="mute">From the calls: ${usdShort(x.s.cash)}</small>` : ''}</fieldset>`; };
    openDialog('Edit the leaderboard', '<p class="mute wide">Type the right cash for this month. New cash keeps adding on top of it. Empty a box to go back to what the calls add up to.</p>' + real.map(row).join(''), (form) => {
      const out = [];
      for (const [i, x] of real.entries()) { const c = typedDelta(form.get('c' + i), x.s.cash); if (c == null) return `${x.p}: numbers only, 0 or more.`; out.push([x.p, { cash: c, closes: 0 }]); }
      for (const [p, ch] of out) saveFix(o, month, 'setter|' + p, ch); render();
    }, '', 'Save');
  };
  // One closer has nobody to race, so they see their commission for the calendar month, whatever dates are picked.
  // Calls a setter booked earn their commission % (10%). Calls they set themselves (no setter on the call, or themselves) earn 15%.
  // All the cash is theirs, and payments that match no booked call count at the setter rate.
  const SELF_RATE = 15;
  // The closer's own goal for the month's commission. It stays until they change it, and anyone on the client can set it.
  const goalKey = (o, p) => `${o.id}|${p.name}|goal|commission`;
  function goalBar(o, p, pay) {
    const goal = db.entries[goalKey(o, p)], at = `data-act="closergoal" data-offer="${o.id}" data-k="${esc(p.name)}"`;
    if (!goal) return `<button class="pill main" ${at}>Set a goal</button>`;
    const share = Math.min(100, (pay / goal) * 100);
    return `<div class="track aim wide" role="progressbar" aria-label="Commission goal" aria-valuenow="${Math.round(share)}" aria-valuemin="0" aria-valuemax="100"><i style="width:${share}%"></i></div>
      <div class="goal"><span>${pay >= goal ? `Goal hit: ${usdShort(goal)}` : `${Math.floor(share)}% to the ${usdShort(goal)} goal`}</span><button class="quiet" ${at}>Change goal</button></div>`;
  }
  ACT.closergoal = (d) => {
    const o = A.db.clients.find((x) => x.id === d.offer), p = o && o.team.find((x) => x.name === d.k); if (!p) return;
    const key = goalKey(o, p), now = db.entries[key];
    openDialog('Commission goal', `<label class="wide">${esc(p.name)}’s commission goal for the month<input name="goal" inputmode="decimal" placeholder="$20,000" value="${now ?? ''}" autofocus></label><p class="mute wide">The bar shows how close this month’s commission is. Leave it empty for no goal.</p>`, (f) => {
      const v = String(f.get('goal') || '').trim(), n = amount(v); if (v && !(n > 0)) return 'Enter an amount above 0.';
      const next = { ...db.entries }; if (v) next[key] = n; else delete next[key]; put('entries', next); render();
    }, '', 'Save');
  };
  // What the calls add up to for one closer this month, before any touch-up.
  function closerReal(o, p, from, to) {
    const all = callsFor(o.id), mine = all.filter((c) => c.closer === p.name), self = mine.filter((c) => !c.setter || c.setter === c.closer), cash = C.stats(all, from, to).cash, own = C.stats(self, from, to).cash;
    // A unit is a new person: their first ever payment landed this month. Plan instalments and money from earlier buyers don't count.
    return { cash, own, set: cash - own, closes: C.stats(all, from, to).deals };
  }
  function closerMonth(o, p) {
    const t = today(), first = t.slice(0, 8) + '01', left = C.span(t, C.addMonths(first, 1)) - 2, name = (d) => day(d, { month: 'long' }), money = (n) => usdShort(Math.round(n)), rate = p.rate || 0;
    const r = closerReal(o, p, first, t), f = fixes(o, t)['closer|' + p.name] || {}, set = r.set + (f.set || 0), own = r.own + (f.own || 0), closes = r.closes + (f.closes || 0), cash = set + own;
    const pay = set * rate / 100 + own * SELF_RATE / 100, show = (n) => (rate ? money(n) : '—'), mark = (k) => (f[k] ? ' · edited' : '');
    const tile = (label, v, hint) => `<div title="${hint}"><p>${label}</p><b class="num">${v}</b></div>`;
    return `<section class="card pad"><div class="row"><h2 class="blue">Closer commission</h2><span class="ends">${editBtn('fixcloser', o, p.name)}<span class="mute">${name(t)} · ${left ? `${left} ${left === 1 ? 'day' : 'days'} left` : 'last day'}</span></span></div><p class="mute">${esc(p.name)}’s commission for the full month so far.</p>
      <div class="earn"><p>Commission this month</p><b class="num">${show(pay)}</b>${rate ? goalBar(o, p, pay) : `<span class="mute">${document.body.classList.contains('member') ? 'No commission % set yet' : `<a class="blue" href="#/offers/${o.id}/team">Set their commission %</a> to see this`}</span>`}</div>
      <div class="tally duo">${tile('Cash collected' + (f.set || f.own ? ' · edited' : ''), usdShort(cash), 'Every payment this month')}${tile('Units closed' + mark('closes'), num(closes), 'New people whose first payment came in this month')}${tile(`${rate}% of ${usdShort(set)}${mark('set')}`, show(set * rate / 100), 'Cash from calls a setter booked')}${tile(`${SELF_RATE}% of ${usdShort(own)}${mark('own')}`, show(own * SELF_RATE / 100), 'Cash from calls they set themselves: no setter on the call')}</div>
      <div class="earn pace" title="Commission by the end of the month at this rate"><p>On pace for</p><b class="num">${show(pay / +t.slice(8) * C.daysInMonth(t))}</b></div></section>`;
  }
  ACT.fixcloser = (d) => {
    const o = A.db.clients.find((x) => x.id === d.offer), p = o && o.team.find((x) => x.name === d.k && x.role === 'closer'); if (!p) return;
    const t = today(), r = closerReal(o, p, t.slice(0, 8) + '01', t), f = fixes(o, t)['closer|' + p.name] || {}, rate = p.rate || 0;
    const box = (k, label, real) => `<label class="wide">${label}<input name="${k}" inputmode="decimal" value="${cents(real + (f[k] || 0))}">${f[k] ? `<small class="mute">From the calls: ${k === 'closes' ? real : usdShort(real)}</small>` : ''}</label>`;
    openDialog(`Edit ${esc(p.name)}’s numbers`, fixNote + box('closes', 'Units closed', r.closes) + box('set', `Cash from calls a setter booked (${rate}%)`, r.set) + box('own', `Cash from calls they set themselves (${SELF_RATE}%)`, r.own), (form) => {
      const ch = { closes: typedDelta(form.get('closes'), r.closes), set: typedDelta(form.get('set'), r.set), own: typedDelta(form.get('own'), r.own) };
      if (Object.values(ch).some((v) => v == null)) return 'Numbers only, 0 or more.';
      ch.closes = Math.round(ch.closes); saveFix(o, monthOf(t), 'closer|' + p.name, ch); render();
    }, '', 'Save');
  };
  let period = 'Past 7 days', custom = null; // custom: [from, to]
  clientPages.scorecards = (o) => {
    const t = today(), [from, to] = custom || [C.addDays(t, 1 - PERIODS.find(([l]) => l === period)[1]), t], days = Array.from({ length: C.span(from, to) }, (_, i) => C.addDays(from, i));
    const all = callsFor(o.id), setters = o.team.filter((p) => p.role === 'setter'), closers = o.team.filter((p) => p.role === 'closer'), crm = A.links().some((l) => l.offer === o.id && ['ghl', 'close'].includes(l.service));
    const board = (r) => {
      const list = names(o, r).map((p) => [p, C.stats(all.filter((c) => c[r] === p), from, to).cash]).sort((a, b) => b[1] - a[1]), top = Math.max(1, ...list.map((x) => x[1]));
      return `<section class="card pad"><div class="row"><h2 class="blue">${r === 'setter' ? 'Setter' : 'Closer'} leaderboard</h2><span class="mute">Cash collected</span></div>${list.map(([p, n], i) => `<div class="leader">${i || !n ? `<span class="place mute">${i + 1}</span>` : `<span class="place cup" title="First place">${icon('cup')}</span>`}<div>${esc(p)}<div class="track thin ${r}"><i style="width:${n / top * 100}%"></i></div></div><b class="num">${usdShort(n)}</b></div>`).join('') || '<p class="mute">Nobody in this seat yet.</p>'}</section>`;
    };
    const count = (n) => (n == null ? (crm ? '0' : '—') : num(n));
    const admin = !document.body.classList.contains('member');
    const numbers = (s, e, commission) => [
      ['Dials', count(M.dials(e)), 'Calls made from the CRM'],
      ['Connections', count(e.answered), 'People who answered'],
      ['Booked calls', num(s.booked), 'Calls booked in this period'],
      ['Shown calls', num(s.shown), 'Calls in this period where the prospect showed'],
      ['Show rate', show(M.pc(s.shown, s.shown + s.noShow), '%'), 'Shown calls ÷ calls with an outcome. Cancelled and moved calls don’t count'],
      ['Units closed', num(s.closes), 'Calls in this period that closed'],
      ['Commission', commission == null ? '—' : usdShort(Math.round(commission)), commission == null ? 'Set their commission % on the Team page' : 'Their % of the cash collected from their calls'],
    ];
    // Numbers typed in by hand replace what the calls say, for that day only.
    const hand = (p, d, k) => db.entries[`${o.id}|${p.name}|${d}|${k}Hand`];
    const byHand = (p, mine, s) => { const out = { ...s }; for (const d of days) for (const k of ['booked', 'shown', 'closes']) { const n = hand(p, d, k); if (n != null) out[k] += n - C.stats(mine, d, d)[k]; } return out; };
    const earnedBy = (p, mine, s) => { let n = p.rate ? s.cash * p.rate / 100 : null; for (const d of days) { const h = hand(p, d, 'commission'); if (h != null) n = (n || 0) + h - (p.rate ? C.stats(mine, d, d).cash * p.rate / 100 : 0); } return n; };
    const cards = setters.map((p) => { const mine = all.filter((c) => c.setter === p.name), raw = C.stats(mine, from, to); return { p, s: byHand(p, mine, raw), e: typed(o.id, [p.name], days), commission: earnedBy(p, mine, raw) }; });
    const team = C.stats(all, from, to), paid = cards.filter((x) => x.commission != null), open = C.stats(all.filter((c) => !c.setter), from, to).booked;
    const [dialled, reached, booked, shown, showRate, units, earned] = numbers(team, typed(o.id, setters.map((p) => p.name), days), paid.length ? paid.reduce((n, x) => n + x.commission, 0) : null); earned[2] = 'All setters added up';
    // The team's KPIs. Counts are per day and multiply by the days picked; rates and AOV stay as they are.
    const aims = cfg(o.id).teamGoals || {}, e = typed(o.id, setters.map((p) => p.name), days), PER = { 'Cash collected': ['cash', team.cash, usdShort], Dials: ['dials', M.dials(e), num], Connections: ['answered', e.answered, num], 'Booked calls': ['booked', team.booked, num], 'Shown calls': ['shown', team.shown, num], 'Units closed': ['closes', team.closes, num] };
    const RATE = { 'Cash per new sale (AOV)': ['aov', team.deals ? team.worth / team.deals : 0, '$'], 'Show rate': ['showRate', M.pc(team.shown, team.shown + team.noShow), '%'], 'Close rate': ['closeRate', M.pc(team.closes, team.shown), '%'] };
    const total = [['Cash collected', usdShort(team.cash), 'Every payment in this period'], ['Cash per new sale (AOV)', team.deals ? show(team.worth / team.deals, '$') : '—', 'First payments ÷ new sales. Later payments from the same person don’t count'],
      ['Close rate', show(M.pc(team.closes, team.shown), '%'), 'Units closed ÷ shown calls'], showRate, units, dialled, reached, booked, shown, ['Calls no-showed', num(team.noShow), 'Calls marked as a no-show in this period']];
    const bar = (label, who, share) => `<div class="track thin aim ${share === 100 ? 'hit' : ''}" role="progressbar" aria-label="${label} KPI for ${who}" aria-valuenow="${share}" aria-valuemin="0" aria-valuemax="100"><i style="width:${share}%"></i></div>`, part = (n, goal) => Math.min(100, Math.floor((n || 0) / goal * 100));
    const aimed = total.map((x) => { const [k, n, f] = PER[x[0]] || RATE[x[0]] || [], goal = aims[k] > 0 ? aims[k] * (PER[x[0]] ? days.length : 1) : 0; return { x, share: goal ? part(n, goal) : null, note: goal && (PER[x[0]] ? `${part(n, goal)}% of ${f(goal)}` : `KPI ${show(goal, f)}`) }; }), scored = aimed.filter((x) => x.share != null), won = scored.filter((x) => x.share === 100).length;
    const teamTile = ({ x: [label, v, hint], share, note }) => `<div title="${hint}"><p>${label}</p><b class="num">${v}</b>${share == null ? '' : `${bar(label, 'the team', share)}<small class="mute num">${note}</small>`}</div>`;
    // Tomorrow's calendar, whatever dates are picked.
    const next = C.addDays(t, 1), ahead = all.filter((c) => c.date === next && !['Cancelled', 'Rescheduled'].includes(c.outcome)), sure = ahead.filter((c) => handed(c) || c.checks?.cleared).length, want = confirmGoal(o), full = sure >= want, waiting = ahead.length - sure;
    const ready = `<div class="ahead"><div class="row"><p><b>Tomorrow</b> <span class="mute">${day(next)}</span></p><span class="tag ${full ? 'ok' : 'bad'}">${full ? 'On target' : 'Below target'}</span></div>${bar('Confirmed calls', 'tomorrow', part(sure, want))}<small class="mute num">${sure} of ${want} calls confirmed${waiting ? ` · ${waiting} unconfirmed` : ''}${want > ahead.length ? ` · ${want - ahead.length} more to book` : ''}</small></div>`;
    // A closer's numbers against their own KPIs. Counts and cash are per day, times the days picked; close rate and AOV stay as they are.
    // A lone closer gets all the cash, as everywhere else. Numbers typed in by hand replace that day's.
    const closerCard = (p) => {
      const mine = all.filter((c) => c.closer === p.name), raw = C.stats(mine, from, to), money = closers.length === 1 ? C.stats(all, from, to) : raw, s = { ...raw, cash: money.cash, worth: money.worth, deals: money.deals };
      for (const d of days) for (const [k, pool] of [['scheduled', mine], ['shown', mine], ['closes', mine], ['cash', closers.length === 1 ? all : mine]]) { const n = hand(p, d, k); if (n != null) s[k] += n - C.stats(pool, d, d)[k]; }
      const aims = p.closerGoals || {}, aov = s.deals ? s.worth / s.deals : null, rate = M.pc(s.closes, s.shown);
      const list = [['Calls on calendar', num(s.scheduled), 'Calls in this period, not counting cancelled or moved ones', 'scheduled', s.scheduled, num, true], ['Calls shown', num(s.shown), 'Calls where the prospect showed', 'shown', s.shown, num, true], ['Calls closed', num(s.closes), 'Calls that closed', 'closes', s.closes, num, true],
        ['Close rate', show(rate, '%'), 'Calls closed ÷ calls shown', 'closeRate', rate, (n) => show(n, '%'), false], ['Cash collected', usdShort(s.cash), 'Every payment in this period', 'cash', s.cash, usdShort, true], ['AOV', aov == null ? '—' : show(aov, '$'), 'Cash per new sale: first payments ÷ new sales', 'aov', aov, (n) => show(n, '$'), false]];
      const tiles = list.map(([label, v, hint, k, n, f, per]) => { const goal = aims[k] > 0 ? aims[k] * (per ? days.length : 1) : 0, share = goal ? Math.min(100, Math.floor((n || 0) / goal * 100)) : null; return { label, v, hint, goal, share, note: goal && (per ? `${share}% of ${f(goal)}` : `KPI ${f(goal)}`) }; }), aimed = tiles.filter((t) => t.share != null), hit = aimed.filter((t) => t.share === 100).length;
      const tile = ({ label, v, hint, share, note }) => `<div title="${hint}"><p>${label}</p><b class="num">${v}</b>${share == null ? '' : `<div class="track thin aim ${share === 100 ? 'hit' : ''}" role="progressbar" aria-label="${label} KPI for ${esc(p.name)}" aria-valuenow="${share}" aria-valuemin="0" aria-valuemax="100"><i style="width:${share}%"></i></div><small class="mute num">${note}</small>`}</div>`;
      return `<section class="card pad mb"><div class="row"><div class="tools"><h2>${esc(p.name)} <span class="mute">Closer</span></h2>${aimed.length ? `<span class="tag ${hit === aimed.length ? 'ok' : ''}">${hit} of ${aimed.length} KPIs hit</span>` : ''}</div><div class="tools"><button class="quiet" data-act="closernums" data-offer="${o.id}" data-k="${esc(p.name)}">Add numbers</button>${admin ? `<button class="quiet" data-act="closerkpis" data-offer="${o.id}" data-k="${esc(p.name)}">Edit KPIs</button>` : ''}</div></div><div class="tally six">${tiles.map(tile).join('')}</div></section>`;
    };
    // A setter's numbers against their daily KPIs times the days picked, each with a bar towards it.
    const card = ({ p, s, e, commission }) => {
      const daily = goalsFor(o, p), done = { Dials: ['dials', M.dials(e)], Connections: ['answered', e.answered], 'Booked calls': ['booked', s.booked], 'Shown calls': ['shown', s.shown], Commission: ['commission', commission] };
      const tiles = numbers(s, e, commission).map((x) => { const [k, n] = done[x[0]] || [], goal = daily[k] * days.length; return { x, goal, n: n || 0, share: goal > 0 ? Math.min(100, Math.floor((n || 0) / goal * 100)) : null }; }), aimed = tiles.filter((t) => t.share != null), hit = aimed.filter((t) => t.share === 100).length;
      const tile = ({ x: [label, v, hint], goal, share }) => `<div title="${hint}"><p>${label}</p><b class="num">${v}</b>${share == null ? '' : `<div class="track thin aim ${share === 100 ? 'hit' : ''}" role="progressbar" aria-label="${label} KPI for ${esc(p.name)}" aria-valuenow="${share}" aria-valuemin="0" aria-valuemax="100"><i style="width:${share}%"></i></div><small class="mute num">${share}% of ${label === 'Commission' ? usdShort(goal) : num(goal)}</small>`}</div>`;
      return `<section class="card pad mb"><div class="row"><div class="tools"><h2>${esc(p.name)}</h2>${aimed.length ? `<span class="tag ${hit === aimed.length ? 'ok' : ''}">${hit} of ${aimed.length} KPIs hit</span>` : ''}</div><div class="tools"><button class="quiet" data-act="dials" data-offer="${o.id}" data-k="${esc(p.name)}">Add numbers</button>${admin ? `<button class="quiet" data-act="goals" data-offer="${o.id}" data-k="${esc(p.name)}">Edit KPIs</button>` : ''}</div></div><div class="tally">${tiles.map(tile).join('')}</div></section>`;
    };
    page(`<h1 class="title">Scorecards</h1><div class="tools bar"><div class="seg wrap">${PERIODS.map(([l]) => `<button data-act="period" data-k="${l}" aria-pressed="${!custom && l === period}">${l}</button>`).join('')}<button data-act="customdates" data-from="${from}" data-to="${to}" aria-pressed="${!!custom}">Custom</button></div><span class="mute num">${from === to ? day(from) : `${day(from)} – ${day(to)}`}, ${to.slice(0, 4)}</span></div>
      <div class="halves duel mb">${podium(o)}${closers.length === 1 ? closerMonth(o, closers[0]) : board('closer')}</div>
      <section class="card pad mb"><div class="row"><div class="tools"><h2 class="blue">Overall team</h2>${scored.length ? `<span class="tag ${won === scored.length ? 'ok' : ''}">${won} of ${scored.length} KPIs on target</span>` : ''}</div>${admin ? `<button class="quiet" data-act="teamgoals" data-offer="${o.id}">${scored.length ? 'Edit KPIs' : 'Set team KPIs'}</button>` : ''}</div>${ready}<div class="tally five">${aimed.map(teamTile).join('')}</div>${open ? `<p class="mute gapt">${open} booked ${open === 1 ? 'call has' : 'calls have'} no setter, so ${open === 1 ? 'it counts' : 'they count'} for the team only. Open a call to pick its setter.</p>` : ''}</section>
      ${closers.map(closerCard).join('')}${cards.map(card).join('') || `<p class="empty">No setters yet. <a class="blue" href="#/offers/${o.id}/team">Add one on the Team page</a>.</p>`}
      <details class="card pad"><summary class="blue">Turn a cash goal into targets</summary><form class="form goal" data-form="goal" data-offer="${o.id}"><label>Monthly cash goal per closer ($)<input name="goal" inputmode="decimal" placeholder="50,000"></label><label>Cash per sale ($)<input name="per" inputmode="decimal" placeholder="2,000"></label><label>Close rate on calls shown (%)<input name="close" inputmode="decimal" placeholder="25"></label><label>Show rate (%)<input name="show" inputmode="decimal" placeholder="60"></label><p class="wide mute">This sets each closer’s weekly targets for cash, deals, calls shown and calls scheduled.</p><button class="pill main">Set weekly targets</button></form></details>`);
  };
  const confirmGoal = (o) => M.confirmGoal(cfg(o.id).teamGoals, A.links().find((l) => l.offer === o.id && /^(discord|slack)cal$/.test(l.service) && l.extra?.target)?.extra.target);
  ACT.teamgoals = (d) => {
    const o = db.clients.find((x) => x.id === d.offer), now = cfg(o.id).teamGoals || {}, box = (k, l) => `<label>${l}<input name="${k}" inputmode="decimal" value="${now[k] ?? ''}"></label>`;
    openDialog('Team KPIs', `<label class="wide">Confirmed calls for tomorrow<input name="confirmed" inputmode="numeric" value="${confirmGoal(o)}" required autofocus></label><p class="mute wide">What the #tomorrow-calendar channel pushes the team to hit each day.</p><h3 class="wide">Each day, as a team</h3>${box('dials', 'Dials')}${box('answered', 'Connections')}${box('booked', 'Booked calls')}${box('shown', 'Shown calls')}${box('closes', 'Units closed')}${box('cash', 'Cash collected ($)')}<h3 class="wide">Averages</h3>${box('showRate', 'Show rate (%)')}${box('closeRate', 'Close rate (%)')}${box('aov', 'Cash per new sale ($)')}<p class="mute wide">Longer periods multiply the daily KPIs by the number of days. Leave a box empty for no KPI.</p>`, (f) => {
      const goals = {};
      for (const [k, v] of f) { if (!v.trim()) continue; const n = amount(v); if (n == null) return 'KPIs must be numbers of 0 or more.'; goals[k] = n; }
      if (!(goals.confirmed >= 1 && goals.confirmed <= 500 && Number.isInteger(goals.confirmed))) return 'Confirmed calls for tomorrow has to be a whole number from 1 to 500.';
      if (goals.answered > goals.dials) return 'Connections can’t be more than dials.';
      if (goals.showRate > 100 || goals.closeRate > 100) return 'A rate can’t be more than 100%.';
      if (!setCfg(o.id, { teamGoals: goals })) return 'Not saved.';
    });
  };
  ACT.period = (d) => { period = d.k; custom = null; render(); };
  ACT.customdates = (d) => openDialog('Choose dates', `<label>From<input type="date" name="from" value="${d.from}" max="${today()}" required></label><label>To<input type="date" name="to" value="${d.to}" max="${today()}" required></label>`, (f) => {
    const from = f.get('from'), to = f.get('to');
    if (!from || !to || from > to) return 'The first date has to be before the last one.';
    if (to > today()) return 'Pick dates up to today.';
    if (C.span(from, to) > 1830) return 'Pick a range of five years or less.';
    custom = [from, to];
  });
  // For clients with no CRM connected.
  // A setter's numbers for one day, typed in. Each box replaces that day's number, even one the CRM or calendar filled in. An empty box leaves it as it is.
  ACT.dials = (d) => {
    const box = (k, l) => `<label>${l}<input name="${k}" inputmode="numeric" placeholder="Leave as it is"></label>`;
    openDialog(`Numbers for ${d.k}`, `<label class="wide">Date<input type="date" name="date" value="${today()}" max="${today()}" required></label>${box('dials', 'Dials')}${box('answered', 'Connections')}${box('booked', 'Booked calls')}${box('shown', 'Shown calls')}${box('closes', 'Units closed')}${box('commission', 'Commission ($)')}<p class="mute wide">Each number replaces that day’s, even one filled in by the CRM or calendar. Leave a box empty to keep it as it is.</p>`, (f) => {
      const date = f.get('date'), got = Object.fromEntries(['dials', 'answered', 'booked', 'shown', 'closes', 'commission'].map((k) => [k, String(f.get(k) || '').trim() ? amount(f.get(k)) : undefined])), next = { ...db.entries }, key = (k) => `${d.offer}|${d.k}|${date}|${k}`;
      if (!date || date > today()) return 'Pick a date up to today.';
      if (Object.entries(got).some(([k, n]) => n === null || (n != null && k !== 'commission' && !Number.isInteger(n)))) return 'Numbers must be whole numbers of 0 or more.';
      if (Object.values(got).every((n) => n == null)) return 'Fill in at least one number.';
      const dials = got.dials ?? M.dials({ newDials: db.entries[key('newDials')], outDials: db.entries[key('outDials')] }), answered = got.answered ?? db.entries[key('answered')];
      if (dials != null && answered > dials) return 'Connections can’t be more than dials.';
      if (got.shown > (got.booked ?? Infinity)) return 'Shown calls can’t be more than booked calls.';
      if (got.dials != null) { next[key('newDials')] = got.dials; delete next[key('outDials')]; }
      if (got.answered != null) next[key('answered')] = got.answered;
      if (got.booked != null) next[key('bookedHand')] = got.booked;
      if (got.shown != null) next[key('shownHand')] = got.shown;
      if (got.closes != null) next[key('closesHand')] = got.closes;
      if (got.commission != null) next[key('commissionHand')] = got.commission;
      put('entries', next);
    });
  };

  // A closer's KPIs: what they should hit each day, and the rates and AOV they should hold.
  ACT.closerkpis = (d) => {
    const o = db.clients.find((x) => x.id === d.offer), p = o.team.find((x) => x.name === d.k && x.role === 'closer'), now = p.closerGoals || {}, box = (k, l) => `<label>${l}<input name="${k}" inputmode="decimal" value="${now[k] ?? ''}"></label>`;
    openDialog(`KPIs for ${p.name}`, `<p class="mute wide">Calls and cash are what they should hit each day. Longer periods multiply them by the number of days. Close rate and AOV stay as they are. Leave a box empty for no KPI.</p>${box('scheduled', 'Calls on calendar')}${box('shown', 'Calls shown')}${box('closes', 'Calls closed')}${box('closeRate', 'Close rate (%)')}${box('cash', 'Cash collected ($)')}${box('aov', 'AOV ($)')}`, (f) => {
      const goals = {};
      for (const [k, v] of f) { if (!v.trim()) continue; const n = amount(v); if (n == null) return 'KPIs must be numbers of 0 or more.'; goals[k] = n; }
      if (goals.closeRate > 100) return 'A rate can’t be more than 100%.';
      if (goals.shown > goals.scheduled) return 'Calls shown can’t be more than calls on calendar.';
      if (!put('clients', db.clients.map((x) => (x.id === o.id ? { ...x, team: x.team.map((y) => (y.name === p.name && y.role === 'closer' ? { ...y, closerGoals: goals } : y)) } : x)))) return 'Not saved.';
    });
  };
  // A closer's numbers for one day, typed in. Each replaces that day's number; an empty box leaves it as it is.
  ACT.closernums = (d) => {
    const box = (k, l) => `<label>${l}<input name="${k}" inputmode="decimal" placeholder="Leave as it is"></label>`, KEYS = ['scheduled', 'shown', 'closes', 'cash'];
    openDialog(`Numbers for ${d.k}`, `<label class="wide">Date<input type="date" name="date" value="${today()}" max="${today()}" required></label>${box('scheduled', 'Calls on calendar')}${box('shown', 'Calls shown')}${box('closes', 'Calls closed')}${box('cash', 'Cash collected ($)')}<p class="mute wide">Each number replaces that day’s, even one filled in by the calendar or payments. Leave a box empty to keep it as it is. Close rate and AOV work themselves out.</p>`, (f) => {
      const date = f.get('date'), got = Object.fromEntries(KEYS.map((k) => [k, String(f.get(k) || '').trim() ? amount(f.get(k)) : undefined])), next = { ...db.entries };
      if (!date || date > today()) return 'Pick a date up to today.';
      if (Object.entries(got).some(([k, n]) => n === null || (n != null && k !== 'cash' && !Number.isInteger(n)))) return 'Calls must be whole numbers of 0 or more.';
      if (Object.values(got).every((n) => n == null)) return 'Fill in at least one number.';
      if (got.shown > (got.scheduled ?? Infinity) || got.closes > (got.shown ?? Infinity)) return 'Shown can’t be more than on calendar, and closed can’t be more than shown.';
      for (const k of KEYS) if (got[k] != null) next[`${d.offer}|${d.k}|${date}|${k}Hand`] = got[k];
      put('entries', next);
    });
  };
  FORMS.goal = (f, d) => {
    const [goal, each, close, shows] = ['goal', 'per', 'close', 'show'].map((k) => amount(f.get(k)));
    if (![goal, each, close, shows].every((n) => n > 0) || close > 100 || shows > 100) return alert('Fill in all four boxes. The rates must be between 0 and 100.');
    const cash = goal / M.WEEKS, deals = cash / each, shown = deals / close * 100, all = cfg(d.offer).targets, up = Math.ceil;
    const set = { cash: up(cash), deals: up(deals), shown: up(shown), scheduled: up(shown / shows * 100) };
    if (!setCfg(d.offer, { targets: { ...all, closer: { ...all.closer, ...set } } })) return;
    render();
    alert(`Weekly targets set for each closer: ${usdShort(set.cash)} cash, ${set.deals} deals, ${set.shown} calls shown and ${set.scheduled} calls scheduled.`);
  };

  // ---------- funnel metrics ----------
  const SCORES = { red: ['Priority now', 'red'], orange: ['Not quite at KPI', 'amber'], green: ['On KPI', 'green'], low: ['Not enough data yet', 'grey'], none: ['No KPI', 'dark'] };
  const ALL = M.FUNNEL.flatMap((g) => g[1]), SAVED = 'VSL'; // SAVED is part of every stored key, from when there were two funnels
  let stage = 0, only = '', trend = 'cpm', long = false;
  const dayEntries = (id, d) => Object.fromEntries(ALL.filter((x) => x.manual).map((x) => [x.k, db.funnel[`${id}|${SAVED}|${d}|${x.k}`]]));
  const values = (o, days) => M.funnelValues(days.map((d) => dayEntries(o.id, d)), C.stats(callsFor(o.id), days[0], days.at(-1)), typed(o.id, names(o, 'setter'), days));
  const bandOf = (id, x) => { const b = cfg(id).bands[`${SAVED}|${x.k}`]; return b === undefined ? x.band : b || undefined; };
  const kpiText = (x, b) => `KPI ${x.dir < 0 ? '≤ ' : ''}${show(b[1], x.fmt)}`;
  const weekDone = (days) => days.filter((d) => d < today()).length / 7;

  clientPages.funnel = (o) => {
    const days = weekDays(), v = values(o, days), each = days.map((d) => values(o, [d])), groups = M.FUNNEL, all = ALL, owner = !document.body.classList.contains('member');
    const st = C.stats(callsFor(o.id), days[0], days[6]), done = weekDone(days), sc = (x, val) => M.score(x, val, bandOf(o.id, x), done);
    const counts = Object.fromEntries(Object.keys(SCORES).map((k) => [k, all.filter((x) => sc(x, v) === k).length]));
    const shown = only ? all.filter((x) => sc(x, v) === only) : groups[stage][1];
    const card = (x) => { const b = bandOf(o.id, x), is = sc(x, v), [word, color] = SCORES[is], pacing = x.adds && done > 0 && done < 1 && (is === 'orange' || is === 'red'); const open = owner || x.manual; return `<section class="card fm k-${is}" ${open ? `data-act="metric" data-offer="${o.id}" data-k="${x.k}"` : ''}><div class="row"><h3>${open ? `<button data-act="metric" data-offer="${o.id}" data-k="${x.k}" data-on="name" title="${x.manual ? 'Add numbers' : 'Set its KPI'}">${x.label}</button>` : x.label}</h3>${b ? `<span class="band"><i class="dot ${color}"></i>${kpiText(x, b)}</span>` : `<span class="unit">${{ n: '#', x: '×' }[x.fmt] || x.fmt}</span>`}</div><div class="big num">${show(v[x.k], x.fmt)}</div><p class="mute">${x.note}</p>${b ? `<p class="kstat">${word}${pacing ? ` · should be ${show(Math.ceil(b[1] * done), x.fmt)} by now` : ''}</p>` : ''}</section>`; };
    const dropoff = (list) => list.map(([l, n], i) => `<div class="metric"><div>${l}${i && list[i - 1][1] && n != null ? `<p class="mute">${show(M.pc(n, list[i - 1][1]), '%')} of the step before</p>` : ''}</div><b class="num">${show(n, 'n')}</b></div>`).join('');
    // Questions answered, from a custom page: keys look like step:03:Monthly income.
    const steps = new Map(); for (const d of days) { const at = `${o.id}|${SAVED}|${d}|step:`; for (const [k, n] of Object.entries(db.funnel)) if (k.startsWith(at)) steps.set(k.slice(at.length), (steps.get(k.slice(at.length)) || 0) + n); }
    const asked = [...steps].sort(([a], [b]) => a.localeCompare(b)).map(([k, n]) => [k.slice(3), n]);
    const started = [['Landing page visits', v.visits], ['Applications started', v.started], ...asked, ['Applications submitted', v.submitted]];
    const watched = [['VSL page visits', v.vslVisits], ['Pressed play', v.vslVisits == null || v.play == null ? null : Math.round(v.vslVisits * v.play / 100)]];
    const known = (list, text) => (list.some((x) => x[1] != null) ? dropoff(list) : `<p class="mute">${text}</p>`);
    const pick = all.find((x) => x.k === trend) || all[0], band = bandOf(o.id, pick);
    page(`<h1 class="title">Funnel metrics</h1><div class="bar">${weekTools()}</div>
      <div class="row head bar"><div class="tools">${Object.entries(SCORES).map(([k, [l, c]]) => `<button class="pill ${only === k ? 'chip' : 'line'} ${counts[k] ? '' : 'faint'}" data-act="only" data-k="${k}" aria-pressed="${only === k}"><i class="dot ${c}"></i><b>${counts[k]}</b> ${l}</button>`).join('')}</div><div class="tools">${owner ? `<button class="pill main" data-act="kpis" data-offer="${o.id}">Set KPIs</button>` : ''}<button class="pill line" data-act="funnelcsv" data-offer="${o.id}">${icon('down')}Export CSV</button></div></div>
      <div class="tools bar">${groups.map(([g], i) => `<button class="pill ${!only && i === stage ? 'chip' : 'line'}" data-act="stage" data-k="${i}" aria-pressed="${!only && i === stage}">${g}</button>`).join('')}</div>
      <div class="fms">${shown.map(card).join('') || '<p class="mute">No metrics have this score this week.</p>'}</div>
      <div class="halves gapt">${box('Application', 'Where people leave', known(started, 'Nothing in for this week yet. Click a card above to add numbers.'))}${box('VSL engagement', 'How far people get', known(watched, 'Nothing in for this week yet. Click a card above to add numbers.') + (v.engage != null ? `<div class="metric"><div>Average watched<p class="mute">VSL engagement rate</p></div><b class="num">${show(v.engage, '%')}</b></div>` : ''))}
        ${box('Metric trend', 'One metric over time, against its KPI', `<div class="tools"><select class="pill chip" data-change="trend" aria-label="Metric">${all.map((x) => `<option value="${x.k}" ${x === pick ? 'selected' : ''}>${x.label}</option>`).join('')}</select><div class="seg"><button data-act="long" data-k="" aria-pressed="${!long}">This week</button><button data-act="long" data-k="1" aria-pressed="${long}">12 weeks</button></div></div><div class="chart" id="trend" data-label="${esc(pick.label)} over time"></div><div class="legend"><span>Actual</span>${band ? '<span class="dash">KPI</span>' : ''}</div>`)}
        ${box('Call outcomes', 'Calls by result', outcomes(st))}</div>`);

    const points = long ? Array.from({ length: 12 }, (_, i) => C.addDays(days[0], (i - 11) * 7)) : days, got = long ? points.map((d) => values(o, weekDays(d))[pick.k]) : each.map((e) => e[pick.k]), axis = (f) => (n) => show(n, f), names7 = days.map((d, i) => [i, dayName(d)]);
    const future = (list) => list.map((n, i) => (points[i] > today() ? null : n));
    lineChart($('#trend'), { series: [{ values: future(got), color: 'var(--blue)', fill: true }, ...(band ? [{ values: points.map(() => band[1] / (pick.adds && !long ? 7 : 1)), color: 'var(--mute)', dash: true }] : [])], count: points.length, height: 210, axis: axis(pick.fmt), ticks: long ? [0, 4, 8, 11].map((i) => [i, day(points[i])]) : names7, tip: (i) => `${long ? 'Week of ' + day(points[i]) : dayName(points[i])}<br>${show(future(got)[i], pick.fmt)}` });
  };
  ACT.stage = (d) => { stage = +d.k; only = ''; render(); };
  ACT.only = (d) => { only = only === d.k ? '' : d.k; render(); };
  ACT.long = (d) => { long = !!d.k; render(); };
  CHANGE.trend = (v) => { trend = v; render(); };
  // A card opens its days (for numbers that are typed) and its KPI (king admin only).
  ACT.metric = (d) => {
    const x = ALL.find((y) => y.k === d.k), b = bandOf(d.offer, x) || ['', ''], unit = x.fmt === 'n' ? '' : ` (${x.fmt})`, days = weekDays(), owner = !document.body.classList.contains('member'), key = (day1) => `${d.offer}|${SAVED}|${day1}|${x.k}`;
    const boxes = x.manual ? `<p class="mute wide">${x.manual === 'sum' ? 'The card adds the days up.' : 'The card shows the average of the days filled in.'} Leave a day empty if you have no number.</p>${days.map((y, i) => `<label>${dayName(y)}${unit}<input name="d${i}" inputmode="decimal" value="${db.funnel[key(y)] ?? ''}" ${y > today() ? 'disabled' : ''}></label>`).join('')}` : '';
    const aims = owner ? `<h3 class="wide">KPI</h3><label>KPI${x.adds ? ' for the week' : ''}${unit}<input name="target" inputmode="decimal" value="${b[1]}"></label><label>Red ${x.dir > 0 ? 'below' : 'above'}${unit}<input name="good" inputmode="decimal" value="${b[0]}" placeholder="${x.dir > 0 ? '−' : '+'}20%"></label><p class="mute wide">${x.dir > 0 ? 'Higher' : 'Lower'} is better. Green is on KPI, orange is in between. Empty both boxes for no KPI.</p>` : '';
    openDialog(x.label, boxes + aims, (f) => {
      const next = { ...db.funnel };
      if (x.manual) for (const [i, y] of days.entries()) {
        if (y > today()) continue;
        const v = f.get('d' + i).trim(), n = amount(v);
        if (v && n == null) return `${dayName(y)}: enter a number of 0 or more.`;
        if (v) next[key(y)] = n; else delete next[key(y)];
      }
      let bands = null;
      if (owner) {
        const got = readBand(x, f.get('target'), f.get('good')); if (typeof got === 'string') return got;
        if (String(got || ['', '']) !== String(b)) bands = { ...cfg(d.offer).bands, [`${SAVED}|${x.k}`]: got };
      }
      if (x.manual && !put('funnel', next)) return 'Not saved.';
      if (bands && !setCfg(d.offer, { bands })) return 'Not saved.';
    });
  };
  // The KPI and red boxes as typed. A message if they don't make sense.
  const readBand = (x, kpi, red) => {
    const raw = [kpi.trim(), red.trim()], n = raw.map((r) => (r ? amount(r) : null));
    const got = raw.some((r, i) => r && n[i] == null) ? 'use numbers of 0 or more.' : M.bandFrom(x, ...n);
    return typeof got === 'string' ? `${x.label}: ${got}` : got;
  };
  // Every KPI of the open tab in one go.
  ACT.kpis = (d) => {
    const [name, list] = M.FUNNEL[stage];
    const row = (x) => { const b = bandOf(d.offer, x) || ['', ''], u = x.fmt === 'n' ? '' : ` (${x.fmt})`; return `<span>${x.label}${u}</span><input name="kpi-${x.k}" inputmode="decimal" value="${b[1]}" aria-label="KPI for ${x.label}"><span class="redin"><i>${x.dir > 0 ? 'below' : 'above'}</i><input name="red-${x.k}" inputmode="decimal" value="${b[0]}" placeholder="${x.dir > 0 ? '−' : '+'}20%" aria-label="${x.label} is red ${x.dir > 0 ? 'below' : 'above'}"></span>`; };
    openDialog(`${name} KPIs`, `<p class="mute wide">Green is on KPI. Orange is between the two numbers. Red is past the red one. Totals like calls and cash are for a full week. Leave a row empty for no KPI.</p><div class="wide kpis"><b>Metric</b><b>KPI</b><b>Red</b>${list.map(row).join('')}</div>`, (f) => {
      const bands = { ...cfg(d.offer).bands };
      for (const x of list) {
        const got = readBand(x, f.get(`kpi-${x.k}`), f.get(`red-${x.k}`)); if (typeof got === 'string') return got;
        if (String(got) !== String(bandOf(d.offer, x) || null)) bands[`${SAVED}|${x.k}`] = got;
      }
      if (!setCfg(d.offer, { bands })) return 'Not saved.';
    });
  };
  ACT.funnelcsv = (d) => {
    const o = window.Client.clientOf(d.offer), days = weekDays(), v = values(o, days), each = days.map((x) => values(o, [x])), r = (n) => (n == null ? '' : Math.round(n * 100) / 100);
    download(`${o.id}-funnel-${days[0]}.csv`, [['Stage', 'Metric', 'Unit', ...days, 'Week', 'Score'], ...M.FUNNEL.flatMap(([g, list]) => list.map((x) => [g, x.label, x.fmt === 'n' ? '#' : x.fmt, ...each.map((e) => r(e[x.k])), r(v[x.k]), SCORES[M.score(x, v, bandOf(o.id, x), weekDone(days))][0]]))]);
  };
})();
