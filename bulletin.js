// What gets posted to each Discord or Slack channel. Written the way Discord formats text; sources.js turns it into Slack's. Every function here is pure: it takes a client's data and what the channel
// has already been told, and returns the message and the new memory. connections.js loads the data and does the posting.
const C = require('./web/calc.js'), M = require('./web/metrics.js'), STEPS = require('./web/steps.js'), { person, starts } = require('./records.js'), { wall } = require('./common.js');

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
  const hand = (k) => d.entries[`${d.offer}|${p.name}|${d.today}|${k}Hand`]; // typed in on Scorecards, replacing what the calls say
  return [['dials', 'dials', M.dials(e) || 0], ['answered', 'connections', e.answered || 0], ['booked', 'booked', hand('booked') ?? x.booked], ['shown', 'shown', hand('shown') ?? x.shown], ['commission', 'commission', Math.round(hand('commission') ?? x.cash * (p.rate || 0) / 100)]]
    .filter(([k]) => goals[k] > 0).map(([k, label, n]) => ({ k, n, goal: goals[k], hit: n >= goals[k], text: k === 'commission' ? `${usd(n)}/${usd(goals[k])} ${label}` : `${n}/${goals[k]} ${label}` }));
}
// A lone closer gets all the cash, including payments that match no booked call.
const sole = (list, cash) => (list.length === 1 ? [{ ...list[0], cash }] : list);
const month = (d) => d.today.slice(0, 8) + '01';
// Touch-ups typed in on the Scorecards page, for the month that starts on from. A closer's are split by who set the call.
const fixes = (d, from, role) => Object.fromEntries(Object.entries(d.adjust?.[from.slice(0, 7)] || {}).filter(([k]) => k.startsWith(role + '|')).map(([k, v]) => [k.slice(role.length + 1), role === 'closer' ? { cash: (v.set || 0) + (v.own || 0), closes: v.closes || 0 } : v]));
const race = (d, from = month(d), to = d.today) => M.race(setters(d).map((p) => p.name), d.sales, from, to, C.stats, 'setter', fixes(d, from, 'setter'));

