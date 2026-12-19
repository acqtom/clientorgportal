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
  let role = 'setter', rep = '';
  clientPages.scorecards = (o) => {
    const days = weekDays(), [from, to] = [days[0], days[6]], all = callsFor(o.id), t = today(), team = C.stats(all, from, to);
    const board = (r) => {
      const list = names(o, r).map((p) => [p, C.stats(all.filter((c) => c[r] === p), from, to).cash]).sort((a, b) => b[1] - a[1]), top = Math.max(1, ...list.map((x) => x[1]));
      return `<section class="card pad"><div class="row"><h2 class="blue">${r === 'setter' ? 'Setter' : 'Closer'} leaderboard</h2><span class="mute">Cash collected</span></div>${list.map(([p, n], i) => `<div class="leader"><span class="mute">${i + 1}</span><div>${esc(p)}<div class="track thin"><i style="width:${n / top * 100}%"></i></div></div><span class="num">${usdShort(n)}</span></div>`).join('') || '<p class="mute">Nobody in this seat yet.</p>'}</section>`;
    };
    const list = names(o, role); if (!list.includes(rep)) rep = list[0] || '';
    const person = o.team.find((p) => p.name === rep), mine = all.filter((c) => c[role] === rep), defs = M[role.toUpperCase()], targets = { ...M.TARGETS[role], ...cfg(o.id).targets[role] };
    const value = (x, ds) => M.repValue(x, C.stats(mine, ds[0], ds.at(-1)), typed(o.id, [rep], ds), person?.rate || 0);
    const row = (x) => {
      const each = days.map((d) => value(x, [d])), total = value(x, days), used = each.filter((n) => n).length, goal = targets[x.k], sums = M.isTotal(x);
      const tone = (n) => (n == null ? '' : goal != null ? ((total - goal) * x.dir >= 0 ? 'pos' : 'neg') : (n > 0) === (x.dir > 0) ? 'pos' : 'neg');
      const pace = [sums && total ? total / (used || 1) : total, total, sums && total != null ? total * M.WEEKS : total];
      const share = goal && total != null ? total / goal * 100 : null;
      return `<tr class="${x.top ? 'key' : ''}"><td>${x.label}</td><td class="c">${goal != null ? `<b>${show(goal, x.fmt)}</b>` : `<span class="mute" title="${x.dir > 0 ? 'Higher' : 'Lower'} is better">${x.dir > 0 ? '↑' : '↓'}</span>`}</td>
        ${days.map((d, i) => `<td class="c num ${d === t ? 'now' : ''}">${x.manual ? cell('entries', `${o.id}|${rep}|${d}|${x.k}`, x.label, d) : each[i] ? show(each[i], x.fmt) : '<span class="mute">—</span>'}</td>`).join('')}
        ${pace.map((n) => `<td class="num ${tone(n)}">${show(n, x.fmt)}</td>`).join('')}<td class="num"><i class="dot ${share == null ? 'grey' : (x.dir > 0 ? share >= 100 : share <= 100) ? 'green' : share >= 80 && x.dir > 0 ? 'amber' : 'red'}"></i>${share == null ? '—' : Math.round(share) + '%'}</td></tr>`;
    };
    const small = (l, v) => `<div><p class="mute">${l}</p><b class="num">${v}</b></div>`;
    page(`<h1 class="title">Scorecards</h1><div class="bar">${weekTools()}</div><div class="halves mb">${board('setter')}${board('closer')}</div>
      <section class="card pad mb"><h2 class="blue">Team this week</h2><div class="strip">${small('Cash collected', usdShort(team.cash))}${small('Cash per sale', show(M.per(team.cash, team.deals), '$'))}${small('Close rate', pct(team.closeRate))}${small('Show rate', pct(team.showRate))}${small('First calls shown', team.firstShown)}${small('Closed', team.deals)}</div></section>
      <div class="row head bar"><div class="tools"><div class="seg">${['setter', 'closer'].map((r) => `<button data-act="role" data-k="${r}" aria-pressed="${r === role}">${r === 'setter' ? 'Setters' : 'Closers'}</button>`).join('')}</div>${list.map((p) => `<button class="pill ${p === rep ? 'main' : 'line'}" data-act="rep" data-k="${esc(p)}" aria-pressed="${p === rep}">${esc(p)}</button>`).join('')}</div><button class="pill line" data-act="targets" data-offer="${o.id}">Edit targets</button></div>
      ${rep ? `<section class="card scroll mb"><table class="score"><thead><tr><th>Metric</th><th class="c">KPI</th>${days.map((d) => `<th class="c ${d === t ? 'now' : ''}">${dayName(d)}</th>`).join('')}<th>Daily pace</th><th>Weekly pace</th><th>Monthly pace</th><th>Target %</th></tr></thead><tbody>${defs.filter((x) => x.top).map(row).join('')}<tr><td colspan="13" class="split">Everything else</td></tr>${defs.filter((x) => !x.top).map(row).join('')}</tbody></table></section>` : `<p class="empty">No ${role}s yet. <a class="blue" href="#/offers/${o.id}/team">Add one on the Team page</a>.</p>`}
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
  const STAGE_COLORS = ['#e39a1b', '#4a6cf0', '#4fae57', '#d9483f'];
  let kind = 'VSL', stage = 0, only = '', trend = 'cpm', long = false;
  const dayEntries = (id, d) => Object.fromEntries(M.FUNNEL[kind].flatMap((s) => s[1]).filter((x) => x.manual).map((x) => [x.k, db.funnel[`${id}|${kind}|${d}|${x.k}`]]));
  // Dials belong to the whole client, not one funnel, so both funnels show the same ones.
  const values = (o, days) => M.funnelValues(kind, days.map((d) => dayEntries(o.id, d)), C.stats(callsFor(o.id).filter((c) => c.funnel === kind), days[0], days.at(-1)), typed(o.id, names(o, 'setter'), days));
  const bandOf = (id, x) => { const b = cfg(id).bands[`${kind}|${x.k}`]; return b === undefined ? x.band : b || undefined; };
  const bandText = (x, b) => { const [lo, hi] = [...b].sort((a, c) => a - c); return lo === hi ? show(lo, x.fmt) : `${show(lo, x.fmt)}–${show(hi, x.fmt)}`; };

  clientPages.funnel = (o) => {
    const days = weekDays(), v = values(o, days), each = days.map((d) => values(o, [d])), groups = M.FUNNEL[kind], all = groups.flatMap((g) => g[1]);
    const calls = callsFor(o.id).filter((c) => c.funnel === kind), st = C.stats(calls, days[0], days[6]), sc = (x, val) => M.score(x, val, bandOf(o.id, x));
    const counts = Object.fromEntries(Object.keys(SCORES).map((k) => [k, all.filter((x) => sc(x, v) === k).length]));
    const shown = only ? all.filter((x) => sc(x, v) === only) : groups[stage][1];
    const card = (x) => { const b = bandOf(o.id, x), [, color] = SCORES[sc(x, v)]; return `<section class="card fm"><div class="row"><h3>${x.label}</h3>${b ? `<span class="band"><i class="dot ${color}"></i>${bandText(x, b)}</span>` : `<span class="unit">${{ n: '#', x: '×' }[x.fmt] || x.fmt}</span>`}</div><div class="big num">${show(v[x.k], x.fmt)}</div><p class="mute">${x.note}</p></section>`; };
    const steps = [['Clicks', 'Link clicks from ads', v.clicks], [kind === 'VSL' ? 'Applications' : 'Registrants', kind === 'VSL' ? 'Applications submitted' : 'Signed up for the webinar', v.submitted], ['Calls scheduled', 'On the calendar this week', st.scheduled], ['Calls shown', 'Actually attended', st.shown], ['Closed', 'Deals won', st.deals]];
    const blues = ['#4a6cf0', '#4161dc', '#3855c6', '#304ab0', '#273f99'];
    const shape = `<svg viewBox="0 0 300 250" width="300" height="250" aria-hidden="true">${steps.map(([, , n], i) => { const y = i * 50, l = i * 18; return `<path d="M${l},${y}H${300 - l}L${300 - l - 16},${y + 45}H${l + 16}Z" fill="${blues[i]}"/><text x="150" y="${y + 28}" text-anchor="middle">${show(n, 'n')}</text>`; }).join('')}</svg>`;
    const dropoff = (list) => list.map(([l, n], i) => `<div class="metric"><div>${l}${i && list[i - 1][1] && n != null ? `<p class="mute">${show(M.pc(n, list[i - 1][1]), '%')} of the step before</p>` : ''}</div><b class="num">${show(n, 'n')}</b></div>`).join('');
    const started = kind === 'VSL' ? [['Landing page visits', v.visits], ['Applications started', v.started], ['Applications submitted', v.submitted]] : [['Registration page visits', v.visits], ['Registrants', v.submitted]];
    const watched = kind === 'VSL' ? [['VSL page visits', v.vslVisits], ['Pressed play', v.vslVisits == null || v.play == null ? null : Math.round(v.vslVisits * v.play / 100)]] : [['Attendees', v.attendees], ['Stayed to the pitch', v.retained]];
    const known = (list, text) => (list.some((x) => x[1] != null) ? dropoff(list) : `<p class="mute">${text}</p>`);
    const pick = all.find((x) => x.k === trend) || all[0], band = bandOf(o.id, pick);
    const detail = groups.map(([g, list]) => `<tr><td colspan="10" class="split">${g}</td></tr>${list.map((x) => { const b = bandOf(o.id, x); return `<tr><td>${x.label}</td><td class="c"><button class="quiet" data-act="band" data-offer="${o.id}" data-k="${x.k}" aria-label="Change target for ${esc(x.label)}">${b ? bandText(x, b) : 'Set'}</button></td>${days.map((d, i) => `<td class="c num ${d === today() ? 'now' : ''}">${x.manual ? cell('funnel', `${o.id}|${kind}|${d}|${x.k}`, x.label, d) : each[i][x.k] ? show(each[i][x.k], x.fmt) : '<span class="mute">—</span>'}</td>`).join('')}<td class="num"><b>${show(v[x.k], x.fmt)}</b></td></tr>`; }).join('')}`).join('');
    page(`<h1 class="title">Funnel metrics</h1><div class="tools bar"><div class="seg">${Object.keys(M.FUNNEL).map((k) => `<button data-act="funnelkind" data-k="${k}" aria-pressed="${k === kind}">${k}</button>`).join('')}</div>${weekTools()}</div>
      <div class="row head bar"><div class="tools">${Object.entries(SCORES).map(([k, [l, c]]) => `<button class="pill ${only === k ? 'chip' : 'line'} ${counts[k] ? '' : 'faint'}" data-act="only" data-k="${k}" aria-pressed="${only === k}"><i class="dot ${c}"></i><b>${counts[k]}</b> ${l}</button>`).join('')}</div><button class="pill line" data-act="funnelcsv" data-offer="${o.id}">${icon('down')}Export CSV</button></div>
      <div class="tools bar">${groups.map(([g], i) => `<button class="pill ${!only && i === stage ? 'chip' : 'line'}" data-act="stage" data-k="${i}" aria-pressed="${!only && i === stage}">${g}</button>`).join('')}</div>
      <div class="fms">${shown.map(card).join('') || '<p class="mute">No metrics have this score this week.</p>'}</div>
      ${box('Funnel', 'Each stage this week, and how many made it from the stage before.', `<div class="funnel">${shape}<div>${steps.map(([l, n, x], i) => `<div class="metric"><div><i class="dot" style="background:${blues[i]}"></i>${l}<p class="mute">${n}${i && steps[i - 1][2] && x != null ? ` · ${show(M.pc(x, steps[i - 1][2]), '%')} of ${steps[i - 1][0].toLowerCase()}` : ''}</p></div><b class="num">${show(x, 'n')}</b></div>`).join('')}</div></div>`)}
      <div class="halves gapt">${box(kind === 'VSL' ? 'Application' : 'Registration', 'Where people leave', known(started, 'Nothing typed in for this week yet. Use the table below.'))}${box(kind === 'VSL' ? 'VSL engagement' : 'Webinar engagement', 'How far people get', known(watched, 'Nothing typed in for this week yet. Use the table below.') + (kind === 'VSL' && v.engage != null ? `<div class="metric"><div>Average watched<p class="mute">VSL engagement rate</p></div><b class="num">${show(v.engage, '%')}</b></div>` : ''))}
        ${box('Metric trend', 'One metric over time, against its target', `<div class="tools"><select class="pill chip" data-change="trend" aria-label="Metric">${all.map((x) => `<option value="${x.k}" ${x === pick ? 'selected' : ''}>${x.label}</option>`).join('')}</select><div class="seg"><button data-act="long" data-k="" aria-pressed="${!long}">This week</button><button data-act="long" data-k="1" aria-pressed="${long}">12 weeks</button></div></div><div class="chart" id="trend" data-label="${esc(pick.label)} over time"></div><div class="legend"><span>Actual</span>${band ? '<span class="dash">Target</span>' : ''}</div>`)}
        ${box('Stage health', 'Share of each group’s scored metrics that are good or better', `<div class="chart" id="health" data-label="Share of metrics on target by stage"></div><ul class="keys">${groups.map(([g], i) => `<li><i class="dot" style="background:${STAGE_COLORS[i]}"></i>${g}</li>`).join('')}</ul>`)}
        ${box('Call outcomes', 'Calls by result', outcomes(st))}${box('Cash collected', 'Money that came in', `<div class="chart" id="cash" data-label="Cash collected each day"></div><p class="mute">Total ${usdShort(st.cash)} collected this week from ${kind} calls</p>`)}</div>
      <h2 class="part">Funnel detail</h2><p class="mute bar">Type into the boxes to log a day. Sales numbers fill in from logged calls. Click a target to change it.</p>
      <section class="card scroll"><table class="score"><thead><tr><th>Metric</th><th class="c">Target</th>${days.map((d) => `<th class="c ${d === today() ? 'now' : ''}">${dayName(d)}</th>`).join('')}<th>Week</th></tr></thead><tbody>${detail}</tbody></table></section>`);

    const points = long ? Array.from({ length: 12 }, (_, i) => C.addDays(days[0], (i - 11) * 7)) : days, got = long ? points.map((d) => values(o, weekDays(d))[pick.k]) : each.map((e) => e[pick.k]), axis = (f) => (n) => show(n, f), names7 = days.map((d, i) => [i, dayName(d)]);
    const future = (list) => list.map((n, i) => (points[i] > today() ? null : n));
    lineChart($('#trend'), { series: [{ values: future(got), color: 'var(--blue)', fill: true }, ...(band ? [{ values: points.map(() => band[1]), color: 'var(--mute)', dash: true }] : [])], count: points.length, height: 210, axis: axis(pick.fmt), ticks: long ? [0, 4, 8, 11].map((i) => [i, day(points[i])]) : names7, tip: (i) => `${long ? 'Week of ' + day(points[i]) : dayName(points[i])}<br>${show(future(got)[i], pick.fmt)}` });
    const health = groups.map(([, list]) => each.map((e, i) => { const s = list.map((x) => sc(x, e)).filter((x) => !['none', 'low'].includes(x)); return days[i] > today() || !s.length ? null : s.filter((x) => x === 'at' || x === 'good').length / s.length * 100; }));
    lineChart($('#health'), { series: health.map((h, i) => ({ values: h, color: STAGE_COLORS[i] })), count: 7, height: 210, axis: axis('%'), max: 100, ticks: names7, tip: (i) => `${dayName(days[i])}${groups.map(([g], k) => (health[k][i] == null ? '' : `<br>${g} ${show(health[k][i], '%')}`)).join('')}` });
    const cash = C.buckets(calls, days[0], days[6], 'Daily').map((b) => b.cash);
    lineChart($('#cash'), { series: [{ values: cash.map((n, i) => (days[i] > today() ? null : n)), color: 'var(--blue)', fill: true }], count: 7, height: 190, axis: money, ticks: names7, tip: (i) => `${dayName(days[i])}<br>${usdShort(cash[i])}` });
  };
  ACT.funnelkind = (d) => { kind = d.k; stage = 0; only = ''; render(); };
  ACT.stage = (d) => { stage = +d.k; only = ''; render(); };
  ACT.only = (d) => { only = only === d.k ? '' : d.k; render(); };
  ACT.long = (d) => { long = !!d.k; render(); };
  CHANGE.trend = (v) => { trend = v; render(); };
  ACT.band = (d) => {
    const x = M.FUNNEL[kind].flatMap((s) => s[1]).find((y) => y.k === d.k), b = bandOf(d.offer, x) || ['', ''], unit = x.fmt === 'n' ? '' : ` (${x.fmt})`;
    openDialog(`Target: ${x.label}`, `<label>Good from${unit}<input name="good" inputmode="decimal" value="${b[0]}" autofocus></label><label>On target at${unit}<input name="target" inputmode="decimal" value="${b[1]}"></label><p class="mute wide">${x.dir > 0 ? 'Higher' : 'Lower'} is better for this one. Empty both boxes to stop scoring it.</p>`, (f) => {
      const raw = [f.get('good').trim(), f.get('target').trim()], n = raw.map(amount);
      if (raw.some(Boolean) && (raw.some((r) => !r) || n.includes(null))) return 'Fill in both boxes with numbers, or empty both.';
      if (raw[0] && (n[1] - n[0]) * x.dir < 0) return `The target should be ${x.dir > 0 ? 'at or above' : 'at or below'} the “good from” number.`;
      if (!setCfg(d.offer, { bands: { ...cfg(d.offer).bands, [`${kind}|${x.k}`]: raw[0] ? n : null } })) return 'Not saved.';
    });
  };
  ACT.funnelcsv = (d) => {
    const o = window.Client.clientOf(d.offer), days = weekDays(), v = values(o, days), each = days.map((x) => values(o, [x])), r = (n) => (n == null ? '' : Math.round(n * 100) / 100);
    download(`${o.id}-${kind.toLowerCase()}-${days[0]}.csv`, [['Stage', 'Metric', 'Unit', ...days, 'Week', 'Score'], ...M.FUNNEL[kind].flatMap(([g, list]) => list.map((x) => [g, x.label, x.fmt === 'n' ? '#' : x.fmt, ...each.map((e) => r(e[x.k])), r(v[x.k]), SCORES[M.score(x, v, bandOf(o.id, x))][0]]))]);
  };
})();
