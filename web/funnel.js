// Scorecards and Funnel metrics. Both show one Monday-to-Sunday week at a time.
(function () {
  const A = window.App, C = window.Calc, M = window.Metrics;
  const { $, esc, num, usdShort, pct, money, today, day, icon, db, put, callsFor, options, openDialog, lineChart, render, clientPages, ACT, CHANGE, FORMS } = A;
  const { page, cfg, setCfg, names, amount, box, outcomes, download } = window.Client;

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

  // Typed scorecard numbers, added up over some people and days.
  function typed(id, who, days) {
    const out = {};
    for (const { k } of M.SETTER.filter((x) => x.manual)) for (const p of who) for (const d of days) { const v = db.entries[`${id}|${p}|${d}|${k}`]; if (v != null) out[k] = (out[k] || 0) + v; }
    return out;
  }

  // ---------- scorecards ----------
  let role = 'setter', rep = '', longer = ''; // longer: a period below, or '' for one week with a box per day
  const PERIODS = {
    'Last 4 weeks': (o, t) => C.addDays(C.monday(t), -21),
    'Last 3 months': (o, t) => C.addDays(C.addMonths(t, -3), 1),
    'All time': (o, t) => [...callsFor(o.id).flatMap((c) => [c.date, c.bookedOn, ...c.payments.map((p) => p.date)]), ...Object.keys(db.entries).filter((k) => k.startsWith(o.id + '|')).map((k) => k.split('|')[2])].filter(Boolean).reduce((a, d) => (d < a ? d : a), t),
  };
  // Splits a period at each Monday, or at each month once there are too many weeks to read.
  function columns(from, to) {
    const cut = (next) => { const out = []; for (let a = from; a <= to; a = next(a)) { const z = C.addDays(next(a), -1); out.push([a, z < to ? z : to]); } return out; };
    const weeks = cut((a) => C.addDays(C.monday(a), 7));
    return weeks.length <= 14 ? weeks : cut((a) => C.addMonths(a.slice(0, 8) + '01', 1));
  }
  const cardTools = (from, to) => {
    const now = C.monday(today()), past = !longer && start() !== now;
    return `<div class="tools">${longer ? '' : `<button class="arrow" data-act="week" data-n="-7" aria-label="Previous week">${icon('left')}</button>`}<select class="pill chip" data-change="period" aria-label="Period">${past ? '<option selected>Past week</option>' : ''}${options(['This week', ...Object.keys(PERIODS)], longer || (past ? '' : 'This week'))}</select><span class="pill chip num">${icon('cal')}<em>${day(from)} – ${day(to)}, ${to.slice(0, 4)}</em></span>${longer ? '' : `<button class="arrow" data-act="week" data-n="7" aria-label="Next week" ${start() >= now ? 'disabled' : ''}>${icon('right')}</button>`}</div>`;
  };
  CHANGE.period = (v) => { if (v === 'Past week') return; longer = PERIODS[v] ? v : ''; week = null; render(); };
  clientPages.scorecards = (o) => {
    const t = today(), from = longer ? PERIODS[longer](o, t) : start(), to = longer ? t : C.addDays(from, 6), length = C.span(from, to), days = Array.from({ length }, (_, i) => C.addDays(from, i));
    const cols = longer ? columns(from, to) : days.map((d) => [d, d]), all = callsFor(o.id), team = C.stats(all, from, to), period = longer ? longer.toLowerCase() : start() === C.monday(t) ? 'this week' : 'that week';
    const board = (r) => {
      const list = names(o, r).map((p) => [p, C.stats(all.filter((c) => c[r] === p), from, to).cash]).sort((a, b) => b[1] - a[1]), top = Math.max(1, ...list.map((x) => x[1]));
      return `<section class="card pad"><div class="row"><h2 class="blue">${r === 'setter' ? 'Setter' : 'Closer'} leaderboard</h2><span class="mute">Cash collected</span></div>${list.map(([p, n], i) => `<div class="leader">${i || !n ? `<span class="place mute">${i + 1}</span>` : `<span class="place cup" title="First place">${icon('cup')}</span>`}<div>${esc(p)}<div class="track thin ${r}"><i style="width:${n / top * 100}%"></i></div></div><b class="num">${usdShort(n)}</b></div>`).join('') || '<p class="mute">Nobody in this seat yet.</p>'}</section>`;
    };
    const list = names(o, role); if (!list.includes(rep)) rep = list[0] || '';
    const person = o.team.find((p) => p.name === rep), mine = all.filter((c) => c[role] === rep), defs = M[role.toUpperCase()], targets = { ...M.TARGETS[role], ...cfg(o.id).targets[role] };
    const seen = new Map(), between = (a, z) => Array.from({ length: C.span(a, z) }, (_, i) => C.addDays(a, i));
    const value = (x, a, z) => { const k = a + z; if (!seen.has(k)) seen.set(k, [C.stats(mine, a, z), typed(o.id, [rep], between(a, z))]); return M.repValue(x, ...seen.get(k), person?.rate || 0); };
    const row = (x) => {
      const each = cols.map(([a, z]) => value(x, a, z)), total = value(x, from, to), used = days.filter((d) => value(x, d, d)).length, goal = targets[x.k], sums = M.isTotal(x), weekly = sums && total != null ? total * 7 / length : total;
      const good = (n, aim) => (n == null ? '' : aim != null ? ((n - aim) * x.dir >= 0 ? 'pos' : 'neg') : (n > 0) === (x.dir > 0) ? 'pos' : 'neg'), tone = (n) => (n == null ? '' : goal != null ? good(weekly, goal) : good(n));
      // Targets are per week, so a longer or shorter column is held to its share. One day is never held to a weekly total.
      const aim = ([a, z]) => (goal == null || !sums ? goal : longer ? goal * C.span(a, z) / 7 : null);
      const pace = [sums && total ? total / (used || 1) : total, weekly, sums && total != null ? weekly * M.WEEKS : total];
      const share = goal && weekly != null ? weekly / goal * 100 : null;
      return `<tr class="${x.top ? 'key' : ''}"><td>${x.label}</td><td class="c">${goal != null ? `<b class="blue">${show(goal, x.fmt)}</b>` : `<span class="mute" title="${x.dir > 0 ? 'Higher' : 'Lower'} is better">${x.dir > 0 ? '↑' : '↓'}</span>`}</td>
        ${cols.map((c, i) => (x.manual && !longer ? `<td class="c num ${c[0] === t ? 'now' : ''}">${cell('entries', `${o.id}|${rep}|${c[0]}|${x.k}`, x.label, c[0])}</td>` : each[i] || (longer && each[i] === 0) ? `<td class="c num ${good(each[i], aim(c))}">${show(each[i], x.fmt)}</td>` : '<td class="c mute">—</td>')).join('')}
        ${pace.map((n) => `<td class="num ${tone(n)}">${show(n, x.fmt)}</td>`).join('')}<td class="num"><i class="dot ${share == null ? 'grey' : (x.dir > 0 ? share >= 100 : share <= 100) ? 'green' : share >= 80 && x.dir > 0 ? 'blue' : 'red'}"></i>${share == null ? '—' : Math.round(share) + '%'}</td></tr>`;
    };
    const small = (l, v) => `<div><p class="mute">${l}</p><b class="num">${v}</b></div>`;
    page(`<h1 class="title">Scorecards</h1><div class="bar">${cardTools(from, to)}</div><div class="halves mb">${board('setter')}${board('closer')}</div>
      <section class="card pad mb"><h2 class="over">Team ${period}</h2><div class="strip">${small('Cash collected', usdShort(team.cash))}${small('Cash per sale (AOV)', show(M.per(team.cash, team.deals), '$'))}${small('Close rate', pct(team.closeRate))}${small('Show rate', pct(team.showRate))}${small('First calls shown', team.firstShown)}${small('Closed', team.deals)}</div></section>
      <div class="row head bar"><div class="tools"><div class="seg">${['setter', 'closer'].map((r) => `<button data-act="role" data-k="${r}" aria-pressed="${r === role}">${r === 'setter' ? 'Setters' : 'Closers'}</button>`).join('')}</div>${list.map((p) => `<button class="pill ${p === rep ? 'main' : 'line'}" data-act="rep" data-k="${esc(p)}" aria-pressed="${p === rep}">${esc(p)}</button>`).join('')}</div><button class="pill line" data-act="targets" data-offer="${o.id}">Edit targets</button></div>
      ${rep ? `<section class="card scroll mb"><table class="score"><thead><tr><th>Metric</th><th class="c kpi">${icon('target')}KPI</th>${cols.map(([a]) => `<th class="c ${a === t && !longer ? 'now' : ''}">${longer ? day(a) : dayName(a)}</th>`).join('')}<th>Daily pace</th><th>Weekly pace</th><th>Monthly pace</th><th>Target %</th></tr></thead><tbody>${defs.filter((x) => x.top).map(row).join('')}<tr><td colspan="${cols.length + 6}" class="split">Everything else</td></tr>${defs.filter((x) => !x.top).map(row).join('')}</tbody></table></section>` : `<p class="empty">No ${role}s yet. <a class="blue" href="#/offers/${o.id}/team">Add one on the Team page</a>.</p>`}
      ${longer && rep ? `<p class="mute mb">Targets are per week. To type in daily numbers, switch to This week.</p>` : ''}
      <details class="card pad"><summary class="blue">Turn a cash goal into targets</summary><form class="form goal" data-form="goal" data-offer="${o.id}"><label>Monthly cash goal per closer ($)<input name="goal" inputmode="decimal" placeholder="50,000"></label><label>Cash per sale ($)<input name="per" inputmode="decimal" placeholder="2,000"></label><label>Close rate on calls shown (%)<input name="close" inputmode="decimal" placeholder="25"></label><label>Show rate (%)<input name="show" inputmode="decimal" placeholder="60"></label><p class="wide mute">This sets each closer’s weekly targets for cash, deals, calls shown and calls scheduled.</p><button class="pill main">Set weekly targets</button></form></details>`);
  };
  ACT.role = (d) => { role = d.k; rep = ''; render(); };
  ACT.rep = (d) => { rep = d.k; render(); };
  ACT.targets = (d) => {
    const defs = M[role.toUpperCase()], saved = { ...M.TARGETS[role], ...cfg(d.offer).targets[role] };
    openDialog(`${role === 'setter' ? 'Setter' : 'Closer'} targets`, `<p class="mute wide">Totals are per week. Leave a box empty for no target.</p>${defs.map((x) => `<label>${x.label}${x.fmt === 'n' || x.label.includes('%') ? '' : ` (${x.fmt})`}<input name="${x.k}" inputmode="decimal" value="${saved[x.k] ?? ''}"></label>`).join('')}`, (f) => {
      const next = {};
      for (const x of defs) { const v = f.get(x.k).trim(), n = amount(v); if (v && n == null) return `${x.label}: enter a number of 0 or more.`; next[x.k] = v ? n : null; }
      if (!setCfg(d.offer, { targets: { ...cfg(d.offer).targets, [role]: next } })) return 'Not saved.';
    });
  };
  FORMS.goal = (f, d) => {
    const [goal, each, close, shows] = ['goal', 'per', 'close', 'show'].map((k) => amount(f.get(k)));
    if (![goal, each, close, shows].every((n) => n > 0) || close > 100 || shows > 100) return alert('Fill in all four boxes. The rates must be between 0 and 100.');
    const cash = goal / M.WEEKS, deals = cash / each, shown = deals / close * 100, all = cfg(d.offer).targets, up = Math.ceil;
    const set = { cash: up(cash), deals: up(deals), shown: up(shown), scheduled: up(shown / shows * 100) };
    if (!setCfg(d.offer, { targets: { ...all, closer: { ...all.closer, ...set } } })) return;
    role = 'closer'; rep = ''; render();
    alert(`Weekly targets set for each closer: ${usdShort(set.cash)} cash, ${set.deals} deals, ${set.shown} calls shown and ${set.scheduled} calls scheduled.`);
  };

  // ---------- funnel metrics ----------
  const SCORES = { at: ['At target', 'green'], good: ['Good', 'blue'], watch: ['Watch', 'amber'], work: ['Work this', 'red'], low: ['Low sample', 'grey'], none: ['Not scored', 'dark'] };
  const ALL = M.FUNNEL.flatMap((g) => g[1]), SAVED = 'VSL'; // SAVED is part of every stored key, from when there were two funnels
  let stage = 0, only = '', trend = 'cpm', long = false;
  const dayEntries = (id, d) => Object.fromEntries(ALL.filter((x) => x.manual).map((x) => [x.k, db.funnel[`${id}|${SAVED}|${d}|${x.k}`]]));
  const values = (o, days) => M.funnelValues(days.map((d) => dayEntries(o.id, d)), C.stats(callsFor(o.id), days[0], days.at(-1)), typed(o.id, names(o, 'setter'), days));
  const bandOf = (id, x) => { const b = cfg(id).bands[`${SAVED}|${x.k}`]; return b === undefined ? x.band : b || undefined; };
  const bandText = (x, b) => { const [lo, hi] = [...b].sort((a, c) => a - c); return lo === hi ? show(lo, x.fmt) : `${show(lo, x.fmt)}–${show(hi, x.fmt)}`; };

  clientPages.funnel = (o) => {
    const days = weekDays(), v = values(o, days), each = days.map((d) => values(o, [d])), groups = M.FUNNEL, all = ALL, owner = !document.body.classList.contains('member');
    const st = C.stats(callsFor(o.id), days[0], days[6]), sc = (x, val) => M.score(x, val, bandOf(o.id, x));
    const counts = Object.fromEntries(Object.keys(SCORES).map((k) => [k, all.filter((x) => sc(x, v) === k).length]));
    const shown = only ? all.filter((x) => sc(x, v) === only) : groups[stage][1];
    const card = (x) => { const b = bandOf(o.id, x), [, color] = SCORES[sc(x, v)]; const open = owner || x.manual; return `<section class="card fm" ${open ? `data-act="metric" data-offer="${o.id}" data-k="${x.k}"` : ''}><div class="row"><h3>${open ? `<button data-act="metric" data-offer="${o.id}" data-k="${x.k}" data-on="name" title="${x.manual ? 'Add numbers' : 'Set a target'}">${x.label}</button>` : x.label}</h3>${b ? `<span class="band"><i class="dot ${color}"></i>${bandText(x, b)}</span>` : `<span class="unit">${{ n: '#', x: '×' }[x.fmt] || x.fmt}</span>`}</div><div class="big num">${show(v[x.k], x.fmt)}</div><p class="mute">${x.note}</p></section>`; };
    const dropoff = (list) => list.map(([l, n], i) => `<div class="metric"><div>${l}${i && list[i - 1][1] && n != null ? `<p class="mute">${show(M.pc(n, list[i - 1][1]), '%')} of the step before</p>` : ''}</div><b class="num">${show(n, 'n')}</b></div>`).join('');
    const started = [['Landing page visits', v.visits], ['Applications started', v.started], ['Applications submitted', v.submitted]];
    const watched = [['VSL page visits', v.vslVisits], ['Pressed play', v.vslVisits == null || v.play == null ? null : Math.round(v.vslVisits * v.play / 100)]];
    const known = (list, text) => (list.some((x) => x[1] != null) ? dropoff(list) : `<p class="mute">${text}</p>`);
    const pick = all.find((x) => x.k === trend) || all[0], band = bandOf(o.id, pick);
    page(`<h1 class="title">Funnel metrics</h1><div class="bar">${weekTools()}</div>
      <div class="row head bar"><div class="tools">${Object.entries(SCORES).map(([k, [l, c]]) => `<button class="pill ${only === k ? 'chip' : 'line'} ${counts[k] ? '' : 'faint'}" data-act="only" data-k="${k}" aria-pressed="${only === k}"><i class="dot ${c}"></i><b>${counts[k]}</b> ${l}</button>`).join('')}</div><button class="pill line" data-act="funnelcsv" data-offer="${o.id}">${icon('down')}Export CSV</button></div>
      <div class="tools bar">${groups.map(([g], i) => `<button class="pill ${!only && i === stage ? 'chip' : 'line'}" data-act="stage" data-k="${i}" aria-pressed="${!only && i === stage}">${g}</button>`).join('')}</div>
      <div class="fms">${shown.map(card).join('') || '<p class="mute">No metrics have this score this week.</p>'}</div>
      <div class="halves gapt">${box('Application', 'Where people leave', known(started, 'Nothing in for this week yet. Click a card above to add numbers.'))}${box('VSL engagement', 'How far people get', known(watched, 'Nothing in for this week yet. Click a card above to add numbers.') + (v.engage != null ? `<div class="metric"><div>Average watched<p class="mute">VSL engagement rate</p></div><b class="num">${show(v.engage, '%')}</b></div>` : ''))}
        ${box('Metric trend', 'One metric over time, against its target', `<div class="tools"><select class="pill chip" data-change="trend" aria-label="Metric">${all.map((x) => `<option value="${x.k}" ${x === pick ? 'selected' : ''}>${x.label}</option>`).join('')}</select><div class="seg"><button data-act="long" data-k="" aria-pressed="${!long}">This week</button><button data-act="long" data-k="1" aria-pressed="${long}">12 weeks</button></div></div><div class="chart" id="trend" data-label="${esc(pick.label)} over time"></div><div class="legend"><span>Actual</span>${band ? '<span class="dash">Target</span>' : ''}</div>`)}
        ${box('Call outcomes', 'Calls by result', outcomes(st))}</div>`);

    const points = long ? Array.from({ length: 12 }, (_, i) => C.addDays(days[0], (i - 11) * 7)) : days, got = long ? points.map((d) => values(o, weekDays(d))[pick.k]) : each.map((e) => e[pick.k]), axis = (f) => (n) => show(n, f), names7 = days.map((d, i) => [i, dayName(d)]);
    const future = (list) => list.map((n, i) => (points[i] > today() ? null : n));
    lineChart($('#trend'), { series: [{ values: future(got), color: 'var(--blue)', fill: true }, ...(band ? [{ values: points.map(() => band[1]), color: 'var(--mute)', dash: true }] : [])], count: points.length, height: 210, axis: axis(pick.fmt), ticks: long ? [0, 4, 8, 11].map((i) => [i, day(points[i])]) : names7, tip: (i) => `${long ? 'Week of ' + day(points[i]) : dayName(points[i])}<br>${show(future(got)[i], pick.fmt)}` });
  };
  ACT.stage = (d) => { stage = +d.k; only = ''; render(); };
  ACT.only = (d) => { only = only === d.k ? '' : d.k; render(); };
  ACT.long = (d) => { long = !!d.k; render(); };
  CHANGE.trend = (v) => { trend = v; render(); };
  // A card opens its days (for numbers that are typed) and its target (king admin only).
  ACT.metric = (d) => {
    const x = ALL.find((y) => y.k === d.k), b = bandOf(d.offer, x) || ['', ''], unit = x.fmt === 'n' ? '' : ` (${x.fmt})`, days = weekDays(), owner = !document.body.classList.contains('member'), key = (day1) => `${d.offer}|${SAVED}|${day1}|${x.k}`;
    const boxes = x.manual ? `<p class="mute wide">${x.manual === 'sum' ? 'The card adds the days up.' : 'The card shows the average of the days filled in.'} Leave a day empty if you have no number.</p>${days.map((y, i) => `<label>${dayName(y)}${unit}<input name="d${i}" inputmode="decimal" value="${db.funnel[key(y)] ?? ''}" ${y > today() ? 'disabled' : ''}></label>`).join('')}` : '';
    const aims = owner ? `<h3 class="wide">Target</h3><label>Good from${unit}<input name="good" inputmode="decimal" value="${b[0]}"></label><label>On target at${unit}<input name="target" inputmode="decimal" value="${b[1]}"></label><p class="mute wide">${x.dir > 0 ? 'Higher' : 'Lower'} is better for this one. Empty both boxes to stop scoring it.</p>` : '';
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
        const raw = [f.get('good').trim(), f.get('target').trim()], n = raw.map(amount);
        if (raw.some(Boolean) && (raw.some((r) => !r) || n.includes(null))) return 'Fill in both target boxes with numbers, or empty both.';
        if (raw[0] && (n[1] - n[0]) * x.dir < 0) return `The target should be ${x.dir > 0 ? 'at or above' : 'at or below'} the “good from” number.`;
        if (raw.join() !== b.join()) bands = { ...cfg(d.offer).bands, [`${SAVED}|${x.k}`]: raw[0] ? n : null };
      }
      if (x.manual && !put('funnel', next)) return 'Not saved.';
      if (bands && !setCfg(d.offer, { bands })) return 'Not saved.';
    });
  };
  ACT.funnelcsv = (d) => {
    const o = window.Client.clientOf(d.offer), days = weekDays(), v = values(o, days), each = days.map((x) => values(o, [x])), r = (n) => (n == null ? '' : Math.round(n * 100) / 100);
    download(`${o.id}-funnel-${days[0]}.csv`, [['Stage', 'Metric', 'Unit', ...days, 'Week', 'Score'], ...M.FUNNEL.flatMap(([g, list]) => list.map((x) => [g, x.label, x.fmt === 'n' ? '#' : x.fmt, ...each.map((e) => r(e[x.k])), r(v[x.k]), SCORES[M.score(x, v, bandOf(o.id, x))][0]]))]);
  };
})();