// ---------- reminders in #sales-ops ----------
// Each step on the Today checklist is reminded at the time its "when" says, in the prospect's own timezone, to whoever does it.
// Only unticked steps are reminded. One still unticked 30 minutes later gets a 🚨 follow-up. Assets and resources: one a day,
// never before 9 AM or after 9 PM their time. A finished handoff tags the closer to send their video straight away.
const PHONE_ZONES = [['1', 'America/New_York'], ['44', 'Europe/London'], ['61', 'Australia/Sydney'], ['64', 'Pacific/Auckland'], ['353', 'Europe/Dublin'], ['31', 'Europe/Amsterdam'], ['32', 'Europe/Brussels'], ['33', 'Europe/Paris'], ['34', 'Europe/Madrid'], ['351', 'Europe/Lisbon'], ['39', 'Europe/Rome'], ['41', 'Europe/Zurich'], ['45', 'Europe/Copenhagen'], ['46', 'Europe/Stockholm'], ['47', 'Europe/Oslo'], ['48', 'Europe/Warsaw'], ['49', 'Europe/Berlin'], ['27', 'Africa/Johannesburg'], ['234', 'Africa/Lagos'], ['971', 'Asia/Dubai'], ['966', 'Asia/Riyadh'], ['92', 'Asia/Karachi'], ['91', 'Asia/Kolkata'], ['65', 'Asia/Singapore'], ['60', 'Asia/Kuala_Lumpur'], ['63', 'Asia/Manila'], ['852', 'Asia/Hong_Kong'], ['81', 'Asia/Tokyo'], ['82', 'Asia/Seoul'], ['52', 'America/Mexico_City'], ['55', 'America/Sao_Paulo']].sort((a, b) => b[0].length - a[0].length);
const zoneOf = (c) => c.zone || (String(c.phone || '').trim().startsWith('+') && PHONE_ZONES.find(([p]) => String(c.phone).replace(/\D/g, '').startsWith(p))?.[1]) || 'America/New_York';
const localDay = (t, zone) => new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(t);
const localHour = (t, zone) => +new Intl.DateTimeFormat('en-GB', { timeZone: zone, hour: '2-digit', hourCycle: 'h23' }).format(t);
const localClock = (t, zone) => new Intl.DateTimeFormat('en-US', { timeZone: zone, hour: 'numeric', minute: '2-digit' }).format(t);
const MIN = 6e4, HOUR = 36e5, LATE = 30 * MIN, STALE = 90 * MIN;
const doneHandoff = (c) => !!c.handoff?.sent || Object.entries(c.checks || {}).some(([k, on]) => on && /^call:hand ?off$/i.test(k));
// When one step is due for one call, or null when it doesn't apply to this booking.
function dueAt(c, [who, label, when = ''], start, seen, zone, handedAt) {
  const w = when.toLowerCase(), quiet = (t) => { const h = localHour(t, zone); return h < 9 ? wall(`${localDay(t, zone)}T09:00:00`, zone) : h >= 21 ? wall(`${C.addDays(localDay(t, zone), 1)}T09:00:00`, zone) : t; };
  let m;
  if (who === 'call' && /hand ?off/i.test(label)) return { at: seen + LATE, late: Math.max(seen + LATE, start - 2 * HOUR) };
  if (who === 'call' && /confirm/i.test(label)) { const eve = wall(`${C.addDays(localDay(start, zone), -1)}T19:00:00`, zone); return { at: eve > seen ? eve : Math.max(seen, start - 2 * HOUR) }; }
  if (!w || /on the call/.test(w)) return who === 'closer' ? (handedAt ? { at: handedAt, now: true } : null) : { at: seen + 15 * MIN };
  if ((m = /(\d+)\s*(h|hours?|min|mins|minutes?)\s*before/.exec(w))) { const t = start - +m[1] * (m[2].startsWith('h') ? HOUR : MIN); return { at: Math.max(t, seen), urgent: t >= start - LATE }; }
  if ((m = /(\d+)\s*(h|hours?)\s*after/.exec(w))) return { at: quiet(seen + +m[1] * HOUR), asset: true };
  if ((m = /(\d{1,2})(?::(\d\d))?\s*(am|pm)\s*(day before|call day)/.exec(w))) {
    const h = (+m[1] % 12) + (m[3] === 'pm' ? 12 : 0), dayOf2 = m[4] === 'call day' ? localDay(start, zone) : C.addDays(localDay(start, zone), -1);
    const t = wall(`${dayOf2}T${String(h).padStart(2, '0')}:${m[2] || '00'}:00`, zone); return t < seen - 5 * MIN ? null : { at: quiet(t), asset: true };
  }
  return null;
}
function reminders(d, was, P, now, quiet) {
  const lines = [], told = { ...(was.rem || {}) }, seenAt = { ...(was.seenAt || {}) }, handedAt = { ...(was.handedAt || {}) }, keep = new Set();
  const live = d.calls.filter((c) => !c.outcome && c.date && c.time && c.date >= d.today && c.date <= C.addDays(d.today, 3));
  for (const c of live) {
    const start = wall(`${c.date}T${c.time}:00`); if (start <= now) continue;
    keep.add(c.id); seenAt[c.id] ||= now;
    const zone = zoneOf(c), seen = seenAt[c.id], name = P.name(c.prospect), callAt = when(c.date, c.time);
    if (doneHandoff(c) && !handedAt[c.id]) { handedAt[c.id] = now; if (!quiet) { const vid = (d.steps || []).find(([w, , x]) => w === 'closer' && (!x || /on the call/i.test(x))); if (vid && !STEPS.ticked(c, `closer:${vid[1]}`)) { lines.push(`🎬 Handoff done for ${name} (${callAt}). ${c.closer ? P.tag(c.closer) : 'Closer'}, send the **${safe(vid[1])}** in the GC now.`); told[`${c.id}|closer:${vid[1]}`] = 1; } } }
    const due = (d.steps || []).map((s) => ({ s, k: `${s[0]}:${s[1]}`, ...(dueAt(c, s, start, seen, zone, handedAt[c.id]) || { at: null }) })).filter((x) => x.at != null && x.at < start);
    const assets = new Set(); // one asset a day, in their timezone: the first one due that day wins
    for (const x of due.filter((y) => y.asset).sort((a, b) => a.at - b.at)) { const day = localDay(x.at, zone); if (assets.has(day)) x.at = null; else assets.add(day); }
    for (const x of due.filter((y) => y.at != null)) {
      if (STEPS.ticked(c, x.k)) continue;
      const id = `${c.id}|${x.k}`, stage = told[id] || 0, who = x.s[0] === 'closer' ? c.closer : c.setter, at = who ? P.tag(who) : x.s[0] === 'closer' ? 'No closer on this one' : 'No setter on this one';
      const late = x.late ?? x.at + LATE;
      if (stage < 1 && now >= x.at) { told[id] = 1; if (!quiet && now - x.at < STALE && !x.now) lines.push(`${x.urgent ? '🚨' : '⏰'} ${at} — **${safe(x.s[1])}** for ${name} (${callAt}). It’s ${localClock(now, zone)} their time.`); }
      else if (stage === 1 && now >= late) { told[id] = 2; if (!quiet && now - late < STALE) lines.push(`🚨 ${at} — **${safe(x.s[1])}** still isn’t done for ${name}. Their call is ${callAt}.`); }
    }
  }
  const mine = (k) => keep.has(k.split('|')[0]);
  return { lines, state: { rem: Object.fromEntries(Object.entries(told).filter(([k]) => mine(k))), seenAt: Object.fromEntries(Object.entries(seenAt).filter(([k]) => keep.has(k))), handedAt: Object.fromEntries(Object.entries(handedAt).filter(([k]) => keep.has(k))) } };
}

