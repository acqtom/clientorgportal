// What gets posted to each Discord or Slack channel. Written the way Discord formats text; sources.js turns it into Slack's. Every function here is pure: it takes a client's data and what the channel
// has already been told, and returns the message and the new memory. connections.js loads the data and does the posting.
const C = require('./web/calc.js'), M = require('./web/metrics.js');

const day = (d, o = { weekday: 'short', month: 'short', day: 'numeric' }) => new Intl.DateTimeFormat('en-US', { ...o, timeZone: 'UTC' }).format(new Date(d + 'T00:00:00Z'));
const clock = (t) => { const [h, m] = t.split(':'); return `${+h % 12 || 12}:${m} ${h < 12 ? 'AM' : 'PM'}`; };
const when = (d, t) => `${day(d)}${t ? ` at ${clock(t)} ET` : ''}`;
const usd = (n) => '$' + Number(n).toLocaleString('en-US', { maximumFractionDigits: 0 });
const safe = (s) => String(s || 'No name').replace(/\s+/g, ' ').replace(/([\\*_~`|>#[\]()<:@])/g, '\\$1'); // names come from booking forms: no formatting, links or tags
const s = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const upper = (x) => x[0].toUpperCase() + x.slice(1);
const KEEP = 14, RECENT = 4; // days a call is remembered, and days back a result is still news
const OFF = ['Cancelled', 'Rescheduled'];
const handed = (c) => !!c.handoff?.sent || !!c.checks?.cleared || Object.entries(c.checks || {}).some(([k, on]) => on && /:handoff$/i.test(k));

// Collects who gets tagged. Someone with no Discord or Slack ID on the Team page is named in bold instead.
function people(d) {
  const users = new Set(), id = (name) => d.team.find((p) => p.name === name)?.[d.app || 'discord'];
  return { users, name: (n) => `**${safe(n)}**`, tag: (n) => { const x = id(n); if (!x) return `**${safe(n)}**`; users.add(x); return `<@${x}>`; } };
}
const setters = (d) => d.team.filter((p) => p.role === 'setter');
const recall = (d, fn) => Object.fromEntries(d.calls.filter((c) => c.date >= C.addDays(d.today, -KEEP)).map((c) => [c.id, fn(c)]));

// A setter's numbers against their KPIs. Always today only, whatever dates are picked on Scorecards.
function progress(d, p) {
  const x = C.stats(d.sales.filter((c) => c.setter === p.name), d.today, d.today), goals = M.goalsFor(d.daily, p), e = Object.fromEntries(M.ENTRIES.map((k) => [k, d.entries[`${d.offer}|${p.name}|${d.today}|${k}`]]));
  return [['dials', 'dials', M.dials(e) || 0], ['answered', 'connections', e.answered || 0], ['booked', 'booked', x.booked], ['commission', 'commission', Math.round(x.cash * (p.rate || 0) / 100)]]
    .filter(([k]) => goals[k] > 0).map(([k, label, n]) => ({ k, n, goal: goals[k], hit: n >= goals[k], text: k === 'commission' ? `${usd(n)}/${usd(goals[k])} ${label}` : `${n}/${goals[k]} ${label}` }));
}
// A lone closer gets all the cash, including payments that match no booked call.
const sole = (list, cash) => (list.length === 1 ? [{ ...list[0], cash }] : list);
const month = (d) => d.today.slice(0, 8) + '01';
const race = (d, from = month(d), to = d.today) => M.race(setters(d).map((p) => p.name), d.sales, from, to, C.stats);

// #sales-ops: every change to the calendar, with what to do about it.
function ops(d, was) {
  const P = people(d), lines = [], added = [], now = { base: 1, calls: recall(d, (c) => [c.date, c.time || '', c.outcome || '', c.setter || '']) }, claimed = [];
  if (!was.base) return { state: now };
  const todo = (c, text) => (c.setter ? `${P.tag(c.setter)}, ${text}` : `No setter on this one: ${text}`);
  for (const c of d.calls) {
    const next = now.calls[c.id], old = was.calls?.[c.id]; if (!next) continue;
    const who = P.name(c.prospect), rep = c.closer ? ` with ${P.name(c.closer)}` : '', fresh = c.date >= C.addDays(d.today, -RECENT);
    // Someone took a call. Calls remembered before setters were don't count as news.
    if (c.setter && old?.[3] != null && c.setter !== old[3] && c.date >= d.today && (c.outcome || '') === old[2]) claimed.push([c, old[3]]);
    if (c.outcome && c.outcome !== old?.[2]) {
      if (!fresh || (!old && c.movedFrom && OFF.includes(c.outcome))) continue;
      const after = d.calls.find((x) => x.id === c.nextId);
      lines.push({
        Closed: () => `💰 ${who} **closed**${rep}${c.revenue ? ` for ${usd(c.revenue)}` : ''}.${c.setter ? ` Set by ${P.name(c.setter)}.` : ''}`,
        'No-Show': () => `👻 ${who} **no-showed** ${when(c.date, c.time)}${rep}. ${todo(c, 'call them now to rebook.')}`,
        Cancelled: () => `🚫 ${who} **cancelled** ${when(c.date, c.time)}${rep}. ${todo(c, 'reach out and get a new time.')}`,
        Rescheduled: () => (c.movedTo?.date ? `🔁 ${who} **moved** to ${when(c.movedTo.date, c.movedTo.time)}${rep}.` : `🔁 ${who} **wants a new time**${rep}. ${todo(c, 'get it on the calendar.')}`),
        '2nd Call': () => (after ? `📞 ${who} has a **2nd call** on ${when(after.date, after.time)}${rep}.` : `📞 ${who} wants a **2nd call**, with no time set. ${c.closer ? `${P.tag(c.closer)}, b` : 'B'}ook it before they go cold.`),
        'No Close': () => `➖ ${who} **didn’t close**${rep}.`,
        Disqualified: () => `⛔ ${who} was **disqualified**${rep}.`,
      }[c.outcome]?.());
    } else if (!c.outcome && c.date >= d.today) {
      if (!old) { if (!c.movedFrom) added.push(`📅 **New call:** ${who} · ${when(c.date, c.time)}${rep}${c.setter ? `, set by ${P.name(c.setter)}` : ', no setter yet'}`); }
      else if (old[0] !== next[0] || old[1] !== next[1]) lines.push(`🔁 ${who} **moved** to ${when(c.date, c.time)}${rep}.`);
    }
  }
  if (claimed.length > 6) { // the CRM can fill in a whole calendar at once
    const n = new Map(); for (const [c] of claimed) n.set(c.setter, (n.get(c.setter) || 0) + 1);
    lines.push(`🙋 **${claimed.length} calls now have a setter:** ${[...n].map(([p, x]) => `${P.name(p)} ${x}`).join(', ')}.`);
  } else for (const [c, from] of claimed) {
    const lost = ['No-Show', 'Cancelled'].includes(c.outcome) || (c.outcome === 'Rescheduled' && !c.movedTo?.date), why = { booked: 'booked it', spoke: 'spoke to this lead', dialled: 'has been dialling this lead' }[c.setBy];
    lines.push(`🙋 ${P.name(c.prospect)} (${when(c.date, c.time)}) is now ${P.tag(c.setter)}’s call${from ? `, not ${P.name(from)}’s` : ''}${why ? ` (${why})` : ''}.${lost ? ' It still needs a new time.' : ''}`);
  }
  const out = [...lines.filter(Boolean), ...(added.length > 10 ? [`📅 **${added.length} new calls** were added to the calendar.`] : added)]; // a calendar connected for the first time brings many at once
  return { state: now, text: out.join('\n'), users: [...P.users] };
}

// #wins: closes, and a setter hitting every KPI.
function wins(d, was) {
  const P = people(d), lines = [], closed = Object.keys(recall(d, (c) => c.outcome === 'Closed')).filter((id) => d.calls.find((c) => c.id === id).outcome === 'Closed');
  const hit = setters(d).map((p) => ({ p, list: progress(d, p) })).filter((x) => x.list.length && x.list.every((y) => y.hit)), told = was.day === d.today ? was.hit || [] : [];
  const now = { base: 1, closed, day: d.today, hit: [...new Set([...told, ...hit.map((x) => x.p.name)])] };
  if (!was.base) return { state: now };
  for (const c of d.calls.filter((x) => closed.includes(x.id) && !was.closed?.includes(x.id) && x.date >= C.addDays(d.today, -RECENT))) {
    lines.push(`💰 ${c.closer ? `${P.tag(c.closer)} closed ${P.name(c.prospect)}` : `${P.name(c.prospect)} closed`}${c.revenue ? ` for **${usd(c.revenue)}**` : ''}!${c.setter ? ` Set by ${P.tag(c.setter)}.` : ''}`);
  }
  if (lines.length) { const [a, b] = race(d); if (a?.s.cash > 0) lines.push(`🏁 ${P.name(a.p)} ${b && b.s.cash === a.s.cash ? 'is level for first' : `leads by ${usd(a.s.cash - (b?.s.cash || 0))}`} in the ${usd(M.PRIZE)} race.`); }
  for (const { p, list } of hit) if (!told.includes(p.name)) lines.push(`✅ ${P.tag(p.name)} hit **${list.length} of ${list.length} KPIs** today: ${list.map((x) => x.text).join(', ')}. 🔥`);
  return { state: now, text: lines.join('\n'), users: [...P.users] };
}

// #leaderboard-updates: a new leader as it happens, the table at 7 PM, and the winner on the 1st.
function board(d, was, ask) {
  const P = people(d), list = race(d), top = list[0]?.s.cash > 0 ? list[0].p : '', first = month(d), due = d.hour >= 19 && d.fresh !== false && was.day !== d.today, parts = [];
  const now = { base: 1, month: first, leader: top, day: due ? d.today : was.day || '' };
  const name = (x) => day(x, { month: 'long' }), left = C.span(d.today, C.addMonths(first, 1)) - 2, units = (x) => s(x.closes, 'unit');
  if (was.base && was.month !== first) { const from = C.addMonths(first, -1), [w] = race(d, from, C.addDays(first, -1)); if (w?.s.cash > 0) parts.push(`🏆 **${name(from)} winner:** ${P.tag(w.p)} with ${usd(w.s.cash)} collected. That’s the ${usd(M.PRIZE)}! Everyone starts from zero today.`); }
  else if (was.base && top && top !== was.leader) parts.push(was.leader ? `🔥 ${P.tag(top)} just took **first place** from ${P.name(was.leader)}, with ${usd(list[0].s.cash)} this month.` : `🔥 ${P.tag(top)} takes the early lead in the ${usd(M.PRIZE)} race, with ${usd(list[0].s.cash)}.`);
  if (ask || (was.base && due)) {
    const closers = sole(M.race(d.team.filter((p) => p.role === 'closer').map((p) => p.name), d.sales, first, d.today, C.stats, 'closer'), C.stats(d.sales, first, d.today).cash);
    parts.push([`🏆 **Setter leaderboard** · ${name(first)} · ${left ? `${s(left, 'day')} left` : 'last day'}`,
      ...list.map((x, i) => `${x.s.cash > 0 ? ['🥇', '🥈', '🥉'][i] || `${i + 1}.` : '▫️'} ${P.name(x.p)} · ${usd(x.s.cash)} · ${units(x.s)}`),
      top ? `First place on the last day wins **${usd(M.PRIZE)} cash**.` : `Nobody has cash in yet. The first one in leads the **${usd(M.PRIZE)}** race.`,
      ...(setters(d).length ? ['', '🎯 **Today’s KPIs**', ...setters(d).map((p) => { const k = progress(d, p), n = k.filter((x) => x.hit).length; return `${k.length && n === k.length ? '✅' : '▫️'} ${P.name(p.name)} · ${n} of ${k.length} · ${k.map((x) => x.text).join(', ')}`; })] : []),
      ...(closers.length ? ['', '🤝 **Closers this month**', ...closers.map((x) => `${P.name(x.p)} · ${usd(x.cash ?? x.s.cash)} · ${units(x.s)}`)] : [])].join('\n'));
  }
  return { state: now, text: parts.join('\n\n'), users: [...P.users] };
}

// #tomorrow-calendar, all day: each change to tomorrow as it happens, the team against its KPI every hour, and every setter on the half hour.
const OPEN = 9, SHUT = 23; // hours, Eastern. Outside them nothing is posted.
const TEAM = [['dials', 'dials'], ['answered', 'connections'], ['booked', 'booked'], ['shown', 'showed'], ['closes', 'closed'], ['cash', 'cash']];
// The team's numbers today against the KPIs set on Scorecards.
function teamProgress(d) {
  const x = C.stats(d.sales, d.today, d.today), sum = (k) => setters(d).reduce((n, p) => n + (d.entries[`${d.offer}|${p.name}|${d.today}|${k}`] || 0), 0);
  const n = { dials: sum('newDials') + sum('outDials'), answered: sum('answered'), booked: x.booked, shown: x.shown, closes: x.closes, cash: x.cash };
  return TEAM.filter(([k]) => d.teamGoals?.[k] > 0).map(([k, label]) => `${n[k] >= d.teamGoals[k] ? '✅ ' : ''}${k === 'cash' ? `${usd(n[k])}/${usd(d.teamGoals[k])}` : `${n[k]}/${d.teamGoals[k]}`} ${label}`);
}
const LEFT = { dials: (n) => s(n, 'more dial'), answered: (n) => s(n, 'more connection'), booked: (n) => s(n, 'more booking'), commission: (n) => `${usd(n)} more commission` };
function tomorrow(d, was, ask) {
  const next = C.addDays(d.today, 1), hour = (h) => `${d.today} ${h}`, awake = d.hour >= OPEN && d.hour < SHUT;
  if (!ask && was.base && !awake) return { state: was }; // what changes overnight is still news in the morning
  const P = people(d), on = d.calls.filter((c) => c.date === next && !OFF.includes(c.outcome)).sort((a, b) => (a.time || '99').localeCompare(b.time || '99')), want = M.confirmGoal(d.teamGoals, d.extra.target);
  const loose = on.filter((c) => !handed(c)), sure = on.length - loose.length, gap = want - on.length, done = !loose.length && gap <= 0; // gap: what is left to book even once every call is confirmed
  const score = `**${sure} of ${want} calls confirmed**`, at = (c) => (c.time ? clock(c.time) : 'no time set'), night = d.hour >= 17 ? 'tonight' : 'today';
  const now = { base: 1, next, calls: Object.fromEntries(on.map((c) => [c.id, handed(c) ? 1 : 0])), team: was.team || '', people: was.people || '', done: done ? next : '' };
  if (!ask && !was.base) return { state: now };

  const fresh = d.fresh !== false, team = ask || (fresh && was.team !== hour(d.hour)), each = ask || (fresh && was.people !== hour(d.hour) && (d.minute >= 30 || (d.hour > OPEN && was.people !== hour(d.hour - 1)))); // a setter check-in that was missed goes with the next team update
  const parts = [], news = [];
  if (was.next === next) {
    const added = on.filter((c) => !(c.id in was.calls)), gone = Object.keys(was.calls).filter((id) => !(id in now.calls)).map((id) => d.calls.find((c) => c.id === id)).filter(Boolean);
    if (added.length > 6) news.push(`🆕 **${added.length} more calls** are on for tomorrow.`);
    else for (const c of added) news.push(`🆕 ${P.name(c.prospect)} is on for tomorrow, ${at(c)}.${handed(c) ? ' Already confirmed.' : c.setter ? ` ${P.tag(c.setter)}, get them confirmed.` : ' No setter yet. Who’s confirming them?'}`);
    for (const c of on) if (c.id in was.calls && was.calls[c.id] !== now.calls[c.id]) news.push(handed(c) ? `✅ ${P.name(c.prospect)} is **confirmed** for ${at(c)}.${c.setter ? ` Nice one, ${P.name(c.setter)}.` : ''}` : `⚠️ ${P.name(c.prospect)}, ${at(c)}, is **unconfirmed** again.${c.setter ? ` ${P.tag(c.setter)}, reach back out.` : ''}`);
    for (const c of gone) news.push(`❌ ${P.name(c.prospect)} is **off tomorrow’s calendar**.${c.setter ? ` ${P.tag(c.setter)}, fill that spot.` : ' That spot needs filling.'}`);
  }
  if (news.length) parts.push([...news, ...(team && !(done && was.done === next) ? [] : [`Tomorrow: ${score}.${done ? ' That’s a full calendar. 🎉' : ''}`])].join('\n'));

  const kpis = setters(d).map((p) => ({ p, list: progress(d, p), mine: loose.filter((c) => c.setter === p.name) }));
  if (team) {
    now.team = hour(d.hour);
    if (ask || !done || was.done !== next) { // a full calendar is said once
      const by = new Map(); for (const c of loose) by.set(c.setter || '', [...(by.get(c.setter || '') || []), c]);
      const call = (c) => `${P.name(c.prospect)}${c.time ? ` (${clock(c.time)})` : ''}`, behind = kpis.map((x) => [x.p, x.list.find((y) => y.k === 'booked')]).filter(([, k]) => k && !k.hit), bare = by.get('')?.length || 0, today = teamProgress(d);
      const todo = [...[...by].map(([who, list]) => { const tried = who ? list.filter((c) => c.setBy === 'dialled').length : 0; return `${who ? `${P.tag(who)}, confirm` : 'No setter yet. Someone dial and confirm'} ${list.map(call).join(', ')} and send the handoff.${tried ? ` I know you’ve been dialling ${list.length > 1 ? 'them' : 'this one'}. Try again now, then text.` : ''}`; }),
        ...(gap > 0 ? behind.map(([p, k]) => `${P.tag(p.name)}, you’re at ${k.n} of ${k.goal} bookings today. ${upper(s(k.goal - k.n, 'more call'))} to go.`) : [])];
      parts.push([`📅 **Tomorrow, ${day(next)}:** ${score}`,
        `${s(on.length, 'call')} on the calendar: ${sure} confirmed, ${loose.length} unconfirmed${bare ? `, ${bare} of them with no setter` : ''}.`,
        done ? 'Every call is confirmed and the calendar is full. 🎉' : `Still to do ${night}: ${[loose.length && `confirm ${s(loose.length, 'call')}`, gap > 0 && `book and confirm ${gap}${loose.length ? ' more' : ` more ${gap === 1 ? 'call' : 'calls'}`}`].filter(Boolean).join(', then ')}.`,
        ...(today.length ? [`Team KPIs today: ${today.join(' · ')}`] : []),
        ...(on.length ? ['', ...on.map((c) => `${handed(c) ? '✅' : '⚠️'} ${c.time ? clock(c.time) : 'No time'} · ${P.name(c.prospect)}${c.closer ? ` with ${safe(c.closer)}` : ''}${handed(c) ? '' : ` · unconfirmed${c.setter ? ` · ${safe(c.setter)}` : ' · no setter'}`}`)] : []),
        ...(todo.length ? ['', '**What to do now**', ...todo.map((x) => `• ${x}`)] : [])].join('\n'));
    }
  }
  if (each) {
    now.people = hour(d.hour);
    const owes = kpis.filter((x) => x.mine.length || x.list.some((k) => !k.hit)), safeNow = kpis.filter((x) => !owes.includes(x) && x.list.length);
    if (owes.length) parts.push([`🎯 **Setter check-in${d.hour >= 20 ? ': finish this before you go to sleep' : ''}**`, ...owes.map(({ p, list, mine }) => {
      const left = list.filter((k) => !k.hit), jobs = [left.length && `${left.map((k) => LEFT[k.k](k.goal - k.n)).join(', ')} to hit your ${left.length === 1 ? 'last KPI' : 'KPIs'}`, mine.length && `confirm ${mine.map((c) => P.name(c.prospect)).join(', ')} for tomorrow`].filter(Boolean);
      return `${P.tag(p.name)}${list.length ? ` · ${list.length - left.length} of ${list.length} KPIs hit` : ''}\n↳ ${upper(jobs.join('. Then '))}.`;
    }), ...safeNow.map((x) => `✅ ${P.name(x.p.name)} · every KPI hit${done ? '' : `. Keep going: the team still needs ${s(Math.max(want - sure, loose.length), 'confirmed call')} for tomorrow`}.`)].join('\n'));
  }
  return { state: now, text: parts.join('\n\n'), users: [...P.users] };
}

// #eod-sales-overview, at 7 PM: what happened today, everyone's numbers, the month, and what to work on tomorrow.
const TIPS = { dials: 'get the dials in early', answered: 'call when people pick up, and redial no-answers', booked: 'ask for the booking in every conversation' };
const pct = (a, b) => (b ? `${Math.round(a / b * 100)}%` : '—');
function eod(d, was, ask) {
  const due = d.hour >= 19 && d.fresh !== false && was.day !== d.today, now = { base: 1, day: due ? d.today : was.day || '' };
  if (!ask && !(was.base && due)) return { state: now };
  const P = people(d), st = (role, name, from = d.today) => C.stats(role ? d.sales.filter((c) => c[role] === name) : d.sales, from, d.today), t = st(), mtd = st('', '', month(d));
  const open = d.calls.filter((c) => c.date === d.today && !c.outcome), later = open.filter((c) => c.time && +c.time.slice(0, 2) >= d.hour), unlogged = open.filter((c) => !later.includes(c));
  const loose = d.calls.filter((c) => c.date === C.addDays(d.today, 1) && !OFF.includes(c.outcome) && !handed(c)), off = t.cancelled + t.rescheduled;
  const reps = setters(d).map((p) => { const k = progress(d, p); return { p, k, x: st('setter', p.name), hit: k.filter((y) => y.hit).length }; });
  const closers = sole(d.team.filter((p) => p.role === 'closer').map((p) => ({ p, x: st('closer', p.name) })), t.cash);
  const pace = d.monthGoal > 0 ? M.pace(mtd.cash, d.monthGoal, d.today, C.daysInMonth(d.today)) : null, aov = mtd.deals ? mtd.worth / mtd.deals : 0;
  const some = (list) => list.slice(0, 8).map((c) => P.name(c.prospect)).join(', ') + (list.length > 8 ? ` and ${list.length - 8} more` : '');

  const focus = [];
  for (const { p, k } of reps) { // the KPI each setter was furthest from
    const worst = k.filter((y) => !y.hit && TIPS[y.k]).sort((a, b) => a.n / a.goal - b.n / b.goal)[0];
    if (worst) focus.push(`${P.tag(p.name)}, ${TIPS[worst.k]}. Today was ${worst.text}.`);
  }
  if (t.shown + t.noShow > 1 && t.shown / (t.shown + t.noShow) < 0.6) focus.push(`Show rate was ${pct(t.shown, t.shown + t.noShow)}. Confirm every call and send the pre-call material.`);
  if (t.shown > 1 && t.closes / t.shown < 0.25) focus.push(`Close rate was ${pct(t.closes, t.shown)}. Go over today’s recordings together.`);
  if (loose.length) focus.push(`Confirm ${s(loose.length, 'call')} for tomorrow: ${some(loose)}.`);
  for (const name of [...closers.map((x) => x.p.name), '']) {
    const mine = unlogged.filter((c) => (name ? c.closer === name : !closers.some((x) => x.p.name === c.closer)));
    if (mine.length) focus.push(`${name ? `${P.tag(name)}, log` : 'Log'} the result of ${s(mine.length, 'call')} from today: ${some(mine)}.`);
  }
  if (pace?.rest && !pace.on && pace.left) focus.push(`Collect ${usd(Math.ceil(pace.need))} a day to reach the monthly target${aov ? `. That’s about ${s(Math.ceil(pace.rest / aov), 'more sale')} in all` : ''}.`);

  const text = [`📊 **End of day sales overview · ${day(d.today, { weekday: 'long', month: 'short', day: 'numeric' })}**`,
    `💵 Cash collected: **${usd(t.cash)}**`,
    `🧾 AOV: **${t.deals ? `${usd(t.worth / t.deals)}** from ${s(t.deals, 'new sale')}` : '—**, no new sales'}`,
    `📅 Calls on the calendar: **${t.scheduled}**${off ? `, plus ${off} cancelled or moved` : ''}`,
    `🙋 Showed: **${t.shown}** · No-shows: **${t.noShow}**${unlogged.length ? ` · Not logged: **${unlogged.length}**` : ''}${later.length ? ` · Still to come tonight: **${later.length}**` : ''}`,
    `📈 Show rate: **${pct(t.shown, t.shown + t.noShow)}**`,
    `🤝 Close rate: **${pct(t.closes, t.shown)}** · Closed: **${t.closes}**`,
    ...(reps.length ? ['', '🎯 **Setters today**', ...reps.flatMap(({ p, k, x, hit }) => [
      `${!k.length ? '▫️' : hit === k.length ? '✅' : '❌'} ${P.name(p.name)}${k.length ? ` · ${hit === k.length ? `hit all ${k.length} KPIs` : `hit ${hit} of ${k.length} KPIs`}` : ''}`,
      [...k.map((y) => y.text), `${x.shown} showed`, `${pct(x.shown, x.shown + x.noShow)} show rate`, `${s(x.closes, 'unit')} closed`].join(' · ')])] : []),
    ...(closers.length ? ['', '💼 **Closers today**', ...closers.map(({ p, x, cash }) => `${P.name(p.name)} · ${s(x.scheduled, 'call')} · ${x.shown} showed · ${x.closes} closed · ${pct(x.closes, x.shown)} close rate · ${usd(cash ?? x.cash)}`)] : []),
    ...(pace ? ['', `🗓️ **${day(d.today, { month: 'long' })} target: ${usd(pace.cash)} of ${usd(pace.goal)}** (${Math.floor(pace.share)}%)`,
      !pace.rest ? '🎉 Target hit.' : pace.on ? `✅ On track${pace.short <= -1 ? `, ${usd(-pace.short)} ahead` : ''}.` : `⚠️ Off track, ${usd(pace.short)} behind where today should be.`,
      `Run rate: ${usd(pace.run)} a day, on pace for ${usd(pace.projected)}.`,
      ...(pace.rest ? [pace.left ? `Needed: ${usd(Math.ceil(pace.need))} a day for the next ${s(pace.left, 'day')}.` : `${usd(pace.rest)} short on the last day.`] : [])] : []),
    '', '🔦 **Focus for tomorrow**', ...(focus.length ? focus.map((x) => `• ${x}`) : ['• Nothing missed today. Do it again.'])].join('\n');
  return { state: now, text, users: [...P.users] };
}

const WRITERS = { eod, ops, wins, board, cal: tomorrow };
module.exports = Object.fromEntries(['discord', 'slack'].flatMap((app) => Object.entries(WRITERS).map(([k, fn]) => [app + k, fn])));
