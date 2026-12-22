// Daily Huddles: the day's numbers and feedback fill themselves in, and what's typed is saved per client and day.
(function () {
  const crew = (o) => o.team.filter((p) => p.role !== 'admin'); // admins aren't reps
  const A = window.App, C = window.Calc, H = window.Huddle;
  const { $, esc, usdShort, today, day, longDay, icon, db, put, callsFor, options, openDialog, render, clientPages, ACT, CHANGE } = A;
  const { page, cfg, setCfg, amount, handed, clock, byTime, goalsFor } = window.Client;
  const show = H.show, REASONS = ['Who', 'What', 'When', 'Why', 'Want'], LOOK = 7; // commitments carry over a weekend or a missed huddle, for up to a week
  const COMMIT = { setter: [['dials', 'Dials'], ['booked', 'Booked calls'], ['shown', 'Showed calls']], closer: [['shown', 'Showed calls'], ['closes', 'Closed calls'], ['cash', 'Cash ($)']] };
  let shown = null; // a day, or null for today

  // ---------- what's typed ----------
  // One record per box or row, so two people filling in different parts don't clash.
  const key = (o, d, f) => `${o.id}|${d}|${f}`, read = (o, d, f) => db.huddles[key(o, d, f)];
  const rowsOf = (o, d, f) => { const start = key(o, d, f + ':'); return Object.keys(db.huddles).filter((k) => k.startsWith(start)).map((k) => [+k.slice(start.length), db.huddles[k]]).sort((a, b) => a[0] - b[0]); };
  const before = (o, d, f) => { for (let i = 1; i <= LOOK; i++) { const v = read(o, C.addDays(d, -i), f); if (v) return v; } };
  CHANGE.hud = (v, d, el) => {
    const id = `${d.offer}|${d.day}|${d.f}`, next = { ...db.huddles }, all = { ...next[id] };
    let x = el.type === 'checkbox' ? el.checked : v.trim();
    if (d.kind === 'n' && x) { x = amount(x); if (x == null) { alert('Enter a number of 0 or more.'); return render(); } }
    // An emptied box goes back to what the portal writes by itself.
    if (x === '' || x === false || x === d.auto) delete all[d.p]; else all[d.p] = x;
    if (Object.keys(all).length) next[id] = all; else delete next[id];
    put('huddles', next); render();
  };
  const at = (o, d, f, p) => `data-change="hud" data-offer="${o.id}" data-day="${d}" data-f="${esc(f)}" data-p="${p}"`;
  const area = (o, d, f, p, label, auto = '', hint = '') => `<textarea class="auto" rows="1" ${at(o, d, f, p)} data-auto="${esc(auto)}" aria-label="${esc(label)}" placeholder="${esc(hint)}" maxlength="2000">${esc(read(o, d, f)?.[p] ?? auto)}</textarea>`;
  const text = (o, d, f, p, label, hint = '', type = 'text') => `<input class="in" type="${type}" ${at(o, d, f, p)} value="${esc(read(o, d, f)?.[p] ?? '')}" aria-label="${esc(label)}" placeholder="${esc(hint)}" maxlength="300">`;
  const who = (o, d, f, p, label, auto = '') => { const v = read(o, d, f)?.[p] ?? auto; return `<select class="in" ${at(o, d, f, p)} data-auto="${esc(auto)}" aria-label="${esc(label)}">${auto ? '' : '<option value="">Rep</option>'}${options([...new Set([...crew(o).map((x) => x.name), v].filter(Boolean))], v)}</select>`; };

  // ---------- KPIs ----------
  // A day's KPIs, until someone sets their own: any weekly targets saved earlier, shared over seven days.
  function base(o, role) {
    const own = cfg(o.id).daily?.[role]; if (own) return own;
    if (role === 'team') return { showRate: 60, closeRate: 25 };
    const w = cfg(o.id).targets[role] || {}, a = (n) => (n == null ? undefined : Math.ceil(n / 7)), dials = w.newDials == null && w.outDials == null ? undefined : (w.newDials || 0) + (w.outDials || 0);
    const all = role === 'setter' ? { dials: a(dials), connect: w.pickup, booked: a(w.bookings), showRate: w.showRate ?? 60 } : { scheduled: a(w.scheduled), shown: a(w.shown), showRate: w.showRate ?? 60, closes: a(w.deals), cash: a(w.cash) };
    return Object.fromEntries(Object.entries(all).filter(([, v]) => v != null));
  }
  // One person's KPIs. A setter's own goals, shown on Scorecards, come before the ones for every setter.
  function kpis(o, p) {
    const all = base(o, p.role); if (p.role !== 'setter' || (!p.goals && cfg(o.id).daily?.setter)) return all;
    const { dials, answered, booked, commission } = goalsFor(o, p), connect = dials && answered != null ? Math.round(answered / dials * 1000) / 10 : undefined;
    return Object.fromEntries(Object.entries({ ...all, dials, connect, booked, commission }).filter(([, n]) => n != null));
  }
  const committed = (o, p, d) => { const c = before(o, d, 'commit:' + p.name) || {}; return Object.fromEntries(COMMIT[p.role].filter(([k]) => c[k] != null).map(([k]) => [k, c[k]])); };
  ACT.daily = (d) => {
    const o = db.clients.find((x) => x.id === d.offer), part = (role, title) => `<h3 class="wide">${title}</h3>${H.METRICS[role].filter((x) => x.k !== 'perClose').map((x) => `<label>${x.label}${x.fmt === 'n' ? '' : ` (${x.fmt})`}<input name="${role}.${x.k}" inputmode="decimal" value="${base(o, role)[x.k] ?? ''}"></label>`).join('')}`;
    openDialog('Daily KPIs', `<p class="mute wide">What one person should hit in a day. A setter’s own KPIs on Scorecards come first. Leave a box empty for no KPI. A number someone commits to in a huddle replaces theirs for the next day.</p>${part('setter', 'Each setter')}${part('closer', 'Each closer')}${part('team', 'Whole team')}`, (f) => {
      const next = { setter: {}, closer: {}, team: {} };
      for (const [k, v] of f) { if (!v.trim()) continue; const n = amount(v), [role, x] = k.split('.'); if (n == null) return 'KPIs must be numbers of 0 or more.'; next[role][x] = n; }
      if (!setCfg(o.id, { daily: next })) return 'Not saved.';
    });
  };

  // ---------- the day ----------
  const FIELDS = ['newDials', 'outDials', 'answered', 'bookings', 'leads', 'fast'];
  function study(o, p, calls, d) {
    const mine = calls.filter((c) => c[p.role] === p.name), numbers = (x) => Object.fromEntries(FIELDS.map((k) => [k, db.entries[`${o.id}|${p.name}|${x}|${k}`]]).filter((e) => e[1] != null));
    const on = (x) => { const s = C.stats(mine, x, x); return [s, H.values(p.role, s, p.role === 'setter' ? numbers(x) : {}, p.rate || 0)]; }, worked = (v) => (p.role === 'setter' ? v.dials > 0 || v.booked > 0 : v.scheduled > 0);
    const [stats, v] = on(d), past = Array.from({ length: 30 }, (_, i) => on(C.addDays(d, -1 - i))[1]).filter(worked), said = committed(o, p, d);
    const list = H.rows(p.role, v, { ...kpis(o, p), ...said }, past);
    return { ...p, list, said, verdict: H.verdict(list), score: H.score(list), back: H.feedback(p.role, list, stats), calls: mine.filter((c) => c.date === d).sort(byTime) };
  }
  const HIT = { yes: ['ok', 'Hit KPIs'], no: ['bad', 'Missed KPIs'], wait: ['', 'Numbers missing'], none: ['grey', 'No KPI to judge'] };
  const tag = (v) => `<span class="tag ${HIT[v][0]}">${HIT[v][1]}</span>`, tone = (x) => (x.hit == null ? '' : x.hit ? 'pos' : 'neg');
  const usual = (x) => (x.goal != null ? `KPI ${show(x.goal, x.fmt)}` : x.avg != null ? `Usually ${show(x.avg, x.fmt)}` : 'No KPI');
  const head = (n, title, note) => `<div class="hudhead"><span>${n}</span><h2>${title}</h2><p class="mute">${note}</p></div>`;
  const card = (title, note, body, cls = '') => `<section class="card pad mb ${cls}"><h3 class="hudcard">${title}${note ? `<span class="mute">${note}</span>` : ''}</h3>${body}</section>`;
  const table = (heads, rows) => `<div class="scroll"><table class="hud"><thead><tr>${heads.map((x) => `<th>${x}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table></div>`;

  function repCard(o, d, r) {
    const line = (label, list, empty) => `<div><b>${label}</b>${list.length ? `<ul>${list.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : `<p class="mute">${empty}</p>`}</div>`;
    return `<section class="card pad rep"><div class="row"><h3 class="hudcard">${esc(r.name)}<span class="mute">${r.role === 'setter' ? 'Setter' : 'Closer'}</span></h3>${tag(r.verdict)}</div>
      <div class="nums">${r.list.map((x) => `<div><p class="mute">${x.label}</p><b class="num ${tone(x)}">${show(x.value, x.fmt)}</b><p class="mute num">${x.goal != null ? `KPI ${show(x.goal, x.fmt)}` : 'No KPI'}</p></div>`).join('')}</div>
      <div class="said">${line('What went well', r.back.well, 'Nothing above KPI.')}${line('What needs work', r.back.bad, 'Nothing below KPI.')}</div>
      ${r.role === 'closer' && r.calls.length ? `<div class="callsof"><b>Calls</b>${r.calls.map((c) => `<p><span class="num mute">${clock(c.time)}</span> ${esc(c.prospect)} <span class="tag ${c.outcome === 'Closed' ? 'ok' : c.outcome ? 'grey' : ''}">${c.outcome || 'Not logged'}</span>${c.summary ? `<small>${esc(c.summary)}</small>` : ''}</p>`).join('')}</div>` : ''}
      <label class="note">Your feedback${area(o, d, 'note:' + r.name, 'text', `Feedback for ${r.name}`, '', 'Add anything the numbers don’t show')}</label></section>`;
  }

  clientPages.huddles = (o) => {
    const t = today(), d = shown || t, next = C.addDays(d, 1), calls = callsFor(o.id), s = C.stats(calls, d, d), team = crew(o).sort((a, b) => (a.role === 'closer') - (b.role === 'closer')).map((p) => study(o, p, calls, d));
    const past = Array.from({ length: 30 }, (_, i) => C.addDays(d, -1 - i)).map((x) => C.stats(calls, x, x)).filter((x) => x.scheduled > 0).map((x) => H.values('team', x, {}, 0)), all = H.rows('team', H.values('team', s, {}, 0), base(o, 'team'), past), T = Object.fromEntries(all.map((x) => [x.k, x])), setters = team.filter((r) => r.role === 'setter'), closers = team.filter((r) => r.role === 'closer');
    const sum = (list, k) => { const got = list.map((r) => r.list.find((x) => x.k === k).value).filter((n) => n != null); return got.length ? got.reduce((a, n) => a + n, 0) : null; };
    const dials = sum(setters, 'dials'), picked = setters.reduce((n, r) => n + (db.entries[`${o.id}|${r.name}|${d}|answered`] || 0), 0), unlogged = calls.filter((c) => c.date === d && !c.outcome).length;
    const nameOr = (name, fall) => (crew(o).some((p) => p.name === name) ? name : fall), worst = [...team].filter((r) => r.score != null).sort((a, b) => a.score - b.score);

    // 1. Intro
    const wins = team.flatMap((r) => [...(r.role === 'closer' ? r.calls.filter((c) => c.outcome === 'Closed').map((c) => [r.name, `Closed ${c.prospect}${c.revenue ? ` for ${show(c.revenue, '$')}` : ''}`]) : []), ...r.list.filter((x) => x.best && ['dials', 'booked', 'closes', 'cash'].includes(x.k)).map((x) => [r.name, `Best day in the last 30 for ${x.label.toLowerCase()}: ${show(x.value, x.fmt)}`]), ...(r.verdict === 'yes' ? [[r.name, 'Hit every KPI']] : [])]);
    const extra = rowsOf(o, d, 'win'), newRow = (list) => (list.at(-1)?.[0] ?? -1) + 1;
    const hidden = read(o, d, 'winhide')?.list || [], shownWins = wins.filter(([n, w]) => !hidden.includes(`${n}|${w}`)), drop = (attrs, label) => `<button class="quiet x" ${attrs} aria-label="${esc(label)}" title="Remove">${icon('x')}</button>`;
    const intro = `${head(1, 'Intro', 'Wins, shout-outs and anything new')}${card('Wins and shout-outs', '1–2 min', table(['Who', 'Win', ''], [...shownWins.map(([n, w]) => `<tr><td><b>${esc(n)}</b></td><td>${esc(w)}</td><td class="c">${drop(`data-act="hidewin" data-offer="${o.id}" data-day="${d}" data-k="${esc(`${n}|${w}`)}"`, `Remove the win for ${n}`)}</td></tr>`), ...[...extra.map((x) => x[0]), newRow(extra)].map((n, i, all) => `<tr><td>${who(o, d, 'win:' + n, 'who', 'Who')}</td><td>${text(o, d, 'win:' + n, 'text', 'Win', 'Add a win: great call, effort, personal best')}</td><td class="c">${i < all.length - 1 ? drop(`data-act="delwin" data-offer="${o.id}" data-day="${d}" data-k="${n}"`, 'Remove this win') : ''}</td></tr>`)]))}
      ${card('New systems, additions and notes', '', area(o, d, 'notes', 'text', 'Notes', '', 'Anything the team should know'))}`;

    // 2. The day
    const weakest = all.filter((x) => x.goal > 0 && x.value != null).sort((a, b) => a.value / a.goal - b.value / b.goal)[0], teamBack = H.feedback('team', all, s);
    const missed = team.flatMap((r) => r.list.filter((x) => x.hit === false).map((x) => [r, x])), hit = team.filter((r) => r.verdict === 'yes').length, judged = team.filter((r) => ['yes', 'no'].includes(r.verdict)).length;
    const story = [
      s.scheduled ? `${s.scheduled} ${s.scheduled === 1 ? 'call was' : 'calls were'} on the calendar and ${s.shown} showed${T.showRate.value == null ? '' : `, a ${show(T.showRate.value, '%')} show rate`}. ${s.closes || 'None'} closed, with ${show(s.cash, '$')} collected.` : `There were no calls on the calendar.${s.cash ? ` ${show(s.cash, '$')} was collected.` : ''}`,
      setters.length ? (dials == null ? 'No dials are recorded.' : `The setters made ${show(dials, 'n')} dials, reached ${show(picked, 'n')} people and booked ${show(sum(setters, 'booked') || 0, 'n')} calls.`) : '',
      judged ? `${hit} of ${judged} ${judged === 1 ? 'rep' : 'reps'} hit every KPI.` : '', teamBack.why ? `${teamBack.why} ${teamBack.fix}` : '',
    ].filter(Boolean);
    const rate = (x, text) => (x.value == null ? '—' : `<span class="${tone(x)}">${show(x.value, x.fmt)}</span> <span class="mute">${text}${x.goal == null ? '' : `, KPI ${show(x.goal, x.fmt)}`}</span>`), small = (l, v) => `<div><p class="mute">${l}</p><b class="num">${v}</b></div>`;
    const overall = [['scheduled', 'Calls on calendar', s.cancelled + s.rescheduled ? `<span class="mute">${s.cancelled + s.rescheduled} more cancelled or moved</span>` : '—'], ['shown', 'Calls shown', rate(T.showRate, 'show rate')], ['closes', 'Calls closed', rate(T.closeRate, 'close rate')], ['cash', 'CC (cash collected)', rate(T.perClose, 'per close')]];
    const focus = nameOr(read(o, d, 'focus')?.rep, nameOr(before(o, d, 'next')?.rep, worst[0]?.name || crew(o)[0]?.name || '')), R = team.find((r) => r.name === focus), picker = nameOr(before(o, d, 'next')?.rep, worst[0]?.name || crew(o)[0]?.name || '');
    const teamPick = read(o, d, 'team')?.k, TK = all.find((x) => x.k === teamPick) || weakest || T.showRate, steps = cfg(o.id).steps;
    const ticks = (r) => { const mine = steps.filter(([w]) => w === r.role), live = r.calls.filter((c) => !['Cancelled', 'Rescheduled'].includes(c.outcome)), want = mine.length * live.length; return want ? `${live.reduce((n, c) => n + mine.filter(([w, l]) => window.Client.ticked(c, `${w}:${l}`)).length, 0)} of ${want}` : '—'; };
    const lines = (list) => list.map((x) => '• ' + x).join('\n');
    const reflection = `${head(2, d === t ? 'Today’s reflection' : `${day(d, { weekday: 'long' })}’s reflection`, 'What everyone hit, and why')}
      ${unlogged ? `<p class="callout mb">${unlogged} ${unlogged === 1 ? 'call isn’t' : 'calls aren’t'} logged yet, so shows, closes and KPIs can still change. <a class="blue" href="#/offers/${o.id}/today">Log them on Today</a></p>` : ''}
      ${card('Overall', '', `${table(['', 'KPI', 'Actual', 'Rates'], overall.map(([k, l, r]) => `<tr><td><b>${l}</b></td><td class="num">${show(T[k].goal, T[k].fmt)}</td><td class="num"><b class="${tone(T[k])}">${show(T[k].value, T[k].fmt)}</b></td><td class="num">${r}</td></tr>`))}<div class="strip">${small('Dials', show(dials, 'n'))}${small('Connection rate', show(dials ? picked / dials * 100 : null, '%'))}${small('Calls booked', show(setters.length ? sum(setters, 'booked') : s.booked, 'n'))}${small('Commission', usdShort(Math.round(sum(team, 'commission') || 0)))}</div>`)}
      ${[['Setters', setters], ['Closers', closers]].map(([title, list]) => (list.length ? `<h3 class="hudsub">${title}</h3><div class="reps mb">${list.map((r) => repCard(o, d, r)).join('')}</div>` : '')).join('')}
      ${team.length ? '' : `<p class="empty">Nobody on the team yet. <a class="blue" href="#/offers/${o.id}/team">Add someone</a></p>`}
      ${team.length ? card('Team accountability', '', table(['Rep', 'KPI checklist', 'Call checklist', 'Hit KPIs?'], team.map((r) => `<tr><td><b>${esc(r.name)}</b></td><td><div class="marks">${r.list.filter((x) => x.goal != null).map((x) => `<span class="${tone(x) || 'mute'}">${x.hit == null ? '–' : x.hit ? '✓' : '✕'} ${x.label}</span>`).join('') || '<span class="mute">No KPIs set</span>'}</div></td><td class="num">${ticks(r)}</td><td>${tag(r.verdict)}</td></tr>`))) : ''}
      ${card('Missed KPIs: find the root cause', '4 min', missed.length ? table(['Rep', 'KPI missed', 'Why? (root cause)', 'Category', 'Fix or commitment for tomorrow'], missed.map(([r, x]) => { const f = `miss:${r.name}:${x.k}`; return `<tr><td><b>${esc(r.name)}</b></td><td>${x.label}<br><span class="num mute">${show(x.value, x.fmt)} of ${show(x.goal, x.fmt)}</span></td><td>${area(o, d, f, 'why', `Why ${r.name} missed ${x.label}`, '', 'Why?')}</td><td><select class="in" ${at(o, d, f, 'cat')} aria-label="Category for ${esc(r.name)}, ${x.label}"><option value="">Pick one</option>${options(REASONS, read(o, d, f)?.cat)}</select></td><td>${area(o, d, f, 'fix', `Fix for ${r.name}, ${x.label}`, '', 'Fix or commitment')}</td></tr>`; })) : `<p class="mute">${judged ? 'Nobody missed a KPI.' : 'No KPIs could be judged for this day.'}</p>`)}
      ${R ? card('Rep in focus', '5 min', `<div class="pickrep">${who(o, d, 'focus', 'rep', 'Rep in focus', picker)}${tag(R.verdict)}</div>${table(['Metric', d === t ? 'Today' : 'That day', 'Target', 'Usual day'], R.list.map((x) => `<tr><td>${x.label}</td><td class="num"><b class="${tone(x)}">${show(x.value, x.fmt)}</b></td><td class="num">${show(x.goal, x.fmt)}</td><td class="num mute">${show(x.avg, x.fmt)}</td></tr>`))}
        <div class="quad">${[['well', 'What went well', lines(R.back.well)], ['bad', 'What was bad', lines(R.back.bad)], ['why', 'Why it happened', R.back.why], ['fix', 'How we fix it', R.back.fix]].map(([p, l, auto]) => `<label>${l}${area(o, d, 'focus:' + focus, p, l, auto, p === 'fix' ? '1–2 actions, each with an owner and a deadline' : '')}</label>`).join('')}</div><label class="check">Check back on ${text(o, d, 'focus:' + focus, 'check', 'Check back on', '', 'date')}</label>`) : ''}
      ${card('Team KPI in focus', '', `<div class="teamkpi"><div><select class="in" ${at(o, d, 'team', 'k')} data-auto="${(weakest || T.showRate).k}" aria-label="Team KPI in focus">${all.filter((x) => x.k !== 'perClose').map((x) => `<option value="${x.k}" ${x === TK ? 'selected' : ''}>${x.label}</option>`).join('')}</select><p class="big num ${tone(TK)}">${show(TK.value, TK.fmt)}</p><p class="mute num">${usual(TK)}</p></div><label>What to do${area(o, d, 'todo:' + TK.k, 'text', 'What to do', before(o, d, 'todo:' + TK.k)?.text || H.STAGES[TK.k][1])}</label></div>`)}`;

    // 3. Tomorrow
    const ahead = calls.filter((c) => c.date === next && !['Cancelled', 'Rescheduled'].includes(c.outcome)), bare = ahead.filter((c) => !c.outcome && !handed(c) && !c.checks?.cleared), per = closers.map((r) => [r.name, ahead.filter((c) => c.closer === r.name).length]).filter((x) => x[1]);
    const blocks = rowsOf(o, d, 'block'), open = Array.from({ length: 14 }, (_, i) => C.addDays(d, -1 - i)).flatMap((x) => rowsOf(o, x, 'block').filter(([, b]) => !b.done && b.what).map(([n]) => [x, n])), nextAuto = worst.find((r) => r.name !== focus)?.name || crew(o).find((p) => p.name !== focus)?.name || focus;
    const blockRow = ([x, n]) => { const f = 'block:' + n, done = read(o, x, f)?.done; return `<tr><td>${who(o, x, f, 'rep', 'Rep')}${x === d ? '' : `<small class="mute">From ${day(x)}</small>`}</td><td>${text(o, x, f, 'what', 'Blocker', 'What’s in the way?')}</td><td>${text(o, x, f, 'plan', 'What I’ll do', 'What I’ll do')}</td><td>${text(o, x, f, 'by', 'By when', '', 'date')}</td><td class="c"><input type="checkbox" ${at(o, x, f, 'done')} ${done ? 'checked' : ''} aria-label="Done"></td></tr>`; };
    const tomorrow = `${head(3, d === t ? 'Tomorrow’s preparation' : `Preparation for ${day(next, { weekday: 'long' })}`, day(next, longDay))}
      ${card('On the calendar', '', `<div class="strip flat">${small('Calls', ahead.length)}${small('Unconfirmed', `<span class="${bare.length ? 'neg' : ''}">${bare.length}</span>`)}${per.map(([n, c]) => small(esc(n), c)).join('')}</div>${bare.length ? `<p class="mute gapt">No handoff yet: ${bare.sort(byTime).slice(0, 12).map((c) => `${esc(c.prospect)}${c.time ? ' at ' + clock(c.time) : ''}`).join(', ')}${bare.length > 12 ? ` and ${bare.length - 12} more` : ''}.</p>` : ''}`)}
      ${team.length ? card('Commitments', '2 min', `<p class="mute">Each rep’s number for the next day. It becomes their KPI. The grey numbers are their KPI if you leave it empty.</p>${table(['Rep', 'Target numbers', 'What to do'], team.map((r) => { const f = 'commit:' + r.name, b = kpis(o, r); return `<tr><td><b>${esc(r.name)}</b></td><td><div class="targets">${COMMIT[r.role].map(([k, l]) => `<label>${l}<input class="in num" inputmode="decimal" ${at(o, d, f, k)} data-kind="n" value="${read(o, d, f)?.[k] ?? ''}" placeholder="${b[k] ?? '—'}"></label>`).join('')}</div></td><td>${area(o, d, f, 'todo', `What ${r.name} will do`, r.back.fix, 'What to do')}</td></tr>`; }))}<label class="check">Next rep in focus ${who(o, d, 'next', 'rep', 'Next rep in focus', nextAuto)}</label>`) : ''}
      ${card('Blockers I can remove', '2 min', `<p class="mute">“Is there anything stopping you hitting your numbers that I can fix today?” Blockers that aren’t done carry over for two weeks.</p>${table(['Rep', 'Blocker', 'What I’ll do', 'By when', 'Done?'], [...open, ...blocks.map(([n]) => [d, n]), [d, newRow(blocks)]].map(blockRow))}`)}`;

    page(`<h1 class="title">Daily Huddles</h1><div class="row head bar"><div class="tools"><button class="arrow box1" data-act="hudday" data-n="-1" aria-label="Previous day">${icon('left')}</button><button class="dayname" data-act="hudday" data-n="0" title="Back to today">${d === t ? 'Today' : day(d, longDay)}</button><button class="arrow box1" data-act="hudday" data-n="1" aria-label="Next day" ${d >= t ? 'disabled' : ''}>${icon('right')}</button></div><button class="pill line" data-act="daily" data-offer="${o.id}">Edit KPIs</button></div>${intro}${reflection}${tomorrow}`);
  };
  // A win the portal found can be taken off for that day; a typed one is deleted.
  ACT.hidewin = (d) => { const id = `${d.offer}|${d.day}|winhide`, list = db.huddles[id]?.list || []; put('huddles', { ...db.huddles, [id]: { list: [...new Set([...list, d.k])] } }); render(); };
  ACT.delwin = (d) => { const next = { ...db.huddles }; delete next[`${d.offer}|${d.day}|win:${d.k}`]; put('huddles', next); render(); };
  ACT.hudday = (d) => { const to = +d.n ? C.addDays(shown || today(), +d.n) : today(); shown = to >= today() ? null : to; render(); };
})();