// #sales-ops: every change to the calendar, with what to do about it.
function ops(d, was) {
  const P = people(d), lines = [], added = [], now = { base: 1, calls: recall(d, (c) => [c.date, c.time || '', c.outcome || '', c.setter || '']) }, claimed = [];
  const moment = wall(`${d.today}T${String(d.hour).padStart(2, '0')}:${String(d.minute || 0).padStart(2, '0')}:00`), nudge = reminders(d, was, P, moment, !was.base || !was.rem);
  Object.assign(now, nudge.state);
  if (!was.base) return { state: now };
  const todo = (c, text) => (c.setter ? `${P.tag(c.setter)}, ${text}` : `No setter on this one: ${text}`);
  const lead = (c) => (c.setter ? ` This is ${P.tag(c.setter)}’s lead.` : '');
  // After a booking: how far the setter is from today's booked-calls KPI, when they have one.
  const kpi = (name) => { const p = setters(d).find((x) => x.name === name), k = p && progress(d, p).find((x) => x.k === 'booked'); return !k ? '' : k.hit ? ` ✅ That’s their booked KPI hit today (${k.n}/${k.goal}).` : ` ${s(k.goal - k.n, 'more booking')} to hit today’s KPI (${k.n}/${k.goal}).`; };
  // Booked again while their last call has only just begun: wait up to four hours to learn if it took place, so a moved call isn't called new.
  const clockNow = wall(`${d.today}T${String(d.hour).padStart(2, '0')}:${String(d.minute || 0).padStart(2, '0')}:00`);
  const unsure = (c) => d.calls.some((a) => { if (a.id === c.id || a.outcome || !a.date || !a.time || !person(a, c) || starts(a) >= starts(c)) return false; const at = wall(`${a.date}T${a.time}:00`); return at <= clockNow && clockNow < at + 4 * 36e5; });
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
        Rescheduled: () => (c.movedTo?.date ? `🔁 ${who} **rescheduled** to ${when(c.movedTo.date, c.movedTo.time)}${rep}.${lead(c)}` : `🔁 ${who} **wants a new time**${rep}. ${todo(c, 'get it on the calendar.')}`),
        '2nd Call': () => (after ? `📞 ${who} has a **2nd call** on ${when(after.date, after.time)}${rep}.` : `📞 ${who} wants a **2nd call**, with no time set. ${c.closer ? `${P.tag(c.closer)}, b` : 'B'}ook it before they go cold.`),
        'No Close': () => `➖ ${who} **didn’t close**${rep}.`,
        Disqualified: () => `⛔ ${who} was **disqualified**${rep}.`,
      }[c.outcome]?.());
    } else if (!c.outcome && c.date >= d.today) {
      if (!old) {
        const a = c.movedFrom && d.calls.find((x) => x.id === c.movedFrom);
        if (!c.movedFrom && unsure(c)) delete now.calls[c.id];
        else if (a?.outcome === 'No-Show') lines.push(`🔁 ${who} **rebooked** after a no-show: ${when(c.date, c.time)}${rep}.`);
        else if (!c.movedFrom) added.push(`${c.type === 'second' ? '📞' : '📅'} ${who} booked ${c.type === 'second' ? 'a **2nd call**' : 'a call'} for ${when(c.date, c.time)}${rep}. ${c.setter ? `Booked by ${P.tag(c.setter)}.${kpi(c.setter)}` : 'No setter yet.'}`);
      } else if (old[0] !== next[0] || old[1] !== next[1]) lines.push(`🔁 ${who} **rescheduled** to ${when(c.date, c.time)}${rep}.${lead(c)}`);
    }
  }
  if (claimed.length > 6) { // the CRM can fill in a whole calendar at once
    const n = new Map(); for (const [c] of claimed) n.set(c.setter, (n.get(c.setter) || 0) + 1);
    lines.push(`🙋 **${claimed.length} calls now have a setter:** ${[...n].map(([p, x]) => `${P.name(p)} ${x}`).join(', ')}.`);
  } else for (const [c, from] of claimed) {
    const lost = ['No-Show', 'Cancelled'].includes(c.outcome) || (c.outcome === 'Rescheduled' && !c.movedTo?.date), why = { booked: 'booked it', spoke: 'spoke to this lead', dialled: 'has been dialling this lead' }[c.setBy];
    lines.push(`🙋 ${P.name(c.prospect)} (${when(c.date, c.time)}) is now ${P.tag(c.setter)}’s call${from ? `, not ${P.name(from)}’s` : ''}${why ? ` (${why})` : ''}.${lost ? ' It still needs a new time.' : ''}`);
  }
  const out = [...lines.filter(Boolean), ...nudge.lines, ...(added.length > 10 ? [`📅 **${added.length} new calls** were added to the calendar.`] : added)]; // a calendar connected for the first time brings many at once
  return { state: now, text: out.join('\n'), users: [...P.users] };
}

// Commission so far this month, touch-ups included, for everyone with a commission % on the Team page.
// Setters earn their % of the cash on calls they set. A closer earns their % on calls a setter booked and 15% on calls they set
// themselves; a lone closer gets all the cash, so payments that match no booked call count at their %. The same sums as Scorecards.
const SELF_RATE = 15, STEP = 1000;
function commissions(d) {
  const first = month(d), raw = d.adjust?.[first.slice(0, 7)] || {}, closers = d.team.filter((p) => p.role === 'closer'), out = {};
  for (const x of race(d)) { const p = setters(d).find((y) => y.name === x.p); if (p?.rate) out['setter|' + p.name] = { name: p.name, pay: x.s.cash * p.rate / 100 }; }
  for (const p of closers.filter((y) => y.rate)) {
    const cash = (list) => C.stats(list, first, d.today).cash, mine = d.sales.filter((c) => c.closer === p.name), f = raw['closer|' + p.name] || {};
    const own = cash(mine.filter((c) => !c.setter || c.setter === c.closer)) + (f.own || 0), set = (closers.length === 1 ? cash(d.sales) : cash(mine)) - (own - (f.own || 0)) + (f.set || 0);
    out['closer|' + p.name] = { name: p.name, pay: set * p.rate / 100 + own * SELF_RATE / 100 };
  }
  return out;
}

// #wins: closes, a setter hitting every KPI, and every $1,000 of commission someone passes this month.
function wins(d, was) {
  const P = people(d), lines = [], closed = Object.keys(recall(d, (c) => c.outcome === 'Closed')).filter((id) => d.calls.find((c) => c.id === id).outcome === 'Closed');
  const hit = setters(d).map((p) => ({ p, list: progress(d, p) })).filter((x) => x.list.length && x.list.every((y) => y.hit)), told = was.day === d.today ? was.hit || [] : [];
  const pay = commissions(d), levels = Object.fromEntries(Object.entries(pay).map(([k, v]) => [k, Math.floor(v.pay / STEP)])), first = month(d);
  // The first look, and a new month, only remember where people are, so nobody is congratulated twice.
  const known = was.paid?.month === first ? was.paid.at : was.paid ? {} : null, at = { ...levels };
  if (known) for (const [k, n] of Object.entries(known)) at[k] = Math.max(n, levels[k] ?? 0);
  const now = { base: 1, closed, day: d.today, hit: [...new Set([...told, ...hit.map((x) => x.p.name)])], paid: { month: first, at } };
  if (!was.base) return { state: now };
  for (const c of d.calls.filter((x) => closed.includes(x.id) && !was.closed?.includes(x.id) && x.date >= C.addDays(d.today, -RECENT))) {
    lines.push(`💰 ${c.closer ? `${P.tag(c.closer)} closed ${P.name(c.prospect)}` : `${P.name(c.prospect)} closed`}${c.revenue ? ` for **${usd(c.revenue)}**` : ''}!${c.setter ? ` Set by ${P.tag(c.setter)}.` : ''}`);
  }
  if (lines.length) { const [a, b] = race(d); if (a?.s.cash > 0) lines.push(`🏁 ${P.name(a.p)} ${b && b.s.cash === a.s.cash ? 'is level for first' : `leads by ${usd(a.s.cash - (b?.s.cash || 0))}`} in the ${usd(M.PRIZE)} race.`); }
  for (const { p, list } of hit) if (!told.includes(p.name)) lines.push(`✅ ${P.tag(p.name)} hit **${list.length} of ${list.length} KPIs** today: ${list.map((x) => x.text).join(', ')}. 🔥`);
  if (known) for (const [k, n] of Object.entries(levels)) if (n > 0 && n > (known[k] ?? 0)) lines.push(`🎉 ${P.tag(pay[k].name)} just hit **${usd(n * STEP)} in commission** this month!`);
  return { state: now, text: lines.join('\n'), users: [...P.users] };
}

// #leaderboard-updates: a new leader as it happens, the table at 7 PM, and the winner on the 1st.
function board(d, was, ask) {
  const P = people(d), list = race(d), top = list[0]?.s.cash > 0 ? list[0].p : '', first = month(d), due = d.hour >= 19 && d.fresh !== false && was.day !== d.today, parts = [];
  const now = { base: 1, month: first, leader: top, day: due ? d.today : was.day || '' };
  const name = (x) => day(x, { month: 'long' }), left = C.span(d.today, C.addMonths(first, 1)) - 2;
  if (was.base && was.month !== first) { const from = C.addMonths(first, -1), [w] = race(d, from, C.addDays(first, -1)); if (w?.s.cash > 0) parts.push(`🏆 **${name(from)} winner:** ${P.tag(w.p)} with ${usd(w.s.cash)} collected. That’s the ${usd(M.PRIZE)}! Everyone starts from zero today.`); }
  // The leader's commission, when they have a commission %. Without one, their cash.
  const rate = setters(d).find((p) => p.name === top)?.rate, worth = top && (rate ? `${usd(list[0].s.cash * rate / 100)} in commission` : usd(list[0].s.cash));
  if (was.base && top && top !== was.leader) parts.push(was.leader ? `🔥 ${P.tag(top)} just took **first place** from ${P.name(was.leader)}, with ${worth} this month.` : `🔥 ${P.tag(top)} takes the early lead in the ${usd(M.PRIZE)} race, with ${worth}.`);
  if (ask || (was.base && due)) {
    // Commission, not cash: from each person's commission %. Someone with no % set shows their cash, so the table still reads.
    const pay = commissions(d), earned = (role, who, cash) => (pay[`${role}|${who}`] ? `${usd(pay[`${role}|${who}`].pay)} commission` : `${usd(cash)} collected`);
    const aim = (who) => { const goal = d.entries?.[`${d.offer}|${who}|goal|commission`], got = pay['closer|' + who]?.pay; return goal > 0 && got != null ? ` · ${Math.floor(got / goal * 100)}% of ${usd(goal)} goal` : ''; };
    const closers = sole(M.race(d.team.filter((p) => p.role === 'closer').map((p) => p.name), d.sales, first, d.today, C.stats, 'closer', fixes(d, first, 'closer')), C.stats(d.sales, first, d.today).cash + Object.values(fixes(d, first, 'closer')).reduce((n, v) => n + v.cash, 0));
    parts.push([`🏆 **Setter leaderboard** · ${name(first)} · ${left ? `${s(left, 'day')} left` : 'last day'}`,
      ...list.map((x, i) => `${x.s.cash > 0 ? ['🥇', '🥈', '🥉'][i] || `${i + 1}.` : '▫️'} ${P.name(x.p)} · ${earned('setter', x.p, x.s.cash)}`),
      top ? `First place on the last day wins **${usd(M.PRIZE)} cash**.` : `Nobody has cash in yet. The first one in leads the **${usd(M.PRIZE)}** race.`,
      ...(setters(d).length ? ['', '🎯 **Today’s KPIs**', ...setters(d).map((p) => { const k = progress(d, p), n = k.filter((x) => x.hit).length; return `${k.length && n === k.length ? '✅' : '▫️'} ${P.name(p.name)} · ${n} of ${k.length} · ${k.map((x) => x.text).join(', ')}`; })] : []),
      ...(closers.length ? ['', '🤝 **Closers this month**', ...closers.map((x) => `${P.name(x.p)} · ${earned('closer', x.p, x.cash ?? x.s.cash)}${aim(x.p)}`)] : [])].join('\n'));
  }
  return { state: now, text: parts.join('\n\n'), users: [...P.users] };
}

// #tomorrow-calendar, all day: one short reminder at a time, never a report. A change to tomorrow is said as it happens. Otherwise, every half hour
// one nudge goes to whoever is next: the team, the calls with no setter, then each setter with something left to do. Each turn is about one thing.
const OPEN = 9, SHUT = 23; // hours, Eastern. Outside them nothing is posted.
// The team's numbers today against the KPIs set on Scorecards: [done, goal, what to call them].
function teamProgress(d) {
  const x = C.stats(d.sales, d.today, d.today), sum = (k) => setters(d).reduce((n, p) => n + (d.entries[`${d.offer}|${p.name}|${d.today}|${k}`] || 0), 0);
  return [[x.booked, 'booked', 'calls booked'], [sum('newDials') + sum('outDials'), 'dials', 'dials'], [sum('answered'), 'answered', 'connections']].map(([n, k, label]) => [n, d.teamGoals?.[k] || 0, label]);
}
function tomorrow(d, was, ask) {
  const next = C.addDays(d.today, 1), slot = `${d.today} ${d.hour}${d.minute >= 30 ? 'b' : 'a'}`;
  if (!ask && was.base && (d.hour < OPEN || d.hour >= SHUT)) return { state: was }; // what changes overnight is still news in the morning
  const P = people(d), on = d.calls.filter((c) => c.date === next && !OFF.includes(c.outcome)).sort((a, b) => (a.time || '99').localeCompare(b.time || '99')), want = M.confirmGoal(d.teamGoals, d.extra.target);
  const loose = on.filter((c) => !handed(c)), sure = on.length - loose.length, short = want - sure, done = !loose.length && short <= 0, at = (c) => (c.time ? ` at ${clock(c.time)}` : ''), night = d.hour >= 20 ? ' before bed' : d.hour >= 17 ? ' tonight' : ' today', score = `${sure} of ${want} confirmed for tomorrow`;
  const now = { base: 1, next, calls: Object.fromEntries(on.map((c) => [c.id, handed(c) ? 1 : 0])), slot: was.slot || '', turn: was.turn || '', round: was.round || {}, done: done ? next : '' };
  const say = (text) => ({ state: now, text, users: [...P.users] });
  if (!ask && !was.base) return { state: now };

  if (!ask && was.next === next) {
    const added = on.filter((c) => !(c.id in was.calls)), flipped = on.filter((c) => c.id in was.calls && was.calls[c.id] !== now.calls[c.id]), yes = flipped.filter(handed), no = flipped.filter((c) => !handed(c)), gone = Object.keys(was.calls).filter((id) => !(id in now.calls)).map((id) => d.calls.find((c) => c.id === id)).filter(Boolean);
    const n = added.length + flipped.length + gone.length, end = done ? ' Tomorrow is locked in. 🎉' : ` ${score}.`;
    if (n > 2) return say(`📅 Tomorrow just changed: ${[[added, 'added'], [yes, 'confirmed'], [no, 'unconfirmed again'], [gone, 'dropped off']].filter(([l]) => l.length).map(([l, word]) => `${l.length} ${word}`).join(', ')}.${end}`);
    if (n) {
      return say([...added.map((c) => `🆕 ${P.name(c.prospect)} is on for tomorrow${at(c)}.${handed(c) ? '' : c.setter ? ` ${P.tag(c.setter)}, lock them in.` : ' Who’s confirming them?'}`), ...yes.map((c) => `✅ ${P.name(c.prospect)} is confirmed${at(c)}.${c.setter ? ` Nice one, ${P.name(c.setter)}.` : ''}`),
        ...no.map((c) => `⚠️ ${P.name(c.prospect)} is unconfirmed again.${c.setter ? ` ${P.tag(c.setter)}, reach back out.` : ''}`), ...gone.map((c) => `❌ ${P.name(c.prospect)} is off tomorrow’s calendar.${c.setter ? ` ${P.tag(c.setter)}, can you fill the spot?` : ' Who can fill the spot?'}`)].join('\n') + end);
    }
  }
  if (!ask && (was.slot === slot || d.fresh === false)) return say('');

  const list = [], bare = loose.filter((c) => !c.setter), kpi = teamProgress(d).filter(([n, goal]) => n < goal);
  const team = [short > 0 && `📅 ${score}. **${short} to go**${night}.`, loose.length && `👀 ${s(loose.length, 'call')} for tomorrow still ${loose.length === 1 ? 'isn’t' : 'aren’t'} confirmed. Let’s lock ${loose.length === 1 ? 'it' : 'them'} in${night}.`,
    short > 0 && want > on.length && `📞 We need ${s(want - on.length, 'more call')} on tomorrow’s calendar. Who’s booking the next one?`, ...kpi.map(([n, goal, label]) => `🎯 Team’s at ${n} of ${goal} ${label} today. ${goal - n} to go.`)].filter(Boolean);
  if (done && was.done !== next) team.unshift(`🎉 Tomorrow is locked in: ${sure} of ${want} confirmed. Great work.`);
  if (team.length) list.push(['*team', team]);
  if (bare.length) list.push(['*bare', bare.map((c) => `🙋 ${P.name(c.prospect)}${at(c)} tomorrow has no setter. Who’s calling them?`)]);
  for (const p of setters(d)) {
    const left = Object.fromEntries(progress(d, p).filter((k) => !k.hit).map((k) => [k.k, k])), mine = loose.filter((c) => c.setter === p.name), me = () => P.tag(p.name), to = (k) => left[k].goal - left[k].n;
    const todo = [...mine.map((c) => () => `${me()}, ${P.name(c.prospect)}${at(c)} tomorrow still isn’t confirmed. ${c.setBy === 'dialled' ? 'I know you’ve tried them. Give it one more go' : 'Give them a call'}${night}.`),
      left.booked && (() => `${me()}, you’re **${s(to('booked'), 'booking')}** off your KPI. Get ${to('booked') === 1 ? 'it' : 'them'} in${night}.`), left.dials && (() => `${me()}, **${s(to('dials'), 'more dial')}** to hit your KPI${night}.`), left.answered && (() => `${me()}, ${s(to('answered'), 'more connection')} to go. Try the no-answers again.`)].filter(Boolean);
    if (todo.length) list.push([p.name, todo]);
  }
  now.slot = slot; if (!list.length) return say('');
  const order = ['*team', '*bare', ...setters(d).map((p) => p.name)], from = order.indexOf(was.turn), [who, lines] = ask ? list[0] : list.find(([k]) => order.indexOf(k) > from) || list[0], round = now.round[who] || 0, line = lines[round % lines.length];
  if (!ask) Object.assign(now, { turn: who, round: { ...now.round, [who]: round + 1 } });
  return say(typeof line === 'function' ? line() : line);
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
  const pace = d.monthGoal > 0 ? M.pace(mtd.cash + (d.adjust?.[d.today.slice(0, 7)]?.['team|cash'] || 0), d.monthGoal, d.today, C.daysInMonth(d.today)) : null, aov = mtd.deals ? mtd.worth / mtd.deals : 0;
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
