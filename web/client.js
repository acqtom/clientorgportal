// Every page inside a client except Scorecards and Funnel metrics, which are in funnel.js.
(function () {
  const A = window.App, C = window.Calc, M = window.Metrics;
  const { $, $$, esc, num, usd, usdShort, pct, money, today, day, rangeText, longDay, icon, badge, db, put, newId, callsFor, sales, ready, bring, sync, dayKey, rangeTools, options, openDialog, dialog, lineChart, barChart, spread, render, clientPages, ACT, CHANGE, FORMS } = A;
  const page = (html) => { $('.page').innerHTML = html; };
  const clientOf = (id) => db.clients.find((o) => o.id === id);
  const names = (o, role) => o.team.filter((p) => p.role === role).map((p) => p.name);
  const clock = (t) => { if (!t) return '—'; const [h, m] = t.split(':'); return `${+h % 12 || 12}:${m} ${h < 12 ? 'AM' : 'PM'}`; };
  const byTime = (a, b) => (a.date + (a.time || '99')).localeCompare(b.date + (b.time || '99'));
  const amount = (v) => { const n = Number(String(v).replace(/[$,%\s]/g, '')); return Number.isFinite(n) && n >= 0 ? n : null; };
  const safeUrl = (v) => { try { const u = new URL(v); return /^https?:$/.test(u.protocol) ? u.href : ''; } catch { return ''; } };
  const lines = (v) => [...new Set(String(v).split('\n').map((x) => x.trim()).filter(Boolean))];
  const none = '<em class="mute">Not filled in yet</em>';
  const saveCall = (next) => put('calls', db.calls.map((c) => (c.id === next.id ? next : c)));
  async function copy(text, el) {
    try { await navigator.clipboard.writeText(text); const was = el.textContent; el.textContent = 'Copied'; setTimeout(() => { el.textContent = was; }, 1200); } catch { prompt('Copy this:', text); }
  }
  function download(name, rows) {
    // Text starting with = or @ would run as a formula in a spreadsheet.
    const cell = (v) => { let s = String(v ?? ''); if (/^[=@\t]/.test(s) || (/^[+-]/.test(s) && !/^[+-][\d\s().-]*$/.test(s))) s = "'" + s; return `"${s.replace(/"/g, '""')}"`; };
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['\ufeff' + rows.map((r) => r.map(cell).join(',')).join('\r\n')], { type: 'text/csv' }));
    a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  // ---------- countries ----------
  // Phone codes of the countries a lead can qualify from. Any other country is never shown.
  const QUALIFIED = { 1: 'USA and Canada', 61: 'Australia', 64: 'New Zealand', 44: 'United Kingdom', 353: 'Ireland', 355: 'Albania', 376: 'Andorra', 43: 'Austria', 32: 'Belgium', 387: 'Bosnia and Herzegovina', 359: 'Bulgaria', 385: 'Croatia', 357: 'Cyprus', 420: 'Czechia', 45: 'Denmark', 372: 'Estonia', 358: 'Finland', 33: 'France', 49: 'Germany', 350: 'Gibraltar', 30: 'Greece', 36: 'Hungary', 354: 'Iceland', 39: 'Italy', 383: 'Kosovo', 371: 'Latvia', 423: 'Liechtenstein', 370: 'Lithuania', 352: 'Luxembourg', 356: 'Malta', 373: 'Moldova', 377: 'Monaco', 382: 'Montenegro', 31: 'Netherlands', 389: 'North Macedonia', 47: 'Norway', 48: 'Poland', 351: 'Portugal', 40: 'Romania', 378: 'San Marino', 381: 'Serbia', 421: 'Slovakia', 386: 'Slovenia', 34: 'Spain', 46: 'Sweden', 41: 'Switzerland', 380: 'Ukraine' };
  const OTHERS = { 973: 'Bahrain', 375: 'Belarus', 55: 'Brazil', 852: 'Hong Kong', 91: 'India', 972: 'Israel', 81: 'Japan', 965: 'Kuwait', 60: 'Malaysia', 52: 'Mexico', 968: 'Oman', 63: 'Philippines', 974: 'Qatar', 7: 'Russia and Kazakhstan', 966: 'Saudi Arabia', 65: 'Singapore', 27: 'South Africa', 82: 'South Korea', 90: 'Turkey', 971: 'United Arab Emirates' };
  // These share +1 with the USA and Canada: the Caribbean, Bermuda and the Dominican Republic.
  const NOT_US = /^1(242|246|264|268|284|345|441|473|649|658|664|721|758|767|784|809|829|849|868|869|876)/;
  // True, false, or null when the number doesn't say which country it is.
  const qualifies = (phone, codes) => {
    const raw = String(phone || '').trim(), n = raw.replace(/\D/g, '').replace(/^00/, ''); if (n.length < 7) return null;
    const full = /^(\+|00)/.test(raw) ? n : n.length === 10 && /^[2-9]/.test(n) ? '1' + n : n.length === 11 && n[0] === '1' ? n : null; if (!full) return null;
    return !NOT_US.test(full) && codes.some((c) => full.startsWith(c));
  };

  // ---------- per-client settings ----------
  const DEFAULT = {
    // The checklist on Today, in order: who does it, the step, and when.
    steps: window.Steps.STEPS,
    countries: Object.keys(QUALIFIED),
    targets: {}, bands: {}, assets: {}, hub: {}, bnpl: '',
    questions: window.QUESTIONS,
    pay: {
      Whop: { full: 2.7, alt: 27.7, rows: Array.from({ length: 11 }, (_, i) => ({ keep: 1000 + i * 500, full: '', alt: '' })) },
      Stripe: { full: 2.9, alt: null, rows: [] }, Commas: { full: 0, alt: null, rows: [] },
    },
  };
  // A checklist edited before steps had an order is kept as it was: setter, closer, then call.
  const cfg = (id) => { const own = db.settings[id]; return { ...structuredClone(DEFAULT), ...own, steps: structuredClone(window.Steps.stepsOf(own)) }; };
  // Steps that were renamed keep the ticks they had under the old name.
  const { ticked } = window.Steps;
  const setCfg = (id, change) => put('settings', { ...db.settings, [id]: { ...db.settings[id], ...change } });

  // ---------- add a client ----------
  ACT.addclient = () => openDialog('Add a client', `
    <label class="wide">Client name<input name="name" autofocus maxlength="60"></label>
    <label class="wide">Closers<input name="closer" placeholder="Names, separated by commas"></label>
    <label class="wide">Setters<input name="setter" placeholder="Names, separated by commas"></label>`, (f) => {
    const name = f.get('name').trim(), people = (role) => f.get(role).split(',').map((n) => n.trim()).filter(Boolean).map((n) => ({ name: n, role }));
    if (!name) return 'Give the client a name.';
    if (db.clients.some((o) => o.name.toLowerCase() === name.toLowerCase())) return 'You already have a client with that name.';
    const team = [...people('closer'), ...people('setter')], problem = teamProblem(team);
    if (problem) return problem;
    const base = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'client';
    let id = base, n = 2;
    while (clientOf(id)) id = `${base}-${n++}`;
    if (!put('clients', [...db.clients, { id, name, team }])) return 'Not saved.';
    location.hash = `#/offers/${id}/today`;
  }, '', 'Add client');
  const teamProblem = (team) => {
    const all = team.map((p) => p.name.toLowerCase());
    if (all.some((n) => n.includes('|'))) return 'Names can’t contain the | character.';
    return new Set(all).size < all.length ? 'Two people have the same name. Add a last initial to tell them apart.' : '';
  };

  // ---------- call form ----------
  // One record per call: it starts with no outcome, and logging it fills the outcome in.
  function callForm(offerId, id, preset = {}) {
    const o = clientOf(offerId), old = db.calls.find((x) => x.id === id), adding = preset.adding;
    const c = old || { date: preset.date || today(), time: '', type: 'first', closer: names(o, 'closer')[0] || '', setter: names(o, 'setter')[0] || '', funnel: 'VSL', prospect: '', email: '', phone: '', outcome: null, plan: 'full', revenue: 0, payments: [] };
    const atCall = c.payments.find((p) => p.atCall), auto = ready(offerId);
    const who = (role) => { const list = names(o, role); if (c[role] && !list.includes(c[role])) list.push(c[role]); return `<option value="">${role === 'setter' ? 'Nobody: the closer self-set it' : 'Nobody'}</option>${options(list, c[role])}`; };
    const pick = (list, v) => list.map(([k, l]) => `<option value="${k}" ${k === v ? 'selected' : ''}>${l}</option>`).join('');
    const tape = safeUrl(c.recording || '');
    openDialog(adding ? 'Add a call' : old ? (old.outcome ? 'Edit call' : `Log call with ${old.prospect}`) : 'Log a call', `${c.auto || tape ? `<p class="mute wide">${c.auto ? `${c.auto === 'Missed' ? 'Marked as a no-show automatically.' : 'Logged automatically from the recording.'} ${esc(c.summary || '')} Saving marks it as checked. ` : ''}${tape ? `<a class="blue" href="${esc(tape)}" target="_blank" rel="noopener">Open the recording</a>` : ''}</p>` : ''}
      <label class="wide">Prospect<input name="prospect" value="${esc(c.prospect)}" ${old ? '' : 'autofocus'}></label>
      <label>Email<input name="email" type="email" value="${esc(c.email)}"></label><label>Phone<input name="phone" type="tel" value="${esc(c.phone)}"></label>
      <label>Date<input type="date" name="date" value="${c.date}"></label><label>Time<input type="time" name="time" value="${c.time}"></label>
      <label>Closer<select name="closer">${who('closer')}</select></label><label>Setter<select name="setter">${who('setter')}</select></label>
      <label class="wide">Call<select name="type">${pick([['first', 'First call'], ['second', '2nd call']], c.type)}</select></label>
      ${adding ? '' : `<label class="wide">Outcome<select name="outcome" data-change="outcome"><option value="">Not happened yet</option>${options(C.OUTCOMES, c.outcome)}</select></label>
      <div class="checks wide" data-when="No Close,Disqualified,2nd Call"><label><input type="checkbox" name="pitched" ${c.pitched ? 'checked' : ''}>Offer made</label></div>
      <label data-when="Closed">Deal value ($)<input name="revenue" inputmode="decimal" value="${c.revenue || ''}"></label>
      ${auto.length ? `<p class="mute" data-when="Closed">Cash comes in from ${auto.map((s) => PAY[s].name).join(' and ')} by itself.</p>` : `<label data-when="Closed">Cash collected on the call ($)<input name="cash" inputmode="decimal" value="${atCall?.amount || ''}"></label>`}
      <label class="wide" data-when="Closed">How they paid<select name="plan">${pick([['full', 'Paid in full'], ['plan', 'Payment plan'], ['deposit', 'Deposit']], c.plan)}</select></label>
      ${c.nextId ? '' : '<label data-when="Rescheduled,2nd Call">New date<input type="date" name="nextDate"></label><label data-when="Rescheduled,2nd Call">New time<input type="time" name="nextTime"></label>'}`}`, (f) => {
      const get = (k) => (f.get(k) || '').trim(), outcome = get('outcome') || null, closed = outcome === 'Closed', nextDate = get('nextDate');
      const revenue = closed ? amount(get('revenue')) : 0, cash = closed ? (auto.length ? atCall?.amount || 0 : amount(get('cash'))) : 0;
      if (!get('prospect')) return 'Add the prospect’s name.';
      if (!get('date')) return 'Pick a date.';
      if (get('date') > today() && outcome && !['Cancelled', 'Rescheduled'].includes(outcome)) return 'That date is in the future, so it can only be cancelled or rescheduled.';
      if (!old && !adding && !outcome) return 'Pick how the call went. To put a future call on the calendar, use “Add a call” on Today.';
      if (revenue == null || cash == null) return 'Deal value and cash must be numbers of 0 or more.';
      if (nextDate && nextDate < get('date')) return 'The new date can’t be before this call.';
      const moved = ['Rescheduled', '2nd Call'].includes(outcome), plan = closed ? get('plan') : '';
      const next = {
        ...c, id: c.id || newId(), offer: offerId, bookedOn: c.bookedOn || (get('date') < today() ? get('date') : today()), outcome, revenue, plan, pitched: closed || (f.has('pitched') && ['No Close', 'Disqualified', '2nd Call'].includes(outcome)),
        payments: [...(cash ? [{ date: get('date'), amount: cash, kind: plan === 'deposit' ? 'deposit' : 'new', atCall: true }] : []), ...c.payments.filter((p) => !p.atCall)],
      };
      delete next.auto; if (next.rebook && moved) delete next.rebook;
      for (const k of ['prospect', 'email', 'phone', 'date', 'time', 'closer', 'setter', 'type']) next[k] = get(k);
      if (next.setter !== (c.setter || '')) next.setBy = 'hand';
      let list = old ? db.calls.map((x) => (x.id === id ? next : x)) : [...db.calls, next];
      if (c.nextId && !moved) { // a booking that came from a calendar is real, so it only stops being the moved one
        const real = /^(calendly|ghl|close)-/.test(c.nextId); list = real ? list.map((x) => { if (x.id !== c.nextId) return x; const { movedFrom, first, ...rest } = x; return { ...rest, bookedOn: first?.bookedOn || x.bookedOn }; }) : list.filter((x) => x.id !== c.nextId || x.outcome);
        delete next.nextId; delete next.movedTo; delete next.rebook; next.apart = true;
      }
      if (moved && nextDate) {
        const again = outcome === 'Rescheduled';
        next.nextId = newId(); next.movedTo = { date: nextDate, time: get('nextTime') };
        list.push({ id: next.nextId, offer: offerId, prospect: next.prospect, email: next.email, phone: next.phone, closer: next.closer, setter: next.setter, ...(next.setBy ? { setBy: next.setBy } : {}), funnel: next.funnel, type: again ? next.type : 'second', date: nextDate, time: get('nextTime'), bookedOn: again ? next.bookedOn : next.date, outcome: null, pitched: false, revenue: 0, plan: '', payments: [], ...(again ? { movedFrom: next.id } : {}) });
      }
      if (!put('calls', list)) return 'Not saved.';
    }, old ? `<button type="button" class="danger" data-act="delcall" data-id="${esc(id)}">Delete call</button>` : '');
    showWhen(c.outcome || '');
  }
  const showWhen = (v) => $$('[data-when]', dialog).forEach((el) => { el.hidden = !el.dataset.when.split(',').includes(v); });
  CHANGE.outcome = showWhen;
  ACT.call = (d) => callForm(d.offer, d.id);
  ACT.addcall = (d) => callForm(d.offer, null, { adding: true, date: d.date });
  ACT.delcall = (d) => {
    if (confirm('Delete this call and its payments? This can’t be undone.') && put('calls', db.calls.filter((c) => c.id !== d.id))) { dialog.close(); render(); }
  };

  // ---------- today ----------
  let dayShown = null, person = '';
  const handed = (c) => !!c.handoff?.sent || Object.entries(c.checks || {}).some(([k, on]) => on && /:handoff$/i.test(k));
  // When a lead came in. Older ones only have the text, such as "Dec 6, 11:53 PM" in New York time.
  const cameIn = (l) => { const now = Date.now(); if (l.when) return l.when; if (!/^[A-Z][a-z]{2} \d+, \d+:\d\d [AP]M$/.test(l.at)) return now; const v = Date.parse(`${l.at.replace(',', ` ${new Date().getFullYear()}`)} UTC`) + 5 * 36e5; return v > now + 864e5 ? v - 365 * 864e5 : Math.min(v, now); };
  // Crossed-off calls can be hidden. The choice is kept on this device.
  const hideOff = () => localStorage.getItem('pc:hideoff') === '1';
  ACT.hideoff = () => { localStorage.setItem('pc:hideoff', hideOff() ? '0' : '1'); render(); };
  clientPages.today = (o) => {
    const t = today(), d = dayShown || t, s = cfg(o.id), mine = (c) => !person || c.closer === person || c.setter === person;
    if (person && !crew(o).some((p) => p.name === person)) person = '';
    const list = callsFor(o.id).filter((c) => c.date === d && mine(c)).sort(byTime), off = (c) => ['Cancelled', 'Rescheduled'].includes(c.outcome), live = list.filter((c) => !off(c));
    const WHO = { setter: 'Setter', closer: 'Closer', call: 'Call' }, groups = []; // neighbouring steps by the same person share a heading
    for (const [w] of s.steps) if (groups.at(-1)?.[0] === w) groups.at(-1)[1]++; else groups.push([w, 1]);
    const timed = s.steps.some((x) => x[2]), label = (l, when = '') => `<th class="c">${esc(l)}${timed ? `<small>${esc(when) || '&nbsp;'}</small>` : ''}</th>`;
    const head = ([g, n]) => `<th colspan="${n}" class="g ${g}"><span>${WHO[g]}</span></th>`;
    const tick = (c, g, l) => { const on = ticked(c, `${g}:${l}`); return `<td class="c"><button class="tick ${g}" data-act="tick" data-id="${esc(c.id)}" data-k="${esc(`${g}:${l}`)}" aria-pressed="${on}" aria-label="${esc(l)} for ${esc(c.prospect)}">${on ? '✓' : ''}</button></td>`; };
    // A coming call is unconfirmed until its handoff has been sent, or someone ticks a Handoff box. It ticks itself, and anyone can untick it.
    const due = (c) => !c.outcome && c.date >= t && !handed(c), open = (c) => due(c) && !c.checks?.cleared;
    const status = (c) => `<td class="c">${off(c) ? '' : `<button class="tick un" data-act="tick" data-id="${esc(c.id)}" data-k="cleared" aria-pressed="${open(c)}" aria-label="Unconfirmed: ${esc(c.prospect)}" title="${open(c) ? 'No handoff yet. Click to untick' : ''}" ${due(c) ? '' : 'disabled'}>${open(c) ? '✓' : ''}</button>`}</td>`;
    // Filled in from who booked or dialled. Picking someone here always wins.
    const HOW = { booked: 'Booked the call', spoke: 'Spoke to them in the CRM', dialled: 'Dialled them in the CRM', hand: 'Picked by hand' };
    const owner = (c) => { const all = [...new Set([...names(o, 'setter'), c.setter].filter(Boolean))]; return all.length ? `<select class="owner ${c.setter ? '' : 'none'}" data-change="owner" data-id="${esc(c.id)}" aria-label="Setter for ${esc(c.prospect)}" title="${c.setter ? HOW[c.setBy] || 'Setter' : 'Nobody has claimed this call yet'}"><option value="">${c.setter ? 'No setter' : '+ Add setter'}</option>${options(all, c.setter)}</select>` : ''; };
    const row = (c) => `<tr class="${off(c) ? 'off' : open(c) ? 'alarm' : ''}"><td class="num">${clock(c.time)}</td><td class="l"><b>${esc(c.prospect)}</b> ${c.outcome === 'Rescheduled' ? `<span class="tag">Rescheduled${c.movedTo ? ` → ${day(c.movedTo.date, { weekday: 'short', month: 'short', day: 'numeric' })}${c.movedTo.time ? ' · ' + clock(c.movedTo.time) : ''}` : ''}</span>` : c.outcome === 'Cancelled' ? '<span class="tag">Cancelled</span>' : c.movedFrom ? '<span class="tag">Rescheduled</span>' : c.type === 'second' ? '<span class="tag blue">2nd call</span>' : ''}${owner(c)}</td>
      ${status(c)}${off(c) ? (s.steps.length ? `<td colspan="${s.steps.length}"></td>` : '') : s.steps.map(([g, l]) => tick(c, g, l)).join('')}<td><button class="pill" data-act="call" data-offer="${o.id}" data-id="${esc(c.id)}"><i class="dot ${c.outcome ? 'green' : 'amber'}"></i>${c.outcome || 'Log call'}</button></td></tr>`;
    // No-shows from the last 7 days, to redial. One that's booked again gets a tick and drops to the bottom.
    const digits = (p) => String(p || '').replace(/\D/g, '').slice(-9), same = (a, b) => (a.email && b.email ? a.email.toLowerCase() === b.email.toLowerCase() : !!digits(a.phone) && digits(a.phone) === digits(b.phone));
    const backOn = (c) => callsFor(o.id).filter((x) => x.id !== c.id && !['Cancelled', 'Rescheduled'].includes(x.outcome) && `${x.date} ${x.time || ''}` > `${c.date} ${c.time || ''}` && (x.id === c.nextId || x.movedFrom === c.id || same(x, c))).sort((a, b) => (`${a.date}${a.time}` < `${b.date}${b.time}` ? -1 : 1))[0];
    // Anyone can take a no-show off the redial list. It's saved per call, so it stays off.
    const redialKey = (o, c) => `${o.id}|${c.id}|redial`;
    const shows = callsFor(o.id).filter((c) => c.outcome === 'No-Show' && c.date >= C.addDays(t, -7) && c.date <= t && mine(c) && !db.entries[redialKey(o, c)]).map((c) => ({ c, back: backOn(c) })).sort((a, b) => !!a.back - !!b.back || (`${b.c.date}${b.c.time}` > `${a.c.date}${a.c.time}` ? 1 : -1));
    const redial = shows.filter((x) => !x.back).length, when2 = (c) => `${day(c.date, { month: 'short', day: 'numeric' })}${c.time ? ', ' + clock(c.time) : ''}`;
    const noShows = `<section class="card pad mb redial"><div class="row"><h2><i class="dot ${redial ? 'red' : 'green'}"></i>${redial ? `${redial} ${redial === 1 ? 'no-show' : 'no-shows'} to redial` : shows.length ? 'Every no-show is back on the calendar' : 'No no-shows to redial'} <span class="mute">Past 7 days${shows.length - redial ? ` · ${shows.length - redial} back on the calendar` : ''}</span></h2></div>
      ${shows.map(({ c, back }) => `<div class="lead${back ? ' done' : ''}"><b>${esc(c.prospect)}</b><span>${c.phone ? `<a class="blue" href="tel:${esc(c.phone.replace(/[^\d+]/g, ''))}">${icon('phone')}${esc(c.phone)}</a>` : '<span class="mute">No phone</span>'}</span><span class="mute">No-show ${when2(c)}</span><span class="mute">${c.setter ? esc(c.setter) + '’s lead' : 'No setter'}</span><span class="tools">${back ? `<span class="back">${icon('check')}Back on ${when2(back)}</span>` : '<span class="mute">Not rebooked yet</span>'}<button class="quiet unredial" data-act="unredial" data-k="${esc(redialKey(o, c))}" aria-label="Remove ${esc(c.prospect)} from the list">Remove from list</button></span></div>`).join('')}</section>`;
    // A lead someone typed in by hand has no CRM link, and always shows.
    const waiting = db.leads.filter((l) => l.offer === o.id && !l.called && cameIn(l) > Date.now() - 864e5), leads = waiting.filter((l) => !l.link || qualifies(l.phone, s.countries) !== false).sort((a, b) => cameIn(b) - cameIn(a));
    const rep = (p) => {
      const mySteps = s.steps.filter(([w]) => w === p.role), own = callsFor(o.id).filter((c) => c.date === d && !off(c) && c[p.role] === p.name), want = own.length * mySteps.length;
      const got = own.reduce((n, c) => n + mySteps.filter(([w, l]) => ticked(c, `${w}:${l}`)).length, 0);
      const manual = p.role === 'setter' ? M.ENTRIES : [], typed = manual.filter((k) => db.entries[`${o.id}|${p.name}|${d}|${k}`] != null).length, done = db.ended[`${d}|${o.id}|${p.name}`];
      return `<tr><td>${esc(p.name)}</td><td class="l">${p.role === 'closer' ? 'Closer' : 'Setter'}</td><td class="l num">${own.length}</td><td class="l num ${want ? (got < want ? 'neg' : 'pos') : ''}">${want ? `${got} of ${want}` : '—'}</td><td class="l num">${manual.length ? `${typed} of ${manual.length}` : '—'}</td><td>${d > t ? '—' : `<button class="pill ${done ? 'ok' : 'line'}" data-act="endday" data-k="${esc(`${d}|${o.id}|${p.name}`)}" aria-label="${done ? 'Reopen' : 'End'} day for ${esc(p.name)}">${done ? 'Day ended' : 'End day'}</button>`}</td></tr>`;
    };
    // The day at a glance, for whoever is picked. A lone closer gets all the cash, as on Scorecards.
    const closers = names(o, 'closer'), paid = callsFor(o.id).filter((c) => mine(c) || (closers.length === 1 && closers[0] === person)), of = (x) => list.filter((c) => c.outcome === x).length;
    const x = C.stats(list, d, d), rate = (a, b) => (b ? `${Math.round(a / b * 100)}%` : '—');
    const glance = [['Cash collected', usdShort(C.stats(paid, d, d).cash), 'Every payment that came in this day'], ['Calls closed', num(x.closes)], ['Calls taken', num(x.shown), 'Calls where the prospect showed'], ['Show rate', rate(x.shown, x.shown + x.noShow), 'Calls taken ÷ calls with a result. Cancelled and moved calls don’t count'], ['Close rate', rate(x.closes, x.shown), 'Calls closed ÷ calls taken'],
      ['Calls on calendar', num(live.length), 'Cancelled and rescheduled calls don’t count'], ['Calls unconfirmed', num(live.filter(open).length), 'Still to come, with no handoff yet'], ['Calls with handoff', num(live.filter(handed).length), 'Handoff sent or ticked'], ['Calls cancelled', num(of('Cancelled'))], ['Calls rescheduled', num(of('Rescheduled'))]];
    // The team KPIs from Scorecards, against this day. Only for everyone: they're the team's, not one person's.
    const aims = person ? {} : s.teamGoals || {}, cash = C.stats(paid, d, d).cash, share = (a, b) => (b ? a / b * 100 : null);
    const KPI = { 'Cash collected': ['cash', cash, usdShort], 'Calls closed': ['closes', x.closes, num], 'Calls taken': ['shown', x.shown, num], 'Show rate': ['showRate', share(x.shown, x.shown + x.noShow), (n) => `${n}%`], 'Close rate': ['closeRate', share(x.closes, x.shown), (n) => `${n}%`] };
    const pill = (l) => { const [k, v, f] = KPI[l] || [], goal = aims[k]; if (!(goal > 0)) return ''; const state = v == null ? 'wait' : v >= goal ? 'ok' : 'no'; return `<span class="kpi ${state}" title="${state === 'ok' ? 'At KPI' : state === 'no' ? 'Below KPI' : 'No calls with a result yet'}">KPI ${f(goal)}</span>`; };
    page(`<h1 class="title">Today</h1><div class="row head bar"><div class="tools"><button class="arrow box1" data-act="day" data-n="-1" aria-label="Previous day">${icon('left')}</button><button class="dayname" data-act="day" data-n="0" title="Back to today">${d === t ? 'Today' : day(d, longDay)}</button><button class="arrow box1" data-act="day" data-n="1" aria-label="Next day">${icon('right')}</button>
        <select class="pill chip" data-change="person" aria-label="Show calls for"><option value="">Everyone</option>${options(crew(o).map((p) => p.name), person)}</select></div><div class="tools"><button class="pill line" data-act="manualhand" data-offer="${o.id}">Manual handoff</button><button class="quiet" data-act="editchecks" data-offer="${o.id}">Edit checklist</button></div></div>
      <section class="card pad mb" aria-label="The day at a glance"><div class="tally five glance">${glance.map(([l, v, hint]) => `<div ${hint ? `title="${hint}"` : ''}><p>${l}</p><div class="val"><b class="num">${v}</b>${pill(l)}</div></div>`).join('')}</div></section>
      <section class="card scroll mb">${list.length ? `<table class="sheet"><thead><tr><th></th><th></th><th></th>${groups.map(head).join('')}<th></th></tr><tr><th>Time${timed ? '<small>&nbsp;</small>' : ''}</th><th class="l">Prospect${timed ? '<small>&nbsp;</small>' : ''}</th>${label('Unconfirmed')}${s.steps.map(([, l, when]) => label(l, when)).join('')}<th></th></tr></thead><tbody>${(hideOff() ? live : list).map(row).join('') || `<tr><td colspan="${s.steps.length + 4}" class="empty">Every call this day was cancelled or rescheduled.</td></tr>`}</tbody></table>` : '<p class="empty">No calls on the calendar for this day.</p>'}
        <div class="row under"><span class="mute">${live.length} ${live.length === 1 ? 'call' : 'calls'}${list.length - live.length ? ` · ${list.length - live.length} cancelled or rescheduled <button class="quiet blue" data-act="hideoff" aria-pressed="${hideOff()}">${hideOff() ? 'Show them' : 'Hide them'}</button>` : ''}</span><button class="quiet" data-act="addcall" data-offer="${o.id}" data-date="${d}">+ Add a call</button></div></section>
      ${noShows}
      <section class="card pad mb"><div class="row"><h2><i class="dot ${leads.length ? 'red' : 'green'}"></i>${leads.length ? `${leads.length} ${leads.length === 1 ? 'lead' : 'leads'} not called yet` : 'Every qualified lead has been called'} <span class="mute">Last 24 hours${waiting.length > leads.length ? ` · ${waiting.length - leads.length} from other countries hidden` : ''}</span></h2><span class="tools"><button class="quiet" data-act="countries" data-offer="${o.id}">Edit countries</button><button class="quiet" data-act="addlead" data-offer="${o.id}">+ Add a lead</button></span></div>
        ${leads.slice(0, 200).map((l) => `<div class="lead"><b>${esc(l.name)}</b><span>${l.phone ? `<a class="blue" href="tel:${esc(l.phone.replace(/[^\d+]/g, ''))}">${icon('phone')}${esc(l.phone)}</a>` : '<span class="mute">No phone</span>'}</span><span>${l.email ? `<a href="mailto:${esc(encodeURIComponent(l.email).replace('%40', '@'))}">${icon('mail')}${esc(l.email)}</a>` : '<span class="mute">No email</span>'}</span><span class="mute">${esc(l.at)}</span><span class="tools">${/^https:\/\//.test(l.link || '') ? `<a class="pill line" href="${esc(l.link)}" target="_blank" rel="noopener" aria-label="Open ${esc(l.name)} in the CRM">Open in CRM</a>` : ''}<button class="pill" data-act="called" data-id="${esc(l.id)}" aria-label="Mark ${esc(l.name)} as called">Mark as called</button></span></div>`).join('')}${leads.length > 200 ? `<p class="mute gapt">And ${leads.length - 200} more.</p>` : ''}</section>
      <section class="card scroll"><h2 class="blue inset">Team · ${d === t ? 'Today' : day(d)}</h2>${crew(o).length ? `<table><thead><tr><th>Rep</th><th class="l">Seat</th><th class="l">Calls</th><th class="l">Assets sent</th><th class="l">Numbers</th><th>Day</th></tr></thead><tbody>${crew(o).filter((p) => !person || p.name === person).map(rep).join('')}</tbody></table>` : `<p class="empty">Nobody on the team yet. <a class="blue" href="#/offers/${o.id}/team">Add someone</a></p>`}</section>`);
  };
  ACT.unredial = (d) => { put('entries', { ...db.entries, [d.k]: 1 }); render(); };
  ACT.day = (d) => { dayShown = +d.n ? C.addDays(dayShown || today(), +d.n) : null; if (dayShown === today()) dayShown = null; render(); };
  CHANGE.person = (v) => { person = v; render(); };
  CHANGE.owner = (v, d) => { const c = db.calls.find((x) => x.id === d.id); saveCall({ ...c, setter: v, setBy: 'hand' }); render(); };
  ACT.tick = (d) => {
    const c = db.calls.find((x) => x.id === d.id), on = !ticked(c, d.k), checks = { ...c.checks, [d.k]: on }, done = on && /^call:hand ?off$/i.test(d.k) && window.Steps.afterHandoff({ ...c, checks }, cfg(c.offer).steps);
    saveCall({ ...c, checks: done || checks }); render();
  };
  ACT.endday = (d) => { put('ended', { ...db.ended, [d.k]: !db.ended[d.k] }); render(); };
  ACT.editchecks = (d) => {
    const text = cfg(d.offer).steps.map(([w, l, when]) => [w[0].toUpperCase() + w.slice(1), l, when].filter(Boolean).join(' | ')).join('\n');
    openDialog('Edit checklist', `<p class="mute wide">One step per line, in the order they should show: who does it, the step, then when. Who is Setter, Closer or Call. Renaming a step clears its ticks.</p><label class="wide">Steps<textarea name="steps" rows="12" spellcheck="false">${esc(text)}</textarea></label>`, (f) => {
      const steps = lines(f.get('steps')).map((x) => { const [w = '', l = '', ...when] = x.split('|').map((y) => y.trim()); return [w.toLowerCase(), l, when.join(' | ')]; });
      const bad = steps.findIndex(([w, l]) => !['setter', 'closer', 'call'].includes(w) || !l); if (bad >= 0) return `Line ${bad + 1} should look like: Setter | Groupchat | On the call`;
      if (new Set(steps.map(([w, l]) => w + ':' + l)).size < steps.length) return 'Two steps have the same name. Give each one its own.';
      if (!setCfg(d.offer, { steps })) return 'Not saved.';
    });
  };
  ACT.countries = (d) => {
    const on = cfg(d.offer).countries, box = ([c, n]) => `<label><input type="checkbox" name="c" value="${c}" ${on.includes(c) ? 'checked' : ''}><span><b>${n}</b></span><small>+${c}</small></label>`, group = (title, x) => `<div class="wide"><div class="ehead"><b>${title}</b></div><div class="ticks">${Object.entries(x).sort((a, b) => a[1].localeCompare(b[1])).map(box).join('')}</div></div>`;
    openDialog('Qualified countries', `<p class="mute wide">Only leads with a phone number from a ticked country show in the list on Today. Leads with no phone number show too.</p>${group('USA, Canada, Europe, Australia, New Zealand', QUALIFIED)}${group('Other countries', OTHERS)}`, (f) => {
      const countries = f.getAll('c'); if (!countries.length) return 'Tick at least one country.'; if (!setCfg(d.offer, { countries })) return 'Not saved.';
    });
  };
  ACT.addlead = (d) => openDialog('Add a lead', '<label class="wide">Name<input name="name" autofocus></label><label>Phone<input name="phone" type="tel"></label><label>Email<input name="email" type="email"></label>', (f) => {
    const name = f.get('name').trim();
    if (!name) return 'Add the lead’s name.';
    const at = new Intl.DateTimeFormat('en-US', { timeZone: window.PORTAL.reportingTimezone, month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(new Date());
    if (!put('leads', [...db.leads, { id: newId(), offer: d.offer, name, phone: f.get('phone').trim(), email: f.get('email').trim(), at, when: Date.now(), called: false }])) return 'Not saved.';
  });
  ACT.called = (d) => { put('leads', db.leads.map((l) => (l.id === d.id ? { ...l, called: true } : l))); render(); };

  // ---------- charts ----------
  const COLORS = { Closed: '#4fae57', 'No Close': '#4a6cf0', Disqualified: '#d9483f', 'No-Show': '#e39a1b', Cancelled: '#9b4fe0', Rescheduled: '#8a93ab', '2nd Call': '#3ba3bd' };
  const PEOPLE = ['#4a6cf0', '#3ba3bd', '#9b4fe0', '#e39a1b', '#4fae57', '#d9483f', '#8a93ab'];
  function donut(parts) {
    const total = parts.reduce((n, p) => n + p[1], 0), gap = parts.filter((p) => p[1]).length > 1 ? 0.7 : 0;
    let at = 0;
    const ring = (c, dash, off = 0) => `<circle cx="84" cy="84" r="70" fill="none" stroke="${c}" stroke-width="22" pathLength="100" stroke-dasharray="${dash}" stroke-dashoffset="${-off}"/>`;
    const arcs = total ? parts.map(([, n, c]) => { const w = n / total * 100, a = n ? ring(c, `${Math.max(0.4, w - gap)} ${100 - Math.max(0.4, w - gap)}`, at) : ''; at += w; return a; }).join('') : ring('var(--line)', '1 1.5');
    return `<div class="donut"><svg viewBox="0 0 168 168" width="168" height="168" aria-hidden="true"><g transform="rotate(-90 84 84)">${arcs}</g><text x="84" y="${total ? 92 : 89}" text-anchor="middle" class="${total ? 'n' : ''}">${total || 'No data'}</text></svg><ul>${parts.map(([l, n, c]) => `<li><i class="dot" style="background:${c}"></i>${esc(l)} <span class="mute num">(${n})</span></li>`).join('')}</ul></div>`;
  }
  const outcomes = (st) => donut(C.OUTCOMES.map((x) => [x, st.outcomes[x], COLORS[x]]));
  const box = (title, sub, body, side = '') => `<section class="card"><div class="row cardhead"><div><h3 class="blue">${title}</h3>${sub ? `<p class="mute">${sub}</p>` : ''}</div>${side}</div><div class="cardbody">${body}</div></section>`;

  // ---------- dashboard ----------
  let filter = {}, outcomeSetter = '';
  const filterSelect = (key, label, list) => `<select class="pill chip" data-change="filter" data-k="${key}" aria-label="${label}"><option value="">${label}</option>${options(list, filter[key])}</select>`;
  const people = (o, role) => [...new Set([...names(o, role), ...callsFor(o.id).map((c) => c[role]).filter(Boolean)])];
  const filtered = (o) => callsFor(o.id).filter((c) => Object.entries(filter).every(([k, v]) => !v || c[k] === v));
  const commission = (o, name) => o.team.find((p) => p.name === name)?.rate || 0;
  clientPages.dashboard = (o) => {
    const r = A.range(), list = filtered(o), s = C.stats(list, r.from, r.to), per = (a, b) => usdShort(Math.round((b ? a / b : 0) * 100) / 100), rate = (a, b) => pct(b ? a / b : null);
    const big = (l, v, n) => `<div><h3>${l}</h3><div class="big num">${v}</div><p class="mute">${n}</p></div>`;
    const rows = (title, items) => `<section class="card pad"><h2 class="blue">${title}</h2>${items.map(([l, n, v]) => `<div class="metric"><div>${l}<p class="mute">${n}</p></div><b class="num">${v}</b></div>`).join('')}</section>`;
    const deals = (role, colors) => { const all = people(o, role).map((p, i) => [p, C.stats(list.filter((c) => c[role] === p), r.from, r.to).deals, colors[i % colors.length]]); return donut(all.length ? all : [['Nobody yet', 0, 'var(--line)']]); };
    const pay = (role) => {
      const all = people(o, role).map((p) => { const cash = C.stats(list.filter((c) => c[role] === p), r.from, r.to).cash; return { p, cash, rate: commission(o, p), due: cash * commission(o, p) / 100 }; }), top = Math.max(1, ...all.map((x) => x.due));
      return all.map((x) => `<div class="paybar"><span>${esc(x.p)}</span><div class="track ${role}"><i style="width:${x.due / top * 100}%"></i></div><div class="num">${usd(x.due)}<p class="mute">${x.rate}% of ${usdShort(x.cash)}</p></div></div>`).join('') || `<p class="mute">Nobody in this seat yet.</p>`;
    };
    const days = C.span(r.from, r.to), unit = days > 45 ? 'Monthly' : days > 14 ? 'Weekly' : 'Daily', b = C.buckets(list, r.from, r.to, unit), word = { Monthly: 'month', Weekly: 'week', Daily: 'day' }[unit];
    page(`<h1 class="title">Dashboard</h1><div class="tools bar">${rangeTools()}${filterSelect('outcome', 'Call Outcome', C.OUTCOMES)}${filterSelect('closer', 'Closer', people(o, 'closer'))}${filterSelect('setter', 'Setter', people(o, 'setter'))}<button class="quiet" data-act="resetfilter">Reset</button></div>
      ${monthCard(o)}<section class="card four">${big('Total Cash Collected', usdShort(s.cash), 'Sum of payments this period')}${big('AOV', per(s.worth, s.deals), 'First payments ÷ new sales')}${big('Close Rate on Pitched', rate(s.closes, s.pitched), 'Closed ÷ offers made')}${big('Show Rate', pct(s.showRate), 'First calls shown ÷ first calls logged')}</section>
      <div class="three">${rows('Cash', [['New Cash Collected (from closes)', 'Cash from newly closed deals', usdShort(s.newCash)], ['Remainder Cash Collected', 'Remaining balance payments', usdShort(s.remainder)], ['Cash Collected from Deposits', 'Deposit payments collected', usdShort(s.deposits)], ['Cash per Live Call', 'Cash ÷ calls attended', per(s.cash, s.shown)], ['Cash per Booking', 'Cash ÷ calls booked', per(s.cash, s.booked)], ['Refunds', 'Money sent back, not taken off cash above', usdShort(s.refunds)], ['Total Revenue', 'Total contract value', usdShort(s.revenue)]])}
        ${rows('Rates', [['One-Call Close Rate', 'Closed on call 1 ÷ first calls shown', rate(s.closedFirst, s.firstShown)], ['Two-Call Close Rate', 'Closed on call 2 ÷ 2nd calls shown', rate(s.closedSecond, s.secondShown)], ['Offer Rate', 'Offers made ÷ calls shown', rate(s.pitched, s.shown)], ['2nd Call Booking Rate', '2nd calls booked ÷ first calls shown', rate(s.secondBooked, s.firstShown)], ['2nd Call Show Rate', '2nd calls shown ÷ 2nd calls logged', rate(s.secondShown, s.secondDone)], ['DQ Rate (per live call)', 'Disqualified ÷ live calls', rate(s.dq, s.shown)]])}
        ${rows('Calls and deals', [['Offers Made', 'Calls the price went in front of', s.pitched], ['Deals', 'New customers', s.deals], ['Calls Booked', 'Booked in this period', s.booked], ['Calls Showed', 'Calls that were live', s.shown], ['Calls Cancelled', 'Booked calls that were cancelled', s.cancelled], ['Calls Rescheduled', 'Booked calls that were moved', s.rescheduled], ['Calls No-Showed', 'Booked but didn’t show', s.noShow], ['Disqualified Calls', 'Disqualified on the call', s.dq]])}</div>
      <h2 class="part">Team performance</h2><div class="halves">
        ${box('Call outcomes', 'Booked calls by result', `<select class="pill chip" data-change="osetter" aria-label="Setter for call outcomes"><option value="">All Setters</option>${options(people(o, 'setter'), outcomeSetter)}</select>${outcomes(C.stats(list.filter((c) => !outcomeSetter || c.setter === outcomeSetter), r.from, r.to))}`)}
        ${box('Cash collected over time', 'Payment totals for the selected period', s.cash ? `<div class="chart" data-label="Cash collected over the selected period"></div><p class="mute note2">Total ${usdShort(s.cash)} across ${b.length} ${word}${b.length === 1 ? '' : 's'}</p>` : '<p class="nodata">No data</p>')}
        ${box('Deals Closed', 'Closed-won deals by closer', deals('closer', PEOPLE))}${box('Deals Set', 'Closed-won deals by the setter who booked them', deals('setter', PEOPLE))}</div>
      <h2 class="part">Commission tracking</h2>${box('Closers', 'Commission on cash collected from their closed deals', pay('closer'))}<div class="gapy"></div>${box('DM Setters & Dialers', 'Commission on cash collected from calls they booked', pay('setter'))}
      <p class="mute note2">Set each person’s commission % on the <a class="blue" href="#/offers/${o.id}/team">Team page</a>.</p>`);
    if (s.cash) barChart($('.chart'), { values: b.map((x) => x.cash), labels: b.map((x) => day(x.start, unit === 'Monthly' ? { month: 'short' } : undefined)), height: 190, axis: money, tip: (i) => `${b[i].start === b[i].end ? day(b[i].start) : rangeText(b[i].start, b[i].end)}: ${usd(b[i].cash)}` });
  };
  CHANGE.filter = (v, d) => { filter[d.k] = v; render(); };
  CHANGE.osetter = (v) => { outcomeSetter = v; render(); };
  // ---------- monthly target ----------
  // Always this calendar month and every call, whatever is picked on the rest of the Dashboard.
  function monthCard(o) {
    const t = today(), goal = cfg(o.id).monthGoal, name = day(t, { month: 'long' }), admin = !document.body.classList.contains('member');
    const edit = (label, c) => (admin ? `<button class="${c}" data-act="monthgoal" data-offer="${o.id}">${label}</button>` : '');
    if (!(goal > 0)) return `<section class="card pad mb"><div class="row"><div><h2 class="blue">${name} target</h2><p class="mute">${admin ? 'Set how much cash you want to collect this month to see your run rate and what you need each day.' : 'No target has been set for this month yet.'}</p></div>${edit('Set monthly target', 'pill main')}</div></section>`;
    const s = C.stats(callsFor(o.id), t.slice(0, 8) + '01', t), extra = extraCash(o.id, t), p = M.pace(s.cash + extra, goal, t, C.daysInMonth(t)), aov = s.deals ? s.worth / s.deals : 0, money = (n) => usdShort(Math.round(n)), up = (n) => usdShort(Math.ceil(n));
    const good = p.on || !p.rest, sales = aov ? Math.ceil(p.rest / aov) : 0, days = p.left === 1 ? 'for 1 more day' : `for the next ${p.left} days`;
    const tile = (label, v, note) => `<div><p>${label}</p><b class="num">${v}</b><small class="mute">${note}</small></div>`;
    const say = !p.rest ? 'You’ve hit this month’s target.' : `${p.left ? `Collect <b>${up(p.need)} a day</b> ${days} to reach ${money(goal)}.` : `It’s the last day, with <b>${up(p.rest)}</b> to go.`}${sales ? ` That’s about ${sales} more ${sales === 1 ? 'sale' : 'sales'} at ${money(aov)} each.` : ''}`;
    return `<section class="card pad mb"><div class="row"><h2 class="blue">${name} target <span class="tag ${good ? 'ok' : 'bad'}">${!p.rest ? 'Target hit' : good ? 'On track' : 'Off track'}</span></h2><span class="ends">${admin ? `<button class="quiet" data-act="extracash" data-offer="${o.id}">Edit cash</button>` : ''}${edit('Edit target', 'quiet')}</span></div>
      <div class="month"><b class="num">${money(p.cash)}</b><span class="mute">of ${money(goal)} · day ${p.n} of ${p.days}${extra ? ` · ${extra > 0 ? 'includes' : 'less'} ${money(Math.abs(extra))} ${extra > 0 ? 'added' : 'taken off'} by hand` : ''}</span></div>
      <div class="track aim wide ${good ? 'hit' : ''}" role="progressbar" aria-label="Cash collected against the monthly target" aria-valuenow="${Math.min(100, Math.floor(p.share))}" aria-valuemin="0" aria-valuemax="100"><i style="width:${Math.min(100, p.share)}%"></i><u style="left:${p.through}%" title="Where today should be"></u></div>
      <div class="tally paces">${tile('Daily run rate', money(p.run), 'average so far')}${tile('On pace for', money(p.projected), 'by the end of the month')}${tile(p.short > 0 ? 'Behind by' : 'Ahead by', money(Math.abs(p.short)), 'compared with today’s share')}${tile('Needed a day', up(p.need), p.left ? days : 'today')}</div><p class="gapt">${say}</p></section>`;
  }
  // Cash that came in somewhere the portal can't see, like Wise, Revolut or a bank transfer. It's kept as the difference
  // from what the portal counted, for this month only, so new payments keep adding on top.
  const extraCash = (id, t) => cfg(id).adjust?.[t.slice(0, 7)]?.['team|cash'] || 0;
  ACT.extracash = (d) => {
    const t = today(), month = t.slice(0, 7), real = C.stats(callsFor(d.offer), t.slice(0, 8) + '01', t).cash, extra = extraCash(d.offer, t), name = day(t, { month: 'long' });
    openDialog(`Cash collected in ${name}`, `<p class="mute wide">Add cash that came in somewhere else, like Wise, Revolut or a bank transfer, by typing the right total. New payments keep adding on top. Empty the box to go back to what the portal counted.</p><label class="wide">Cash collected ($)<input name="cash" inputmode="decimal" value="${Math.round((real + extra) * 100) / 100}" autofocus><small class="mute">Counted by the portal: ${usdShort(real)}</small></label>`, (f) => {
      const raw = String(f.get('cash') || '').trim(), n = amount(raw); if (raw && n == null) return 'Enter an amount of 0 or more.';
      const delta = raw ? Math.round((n - real) * 100) / 100 : 0, all = { ...(cfg(d.offer).adjust || {}) }, now = { ...(all[month] || {}) };
      if (delta) now['team|cash'] = delta; else delete now['team|cash'];
      if (Object.keys(now).length) all[month] = now; else delete all[month];
      setCfg(d.offer, { adjust: all }); render();
    }, '', 'Save');
  };
  ACT.monthgoal = (d) => openDialog('Monthly target', `<p class="mute wide">Cash to collect each month. It stays the same every month until you change it.</p><label class="wide">Monthly target ($)<input name="goal" inputmode="decimal" value="${cfg(d.offer).monthGoal || ''}" placeholder="50,000" autofocus></label>`, (f) => {
    const raw = f.get('goal').trim(), n = amount(raw); if (raw && !(n > 0)) return 'Enter an amount above 0, or leave it empty for no target.';
    setCfg(d.offer, { monthGoal: raw ? n : 0 }); render();
  });
  ACT.resetfilter = () => { filter = {}; outcomeSetter = ''; CHANGE.preset('Last 3 months'); };

  // ---------- logged calls ----------
  let sheet = false;
  const search = (label) => `<label class="search">${icon('search')}<input type="search" data-search placeholder="${label}" aria-label="${label}"></label>`;
  document.addEventListener('input', (e) => {
    if (!('search' in e.target.dataset)) return;
    const q = e.target.value.trim().toLowerCase(), rows = $$('[data-text]');
    rows.forEach((el) => { el.hidden = !el.dataset.text.includes(q); });
    const miss = $('.miss'); if (miss) miss.hidden = !rows.length || rows.some((el) => !el.hidden);
  });
  const textOf = (c) => esc([c.prospect, c.email, c.phone, c.closer, c.setter].join(' ').toLowerCase());
  const logged = (o) => { const r = A.range(); return filtered(o).filter((c) => c.outcome && c.date >= r.from && c.date <= r.to).sort((a, b) => byTime(b, a)); };
  const COLS = [['Date', (c) => c.date], ['Time', (c) => c.time], ['Prospect', (c) => c.prospect], ['Email', (c) => c.email], ['Phone', (c) => c.phone], ['Closer', (c) => c.closer], ['Setter', (c) => c.setter], ['Call', (c) => (c.type === 'first' ? 'First call' : '2nd call')], ['Outcome', (c) => c.outcome], ['Offer made', (c) => (c.pitched ? 'Yes' : 'No')], ['Revenue', (c) => c.revenue], ['Cash to date', (c) => C.paid(c)], ['Call link', (c) => safeUrl(c.recording || '')]];
  ACT.tape = () => {}; // the link opens by itself: this only stops the row under it from opening the call too
  const tapeLink = (c) => { const url = safeUrl(c.recording || ''); return url ? `<a class="blue" data-act="tape" href="${esc(url)}" target="_blank" rel="noopener" aria-label="Open the recording with ${esc(c.prospect)}">Call link</a>` : '—'; };
  clientPages.calls = (o) => {
    const list = logged(o), cash = list.reduce((n, c) => n + C.paid(c), 0), nth = new Map(callsFor(o.id).filter((c) => c.id).sort(byTime).map((c, i) => [c.id, i + 1])), edit = (c) => `<td><button class="quiet" data-act="call" data-offer="${o.id}" data-id="${esc(c.id)}" aria-label="Edit call with ${esc(c.prospect)}">Edit</button></td>`;
    const table = sheet ? `<table class="grid"><thead><tr>${COLS.map((c) => `<th class="l">${c[0]}</th>`).join('')}<th></th></tr></thead><tbody>${list.map((c) => `<tr data-text="${textOf(c)}">${COLS.map((x) => `<td class="l num">${esc(x[1](c))}</td>`).join('')}${edit(c)}</tr>`).join('')}</tbody></table>`
      : `<table class="log"><thead><tr><th>Date</th><th class="l">Lead</th><th class="l">Closer</th><th class="l">Setter</th><th class="l">Outcome</th><th class="l">Recording</th><th>Cash</th></tr></thead><tbody>${list.map((c) => `<tr data-text="${textOf(c)}" data-act="call" data-offer="${o.id}" data-id="${esc(c.id)}"><td>${day(c.date)}</td><td class="l"><button data-act="call" data-k="name" data-offer="${o.id}" data-id="${esc(c.id)}" title="Open this call">${esc(c.prospect)}</button><span class="sub">Call ${nth.get(c.id)} · ${c.type === 'first' ? 'First call' : '2nd call'}</span></td><td class="l">${esc(c.closer || '—')}</td><td class="l">${esc(c.setter || '—')}</td><td class="l"><i class="dot" style="background:${COLORS[c.outcome]}"></i>${c.outcome}${c.auto ? ` <span class="tag blue" title="${c.auto === 'Missed' ? 'There was no recording, so this was marked as a no-show.' : 'Logged from the recording.'} Open it to check.">Auto</span>` : ''}</td><td class="l">${tapeLink(c)}</td><td class="num"><b>${C.paid(c) ? usdShort(C.paid(c)) : ''}</b></td></tr>`).join('')}</tbody></table>`;
    page(`<div class="row head"><div class="named"><h1 class="title">Logged calls</h1><span class="mute num">${list.length} ${list.length === 1 ? 'call' : 'calls'} · ${usdShort(cash)} collected</span></div><div class="tools"><div class="seg"><button data-act="sheet" data-k="" aria-pressed="${!sheet}">List</button><button data-act="sheet" data-k="1" aria-pressed="${sheet}">Spreadsheet</button></div><button class="pill line" data-act="csv" data-offer="${o.id}" ${list.length ? '' : 'disabled'}>${icon('down')}Export CSV</button></div></div>
      <div class="tools bar">${rangeTools()}${filterSelect('closer', 'Closer', people(o, 'closer'))}${filterSelect('outcome', 'Outcome', C.OUTCOMES)}${search('Search a client, rep, email or phone')}<button class="quiet" data-act="resetfilter">Reset</button></div>
      ${list.length ? `<section class="card scroll">${table}<p class="empty miss" hidden>No calls match that search.</p></section>` : `<p class="empty">Nothing logged for these dates and filters. <button class="blue" data-act="call" data-offer="${o.id}">Log a call</button></p>`}`);
  };
  ACT.sheet = (d) => { sheet = !!d.k; render(); };
  ACT.csv = (d) => download(`${d.offer}-calls.csv`, [COLS.map((c) => c[0]), ...logged(clientOf(d.offer)).map((c) => COLS.map((x) => x[1](c)))]);

  // ---------- payment links ----------
  let provider = '';
  clientPages.payments = (o) => {
    const s = cfg(o.id); provider ||= Object.keys(s.pay).find((k) => s.pay[k].rows.length) || 'Whop';
    const p = s.pay[provider], edit = A.editing === 'payments', alt = p.alt != null;
    const cell = (r, k, i) => edit ? `<input name="${k}${i}" value="${esc(r[k])}" placeholder="Paste the link" aria-label="${k === 'full' ? 'Pay in full' : 'ClarityPay Gold'} link for ${usdShort(r.keep)}">` : safeUrl(r[k]) ? `<button type="button" class="pill line sm" data-act="copy" data-text="${esc(r[k])}">Copy link</button> <a href="${esc(safeUrl(r[k]))}" target="_blank" rel="noopener" aria-label="Open link">${icon('out')}</a>` : '<em class="mute">No link yet</em>';
    const row = (r, i) => `<tr><td>${edit ? `<input name="keep${i}" class="short" inputmode="decimal" value="${r.keep}" aria-label="We keep">` : `<b class="num">${usdShort(r.keep)}</b>`}</td><td class="l"><div class="price"><span class="num">${usdShort(M.charge(r.keep, p.full))}</span>${cell(r, 'full', i)}</div></td>${alt ? `<td class="l"><div class="price"><span class="num">${usdShort(M.charge(r.keep, p.alt))}</span>${cell(r, 'alt', i)}</div></td>` : ''}${edit ? `<td><button type="button" class="quiet" data-act="payrow" data-offer="${o.id}" data-i="${i}">Remove</button></td>` : ''}</tr>`;
    const formula = (l, f) => `${l}: ${f ? `(keep + $0.30) ÷ ${num(1 - f / 100, 3)}` : 'no fee set'}`;
    page(`<form class="card pad narrow" data-form="payments" data-offer="${o.id}"><div class="row"><h1 class="title">Payment Links</h1><div class="tools">${edit ? '<button type="button" class="pill line" data-act="stopedit">Cancel</button><button class="pill main">Save</button>' : '<button type="button" class="pill main" data-act="edit" data-k="payments">Edit</button>'}</div></div>
      <div class="tools bar">${edit ? '' : `<button type="button" class="quiet" data-act="newrow" data-offer="${o.id}">New row</button>`}${Object.keys(s.pay).map((k) => `<button type="button" class="pill provider ${k === provider ? 'chip' : 'line'} ${s.pay[k].rows.length || k === provider ? '' : 'faint'}" data-act="provider" data-k="${k}" aria-pressed="${k === provider}" ${edit && k !== provider ? 'disabled' : ''}><i class="tile ${k.toLowerCase()}" aria-hidden="true">${k[0]}</i>${k} <em>${s.pay[k].rows.length}</em></button>`).join('')}${edit ? `<button type="button" class="quiet" data-act="payrow" data-offer="${o.id}">+ New row</button>` : ''}</div>
      ${edit ? `<div class="tools bar"><label class="mute">Pay in full fee % <input class="short" name="fee" inputmode="decimal" value="${p.full}"></label>${alt ? `<label class="mute">ClarityPay Gold fee % <input class="short" name="altfee" inputmode="decimal" value="${p.alt}"></label>` : ''}</div>` : ''}
      ${p.rows.length && !edit && !alt ? `<div class="frame prices">${p.rows.map((x, i) => `<div class="row"><span><b class="num">${usdShort(M.charge(x.keep, p.full))}</b>${M.charge(x.keep, p.full) === x.keep ? '' : ` <span class="mute num">we keep ${usdShort(x.keep)}</span>`}</span><span class="tools">${cell(x, 'full', i)}</span></div>`).join('')}</div>${p.full ? `<p class="mute note2">${formula('Price', p.full)} · rounded up to the next $50</p>` : ''}` : p.rows.length ? `<div class="scroll frame"><table><thead><tr><th>We keep</th><th class="l">${alt ? 'Pay in full or Splitit' : 'Pay in full'}</th>${alt ? '<th class="l">ClarityPay Gold</th>' : ''}${edit ? '<th></th>' : ''}</tr></thead><tbody>${p.rows.map(row).join('')}</tbody></table><p class="mute under">${formula(alt ? 'Pay in full or Splitit' : 'Pay in full', p.full)}${alt ? ' · ' + formula('ClarityPay Gold', p.alt) : ''} · rounded up to the next $50</p></div>` : `<p class="empty">No ${provider} prices yet. Click New row to add one.</p>`}
      <div class="callout"><b>BNPL & Financing Playbook</b><p class="mute">Every financing option on the checkout: where it works, what it tops out at, and what it costs the buyer.</p>${edit ? `<input name="bnpl" value="${esc(s.bnpl)}" placeholder="Paste the doc link" aria-label="BNPL playbook link">` : safeUrl(s.bnpl) ? `<a class="blue" href="${esc(safeUrl(s.bnpl))}" target="_blank" rel="noopener">Open →</a>` : none}</div></form>`);
  };
  // Reads the open form back, or returns a message when something in it is wrong.
  function readPay(id) {
    const f = new FormData($('[data-form=payments]')), s = cfg(id), p = s.pay[provider], fee = amount(f.get('fee')), alt = p.alt == null ? null : amount(f.get('altfee'));
    const rows = p.rows.map((r, i) => ({ keep: amount(f.get('keep' + i)), full: f.get('full' + i).trim(), alt: (f.get('alt' + i) || '').trim() })), bnpl = f.get('bnpl').trim();
    if (fee == null || fee >= 100 || (p.alt != null && (alt == null || alt >= 100))) return 'Fees must be between 0 and 100.';
    if (rows.some((r) => !r.keep)) return 'Every row needs an amount above 0.';
    if ([bnpl, ...rows.flatMap((r) => [r.full, r.alt])].some((u) => u && !safeUrl(u))) return 'Links must start with https://';
    return { bnpl, pay: { ...s.pay, [provider]: { full: fee, alt, rows } } };
  }
  FORMS.payments = (f, d) => {
    const got = readPay(d.offer);
    if (typeof got === 'string') return alert(got);
    got.pay[provider].rows.sort((a, b) => a.keep - b.keep);
    if (setCfg(d.offer, got)) { A.editing = null; render(); }
  };
  ACT.payrow = (d) => {
    const got = readPay(d.offer);
    if (typeof got === 'string') return alert(got);
    const rows = got.pay[provider].rows;
    if (d.i == null) rows.push({ keep: (rows.at(-1)?.keep || 500) + 500, full: '', alt: '' }); else rows.splice(+d.i, 1);
    setCfg(d.offer, got); render();
  };
  ACT.newrow = (d) => { A.editing = 'payments'; render(); ACT.payrow(d); };
  ACT.provider = (d) => { provider = d.k; render(); };
  ACT.edit = (d) => { A.editing = d.k; render(); };
  ACT.stopedit = () => { A.editing = null; render(); };
  ACT.copy = (d, el) => copy(d.text, el);

  // ---------- client assets ----------
  const ASSETS = [
    ['', ['Sales Assets Library', 'YouTube', 'Instagram', 'Landing Page', 'Confirmation Page', 'Pitch Deck', 'Ads Library']],
    ['Login', ['Gmail Login', 'Instagram Login', 'Skool Login'], true],
    ['Offer', ['Offer Doc (Simplified)', 'Offer Doc (Internal)', 'ICP Doc', 'Messaging Doc', 'USP Doc', 'Sales Call Insights']],
    ['Creator research', ['Creator Research Doc']],
  ];
  const linkName = (u) => { const h = new URL(u).hostname.replace(/^www\./, ''); return { 'drive.google.com': 'Google Drive', 'docs.google.com': 'Google Doc', 'loom.com': 'Watch on Loom' }[h] || h; };
  const chips = (v) => v.split(/\s+/).filter(safeUrl).map((u) => `<a class="pill" href="${esc(safeUrl(u))}" target="_blank" rel="noopener">${icon(u.includes('drive.google') ? 'folder' : u.includes('loom.com') ? 'video' : 'doc')}${esc(linkName(u))}${icon('out')}</a>`).join(' ');
  const copyBtn = (t) => `<button type="button" class="pill line sm" data-act="copy" data-text="${esc(t)}">Copy</button>`;
  clientPages.assets = (o) => {
    const a = cfg(o.id).assets, edit = A.editing === 'assets';
    const field = (l, login) => {
      const v = a[l] || '', [user = '', pass = ''] = login ? v || [] : [];
      if (edit) return login ? `<input name="${esc(l)}|u" value="${esc(user)}" placeholder="Email or username" aria-label="${esc(l)} username" autocomplete="off"><input name="${esc(l)}|p" type="password" value="${esc(pass)}" placeholder="Password" aria-label="${esc(l)} password" autocomplete="new-password">` : `<input name="${esc(l)}" value="${esc(v)}" placeholder="Paste a link. Put a space between two." aria-label="${esc(l)}">`;
      if (login) return user || pass ? `${user ? esc(user) + ' ' + copyBtn(user) : ''} ${pass ? `<span>••••••••</span> ${copyBtn(pass)}` : ''}` : none;
      return chips(v) || none;
    };
    page(`<form class="card pad narrow" data-form="assets" data-offer="${o.id}"><div class="row"><h1 class="title">Client Assets</h1><div class="tools">${edit ? '<button type="button" class="pill line" data-act="stopedit">Cancel</button><button class="pill main">Save</button>' : '<button type="button" class="pill main" data-act="edit" data-k="assets">Edit</button>'}</div></div>
      <div class="asset"><span>Offer Name</span><div>${esc(o.name)} ${copyBtn(o.name)}</div></div>
      ${ASSETS.map(([g, list, login]) => `${g ? `<h2 class="group">${g}</h2>` : ''}${login && edit ? '<p class="mute">Everyone invited to this client can see and copy these. They are stored unencrypted on the server.</p>' : ''}${list.map((l) => `<div class="asset"><span>${l}</span><div>${field(l, login)}</div></div>`).join('')}`).join('')}</form>`);
  };
  FORMS.assets = (f, d) => {
    const out = {};
    for (const [, list, login] of ASSETS) for (const l of list) {
      if (login) { const u = f.get(l + '|u').trim(), p = f.get(l + '|p'); if (u || p) out[l] = [u, p]; continue; }
      const v = f.get(l).trim();
      if (v && !v.split(/\s+/).every(safeUrl)) return alert(`${l}: links must start with https://`);
      if (v) out[l] = v;
    }
    if (setCfg(d.offer, { assets: out })) { A.editing = null; render(); }
  };

  // ---------- rep hub ----------
  const HUB = [['Onboarding', ['Start Here', 'Standards', 'Portal Tracking & CRM']], ['Sales SOPs', ['Setter SOPs', 'Closer SOPs']]];
  const START = `! We set a high bar here. This hub exists so there's zero excuse for not knowing something. If it applies to your role, it's in here. Own it.
Everything you need to operate at a high level here lives in this hub.
Expectations, how everything works day to day, and every tool, login, and asset you'll ever need to do your job.
Read it all before you're considered onboarded.
# Then work through it in this order
1. Watch the Standards video. This breaks down exactly how you're expected to perform and the mental frame you operate with here. Non negotiables live in this tab. Watch it before you touch anything else.
2. Watch Portal Tracking & CRM. How we run the CRM and how your numbers get tracked in here. You'll be in this daily, so know it before your first lead.
3. Go through Client Assets. Everything about the offer lives here: social handles, landing page, confirmation page, logins for every tool, and the research doc you're required to fill out.
4. Setters go to Setter SOPs. Closers go to Closer SOPs. Your daily process, responsibilities, and scripts. Mandatory, not reference material.
5. Read Payment Links. Every payment link and how financing works. Do not get to a closing conversation without knowing this tab.
> Fill out the Creator Research Doc in "Client Assets" ASAP`;
  let hubPage = 'Start Here';
  const linkify = (t) => t.split(/(https?:\/\/\S+)/).map((x) => (safeUrl(x) && /^https?:/.test(x) ? `<a class="blue" href="${esc(safeUrl(x))}" target="_blank" rel="noopener">${esc(x)}</a>` : esc(x))).join('');
  const prose = (t) => lines(t).map((l) => (l.startsWith('# ') ? `<h2 class="group">${esc(l.slice(2))}</h2>` : /^[!>] /.test(l) ? `<p class="note3 ${l[0] === '!' ? 'red' : 'green'}">${linkify(l.slice(2))}</p>` : `<p>${linkify(l)}</p>`)).join('');
  clientPages.hub = (o) => {
    const text = cfg(o.id).hub[hubPage] ?? (hubPage === 'Start Here' ? START : ''), edit = A.editing === 'hub';
    page(`<div class="hub"><nav class="card" aria-label="Rep Hub pages">${HUB.map(([g, list]) => `<h2>${g}</h2>${list.map((l) => `<button data-act="hubpage" data-k="${esc(l)}" ${l === hubPage ? 'class="on" aria-current="page"' : ''}>${esc(l)}</button>`).join('')}`).join('')}</nav>
      <form class="card pad" data-form="hub" data-offer="${o.id}"><div class="row"><h1 class="title">${esc(hubPage)}</h1><div class="tools">${edit ? '<button type="button" class="pill line" data-act="stopedit">Cancel</button><button class="pill main">Save</button>' : '<button type="button" class="pill main" data-act="edit" data-k="hub">Edit</button>'}</div></div>
      ${edit ? `<p class="mute">Start a line with # for a heading, ! for a red note or &gt; for a green note. Links become clickable.</p><textarea name="text" rows="22" aria-label="Page text">${esc(text)}</textarea>` : `<div class="prose">${prose(text) || none}</div>`}</form></div>`);
  };
  ACT.hubpage = (d) => { if (A.editing && !confirm('Leave without saving?')) return; A.editing = null; hubPage = d.k; render(); };
  FORMS.hub = (f, d) => { if (setCfg(d.offer, { hub: { ...cfg(d.offer).hub, [hubPage]: f.get('text').trim() } })) { A.editing = null; render(); } };

  // ---------- handoffs ----------
  clientPages.handoffs = (o) => {
    const t = today(), end = C.addDays(t, 14), list = callsFor(o.id).filter((c) => !c.outcome && c.date >= t && c.date <= end).sort(byTime), q = cfg(o.id).questions, sent = list.filter((c) => c.handoff?.sent).length;
    const posts = ['slack', 'discord'].filter((k) => A.links().some((l) => l.offer === o.id && l.service === k)).map((k) => LINKS[k].name), crm = A.links().some((l) => l.offer === o.id && ['ghl', 'close'].includes(l.service));
    const state = (c) => (c.handoff?.sent ? ['green', 'Sent to the closer'] : c.handoff ? ['amber', c.handoff.auto ? 'Written from the setter’s call, not sent yet' : 'Written, not sent yet'] : ['grey', 'Waiting for the setter']);
    page(`<div class="narrow mid"><h1 class="title">Handoffs</h1><section class="card pad mb"><div class="row"><h2>Booked calls</h2><span class="mute">Next two weeks · ${sent} of ${list.length} sent</span></div>
      ${list.map((c) => { const [dot, l] = state(c); return `<div class="hand"><span class="mute num">${day(c.date, { weekday: 'short', month: 'short', day: 'numeric' })}${c.time ? ' · ' + clock(c.time) : ''}</span><b>${esc(c.prospect)}</b><span><i class="dot ${dot}"></i>${l}</span><span class="tools">${c.handoff ? `${posts.length ? `<button class="quiet" data-act="posthand" data-id="${esc(c.id)}">${c.handoff.sent ? 'Send again' : `Send to ${posts.join(' and ')}`}</button>` : ''}<button class="quiet" data-act="sendhand" data-id="${esc(c.id)}">${posts.length ? 'Copy' : c.handoff.sent ? 'Copy again' : 'Copy and mark sent'}</button>` : crm ? `<button class="quiet blue" data-act="autohand" data-id="${esc(c.id)}">Write from setter call</button>` : ''}<button class="quiet" data-act="hand" data-id="${esc(c.id)}">${c.handoff ? 'Edit' : 'Write it'}</button></span></div>`; }).join('') || `<p class="empty">No calls booked in the next two weeks. Add one on <a class="blue" href="#/offers/${o.id}/today">Today</a>.</p>`}</section>
      <section class="card pad row"><h2>Handoff form <span class="mute">${q.length} questions</span></h2><button class="pill line" data-act="questions" data-offer="${o.id}">Edit</button></section>
      <p class="mute note2">${posts.length ? `Handoffs written from a setter’s call are posted to ${posts.join(' and ')} by themselves. You can also write one and send it.` : 'Copying puts the handoff on your clipboard, ready to paste.'} To have them written and posted for you, the king admin connects GoHighLevel or Close, Claude, and Slack or Discord on Integrations. The setter’s calls have to be recorded and transcribed there.</p></div>`);
  };
  ACT.hand = (d) => {
    const c = db.calls.find((x) => x.id === d.id), q = cfg(c.offer).questions;
    openDialog(`Handoff: ${c.prospect}`, q.map((x, i) => `<label class="wide">${esc(x)}<textarea name="q${i}" rows="2" ${i ? '' : 'autofocus'}>${esc(c.handoff?.answers[x] || '')}</textarea></label>`).join(''), (f) => {
      const answers = Object.fromEntries(q.map((x, i) => [x, f.get('q' + i).trim()]).filter((x) => x[1]));
      if (!Object.keys(answers).length) return 'Answer at least one question.';
      if (!saveCall({ ...c, handoff: { answers, sent: false } })) return 'Not saved.';
    });
  };
  ACT.sendhand = async (d, el) => {
    const c = db.calls.find((x) => x.id === d.id);
    await copy([`Handoff: ${c.prospect}`, `${day(c.date, longDay)}${c.time ? ' at ' + clock(c.time) : ''}${c.closer ? ' with ' + c.closer : ''}`, c.phone, c.email, '', ...Object.entries(c.handoff.answers).map(([q, a]) => `${q}\n${a}\n`)].filter((x) => x != null).join('\n'), el);
    saveCall({ ...c, handoff: { ...c.handoff, sent: true }, checks: window.Steps.afterHandoff(c, cfg(c.offer).steps) || c.checks }); render();
  };
  // Runs the automatic handoff for this one call now: finds the setter's call, has Claude write it, posts it and ticks the checklist.
  ACT.autohand = async (d, el) => {
    el.disabled = true; el.textContent = 'Writing…';
    if (await A.saved()) try { const r = await A.api('autohand', { id: d.id }); if (r.problem) alert(`Written from ${r.from || 'the setter'}’s call, but not posted: ${r.problem}`); } catch (e) { alert(e.message); }
    sync(true); render();
  };
  ACT.posthand = async (d, el) => {
    el.disabled = true; el.textContent = 'Sending…';
    if (await A.saved()) try { await A.api('handoff', { id: d.id }); } catch (e) { alert(e.message); }
    sync(true); render();
  };
  ACT.questions = (d) => openDialog('Handoff form', `<label class="wide">One question per line<textarea name="q" rows="14">${esc(cfg(d.offer).questions.join('\n'))}</textarea></label>`, (f) => { const q = lines(f.get('q')); if (!q.length) return 'Keep at least one question.'; if (!setCfg(d.offer, { questions: q })) return 'Not saved.'; });

  // ---------- client tracker ----------
  let trackTab = 'Active';
  clientPages.tracker = (o) => {
    const t = today(), all = callsFor(o.id).filter((c) => c.outcome === 'Closed').sort((a, b) => byTime(b, a)), owed = (c) => Math.max(0, c.revenue - C.paid(c));
    const over = (c) => !!c.ends && c.ends < t, soon = (c) => !!c.ends && !over(c) && c.ends <= C.addDays(t, 30);
    const tabs = { Active: (c) => !over(c), 'Renewing soon': soon, Owing: (c) => owed(c) > 0, Ended: over, Everyone: () => true }, count = (k) => all.filter(tabs[k]).length, list = all.filter(tabs[trackTab]);
    // Red once the date they agreed to pay the rest has come, orange while more is due later, green when it's all paid.
    const state = (c) => (!owed(c) ? (c.revenue || C.paid(c) ? ['green', 'All paid'] : ['grey', 'No deal value yet']) : c.dueOn && c.dueOn <= t ? ['red', 'Due now'] : ['amber', 'More due']);
    if (trackTab === 'Owing') list.sort((a, b) => (state(b)[0] === 'red') - (state(a)[0] === 'red') || (a.dueOn || '9999').localeCompare(b.dueOn || '9999') || byTime(b, a));
    const total = (f) => usdShort(all.reduce((n, c) => n + f(c), 0)), card = (l, v, n) => `<section class="card stat small"><h3>${l}</h3><div class="big num">${v}</div><p class="mute">${n}</p></section>`;
    const full = { month: 'short', day: 'numeric', year: 'numeric' }, plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
    const left = (c) => { if (!c.ends) return 'No end date set'; const n = C.span(t, c.ends) - 1; return n < 0 ? `Ended ${day(c.ends, full)}` : n ? `${plural(n, 'day')} left` : 'Ends today'; };
    const months = (c) => Math.round(C.span(c.date, c.ends) / 30.44);
    const client = (c) => { const [dot, word] = state(c); return `<section class="card client" data-text="${textOf(c)}"><div><b class="name"><i class="dot ${dot}" role="img" aria-label="${word}" title="${word}"></i>${esc(c.prospect)}</b>${c.phone ? `<a class="blue" href="tel:${esc(c.phone.replace(/[^\d+]/g, ''))}">${icon('phone')}${esc(c.phone)}</a>` : ''}${c.email ? `<a href="mailto:${esc(c.email)}">${icon('mail')}${esc(c.email)}</a>` : ''}</div>
      <div><span class="left num ${over(c) ? 'over' : soon(c) ? 'soon' : ''}">${left(c)}</span><span class="mute">Joined ${day(c.date, full)}${c.ends && months(c) > 0 ? ` · ${plural(months(c), 'month')}` : ''}${c.closer ? ` · closed by ${esc(c.closer)}` : ''}</span></div>
      <dl class="num"><dt>Cash</dt><dd>${usdShort(C.paid(c))}</dd><dt>Due</dt><dd class="${owed(c) ? 'neg' : ''}">${usdShort(owed(c))}</dd>${owed(c) ? `<dt>Due on</dt><dd>${c.dueOn ? `<span class="${dot === 'red' ? 'neg' : ''}">${day(c.dueOn, full)}</span>` : `<button class="quiet" data-act="manage" data-id="${esc(c.id)}" aria-label="Set a due date for ${esc(c.prospect)}">Set a date</button>`}</dd>` : ''}<dt>Rev</dt><dd class="mute">${usdShort(c.revenue)}</dd></dl><button class="pill line sm" data-act="manage" data-id="${esc(c.id)}" aria-label="Manage ${esc(c.prospect)}">Manage</button></section>`; };
    page(`<h1 class="title">Client Tracker</h1><div class="stats gapt">${card('Active clients', count('Active'), 'signed and running')}${card('Renewing in 30 days', count('Renewing soon'), count('Renewing soon') ? 'time to talk' : 'nothing due yet')}${card('Cash collected', total(C.paid), 'from every client here, after refunds')}${card('Still owed', total(owed), count('Owing') ? `by ${count('Owing')} ${count('Owing') === 1 ? 'client' : 'clients'}` : 'everyone is paid up')}</div>
      <div class="row head bar">${search('Search a name, email or phone')}<div class="tools">${Object.keys(tabs).map((k) => `<button class="pill ${k === trackTab ? 'chip' : 'line'}" data-act="track" data-k="${k}" aria-pressed="${k === trackTab}">${k} <em>${count(k)}</em></button>`).join('')}</div></div>
      ${list.length ? `<div class="clientlist">${list.map(client).join('')}</div><p class="empty miss" hidden>Nobody matches that search.</p>` : `<p class="empty">${all.length ? 'Nobody in this list.' : 'No clients yet. Every closed call shows up here.'}</p>`}`);
  };
  ACT.track = (d) => { trackTab = d.k; render(); };
  const KINDS = { new: 'New cash', deposit: 'Deposit', remainder: 'Remaining balance', refund: 'Refund' };
  // Cash, due and rev always add up: changing one fills in another.
  const cents = (n) => Math.round(n * 100) / 100, HAND = 'Changed by hand';
  document.addEventListener('input', (e) => {
    const k = e.target.dataset?.square; if (!k) return;
    const f = e.target.form.elements, n = (x) => amount(f[x].value); if (n(k) == null) return;
    if (k === 'due') { if (n('rev') != null) f.cash.value = cents(Math.max(0, n('rev') - n('due'))); } else if (n('rev') != null && n('cash') != null) f.due.value = cents(Math.max(0, n('rev') - n('cash')));
    f.dueOn.closest('label').hidden = !(n('due') > 0); f.paidOn.closest('label').hidden = n('cash') === +f.cash.defaultValue;
  });
  ACT.manage = (d) => {
    const c = db.calls.find((x) => x.id === d.id), seen = callsFor(c.offer).find((x) => x.id === c.id), auto = ready(c.offer).length, was = { cash: cents(C.paid(seen)), rev: cents(seen.revenue) }; was.due = cents(Math.max(0, was.rev - was.cash));
    const list = seen.payments.map((p, i) => ({ i, ...p })).sort((x, y) => x.date.localeCompare(y.date)), word = (p) => (p.byHand ? HAND : p.kind === 'refund' ? 'Refund' : auto ? PAY[p.source].name : KINDS[p.kind]), less = (p) => p.kind === 'refund' || p.amount < 0;
    const money = (k, l) => `<label>${l} ($)<input name="${k}" data-square="${k}" inputmode="decimal" value="${was[k]}"></label>`;
    openDialog(c.prospect, `<div class="wide">${list.map((p) => `<div class="kv"><span>${day(p.date)} · ${word(p)}</span><span><b class="num">${less(p) ? '−' : ''}${usd(Math.abs(p.amount))}</b>${p.byHand || (!auto && !p.atCall) ? ` <button type="button" class="quiet" data-act="delpay" data-id="${esc(c.id)}" data-i="${p.i}">Remove</button>` : ''}</span></div>`).join('') || `<p class="mute">${auto ? 'No payment matches this person yet. If they paid another way, change Cash below.' : 'No payments yet.'}</p>`}</div>
      ${money('cash', 'Cash')}${money('due', 'Due')}${money('rev', 'Rev')}<label hidden>Cash changed on<input type="date" name="paidOn" value="${today()}" max="${today()}"></label>
      <label class="wide" ${was.due ? '' : 'hidden'}>Due on<input type="date" name="dueOn" value="${c.dueOn || ''}"></label><label class="wide">Renews or ends on<input type="date" name="ends" value="${c.ends || ''}"></label>
      ${auto ? '' : `<label>Add a payment ($)<input name="amount" inputmode="decimal"></label><label>Paid on<input type="date" name="date" value="${today()}" max="${today()}"></label>
      <label class="wide">Type<select name="kind">${['remainder', 'deposit', 'new', 'refund'].map((k) => `<option value="${k}">${KINDS[k]}</option>`).join('')}</select></label>`}`, (f) => {
      const now = Object.fromEntries(['cash', 'due', 'rev'].map((k) => [k, f.get(k).trim() ? amount(f.get(k)) : null])), moved = now.cash !== was.cash, n = auto ? 0 : amount(f.get('amount')), date = f.get('date');
      if (Object.values(now).includes(null)) return 'Cash, due and rev must be numbers of 0 or more.';
      if (moved && now.cash > now.rev) return 'Cash can’t be more than rev. Change rev as well.';
      if (cents(Math.max(0, now.rev - now.cash)) !== cents(now.due)) return 'Cash and due have to add up to rev.';
      if (moved && (!f.get('paidOn') || f.get('paidOn') > today())) return 'Pick the day the cash changed, up to today.';
      if (n == null) return 'The payment must be a number above 0.';
      if (n && moved) return 'Change Cash or add a payment, not both.';
      if (n && (!date || date > today())) return 'Pick a payment date up to today.';
      if (n && f.get('kind') === 'refund' && n > was.cash) return `You can’t refund more than the ${usd(was.cash)} they’ve paid.`;
      let payments = c.payments;
      if (moved) { // what counts today is kept, and the difference goes on top
        const first = !seen.payments.some((p) => p.amount > 0 && p.kind !== 'refund'), kept = auto ? [...c.payments.filter((p) => !p.byHand), ...seen.payments.filter((p) => p.byHand).map((p) => ({ date: p.date, amount: p.amount, kind: p.kind, byHand: true }))] : c.payments;
        payments = [...kept, { date: f.get('paidOn'), amount: cents(now.cash - was.cash), kind: first ? (c.plan === 'deposit' ? 'deposit' : 'new') : 'remainder', byHand: true }];
      }
      if (n) payments = [...payments, { date, amount: n, kind: f.get('kind') }];
      if (!saveCall({ ...c, revenue: now.rev === was.rev ? c.revenue : now.rev, dueOn: f.get('dueOn') || '', ends: f.get('ends'), payments })) return 'Not saved.';
    });
  };
  ACT.delpay = (d) => { const c = db.calls.find((x) => x.id === d.id); if (confirm('Remove this payment?') && saveCall({ ...c, payments: c.payments.filter((p, i) => i !== +d.i) })) { render(); ACT.manage(d); } };

  // ---------- team ----------
  const goalsFor = (o, p) => M.goalsFor(cfg(o.id).daily, p);
  ACT.goals = (d) => {
    const o = clientOf(d.offer), p = o.team.find((x) => x.name === d.k), now = goalsFor(o, p), box = (k, l) => `<label>${l}<input name="${k}" inputmode="decimal" value="${now[k] ?? ''}"></label>`;
    openDialog(`KPIs for ${p.name}`, `<p class="mute wide">What they should hit each day. Longer periods multiply it by the number of days. Leave a box empty for no KPI.</p>${box('dials', 'Dials')}${box('answered', 'Connections')}${box('booked', 'Booked calls')}${box('shown', 'Shown calls')}${box('commission', 'Commission ($)').replace('<label>', '<label class="wide">')}`, (f) => {
      const goals = {};
      for (const [k, v] of f) { if (!v.trim()) continue; const n = amount(v); if (n == null) return 'KPIs must be numbers of 0 or more.'; goals[k] = n; }
      if (goals.answered > goals.dials) return 'Connections can’t be more than dials.';
      if (!setClient(o.id, { team: clientOf(o.id).team.map((x) => (x.name === p.name && x.role === p.role ? { ...x, goals } : x)) })) return 'Not saved.';
    });
  };
  const setClient = (id, change) => put('clients', db.clients.map((o) => (o.id === id ? { ...o, ...change } : o)));
  // Admins can log in and see the client, but aren't counted as a setter or closer anywhere.
  const ROLES = [['closer', 'Closer'], ['setter', 'Setter'], ['admin', 'Admin']], crew = (o) => o.team.filter((p) => p.role !== 'admin');
  clientPages.team = (o) => {
    // Only the app they use. Discord until one is connected.
    const uses = (a) => A.links().some((l) => l.offer === o.id && l.service.startsWith(a)), apps = ['discord', 'slack'].filter((a) => uses(a) || (a === 'discord' && !uses('slack')));
    const last = (p) => callsFor(o.id).filter((c) => c.outcome && c[p.role] === p.name).map((c) => c.date).sort().at(-1);
    const row = (p, i) => `<tr><td>${esc(p.name)}</td><td class="l"><select class="in" data-change="member" data-offer="${o.id}" data-i="${i}" data-k="role" aria-label="Role for ${esc(p.name)}">${ROLES.map(([k, l]) => `<option value="${k}" ${p.role === k ? 'selected' : ''}>${l}</option>`).join('')}</select></td><td class="l"><input class="in" type="email" value="${esc(p.email || '')}" data-change="member" data-offer="${o.id}" data-i="${i}" data-k="email" placeholder="Email" aria-label="Email for ${esc(p.name)}"></td><td class="l login" data-login="${i}">${window.People.cell(o, p, i)}</td><td class="l">${p.role === 'admin' ? '<span class="mute">—</span>' : `<input class="in short" inputmode="decimal" value="${p.rate ?? ''}" data-change="member" data-offer="${o.id}" data-i="${i}" data-k="rate" placeholder="0" aria-label="Commission percent for ${esc(p.name)}"> %`}</td>${apps.map((a) => `<td class="l"><input class="in" value="${esc(p[a] || '')}" data-change="member" data-offer="${o.id}" data-i="${i}" data-k="${a}" size="13" placeholder="To tag them" aria-label="${a === 'slack' ? 'Slack' : 'Discord'} ID for ${esc(p.name)}"></td>`).join('')}<td class="l mute">${p.role === 'admin' ? '—' : last(p) ? day(last(p)) : 'No calls logged yet'}</td><td><button class="quiet" data-act="delmember" data-offer="${o.id}" data-i="${i}" aria-label="Remove ${esc(p.name)}">Remove</button></td></tr>`;
    page(`<h1 class="title">Team</h1><section class="card pad offerbox mb gapt">${badge(o)}<div><label class="mute">Client name<input class="in" value="${esc(o.name)}" data-change="rename" data-offer="${o.id}" maxlength="60"></label><div class="tools"><label class="quiet file">Upload picture<input type="file" accept="image/png,image/jpeg,image/webp" data-change="logo" data-offer="${o.id}"></label>${o.logo ? `<button class="quiet" data-act="nologo" data-offer="${o.id}">Remove picture</button>` : ''}</div></div></section>
      <section class="card mb"><div class="cardhead"><h3 class="blue">Team</h3></div><div class="cardbody"><form class="inline" novalidate data-form="member" data-offer="${o.id}"><input name="name" placeholder="Name" aria-label="Name" maxlength="40"><input name="email" type="email" placeholder="Email" aria-label="Email" maxlength="200"><select name="role" aria-label="Role">${ROLES.map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select><button class="pill main">Add and invite</button></form><p class="mute gapt">They get an email with a link to create their password, and can only see ${esc(o.name)}.</p></div>
      ${o.team.length ? `<div class="scroll"><table data-team><thead><tr><th>Name</th><th class="l">Role</th><th class="l">Email</th><th class="l">Login</th><th class="l">Commission</th>${apps.map((a) => `<th class="l">${a === 'slack' ? 'Slack' : 'Discord'} ID</th>`).join('')}<th class="l">Last call logged</th><th></th></tr></thead><tbody>${o.team.map(row).join('')}</tbody></table></div><p class="mute cardbody">${apps.includes('discord') ? 'A Discord ID lets posts tag that person. In Discord, turn on Developer Mode under User Settings, Advanced. Then right-click the person and choose Copy User ID. ' : ''}${apps.includes('slack') ? 'A Slack ID lets posts tag that person. In Slack, open their profile, click the three dots and choose Copy member ID.' : ''}</p>` : ''}</section>
      <section class="card pad row"><div><h2>Delete this client</h2><p class="mute">Removes ${esc(o.name)} and everything logged for them.</p></div><button class="pill line danger2" data-act="delclient" data-offer="${o.id}">Delete client</button></section>`);
    if (o.team.length) window.People.fill(o);
  };
  const goodEmail = (e) => /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(e), usedEmail = (team, e, but) => team.find((p, i) => i !== but && (p.email || '').toLowerCase() === e.toLowerCase());
  // Nobody is added unless their invite went through, so a mistyped email can be put right first.
  FORMS.member = async (f, d) => {
    const p = { name: f.get('name').trim(), role: f.get('role'), email: f.get('email').trim().toLowerCase() }, team = clientOf(d.offer).team, button = $('[data-form=member] button');
    if (button.disabled) return;
    const problem = !p.name ? 'Add their name.' : !goodEmail(p.email) ? 'Add a valid email address for their invite.' : usedEmail(team, p.email) ? `${usedEmail(team, p.email).name} already uses that email.` : teamProblem([...team, p]);
    if (problem) return alert(problem);
    button.disabled = true; button.textContent = 'Sending…';
    const r = await window.People.letIn(d.offer, p);
    if (r.error) { button.disabled = false; button.textContent = 'Add and invite'; return alert(r.error); }
    setClient(d.offer, { team: [...clientOf(d.offer).team, p] }); render(); window.People.told(p, r);
  };
  CHANGE.member = (v, d) => {
    const val = d.k === 'rate' ? amount(v) : v.trim();
    if (d.k === 'rate' && (val == null || val > 100)) { alert('Commission must be between 0 and 100.'); return render(); }
    if (d.k === 'slack' && val && !/^[UW][A-Z0-9]{6,20}$/.test(val)) { alert('A Slack ID looks like U01ABC2DEF3, not a username. Open the person’s profile in Slack, click the three dots and choose Copy member ID.'); return render(); }
    if (d.k === 'discord' && val && !/^\d{15,22}$/.test(val)) { alert('A Discord ID is a long number, not a username. Right-click the person in Discord and choose Copy User ID.'); return render(); }
    if (d.k === 'email' && val && (!goodEmail(val) || usedEmail(clientOf(d.offer).team, val, +d.i))) { alert(goodEmail(val) ? 'Someone else on the team already uses that email.' : 'Enter a valid email address.'); return render(); }
    setClient(d.offer, { team: clientOf(d.offer).team.map((p, i) => (i === +d.i ? { ...p, [d.k]: val } : p)) }); render();
  };
  ACT.delmember = async (d) => {
    const o = clientOf(d.offer), p = o.team[+d.i], out = window.People.sees(d.offer, p);
    if (!confirm(`Remove ${p.name} from the team? Their logged calls stay.${out ? ` Their login will no longer open ${o.name}.` : ''}`)) return;
    if (out) { const error = await window.People.letOut(d.offer, p); if (error) return alert(error); }
    setClient(d.offer, { team: clientOf(d.offer).team.filter((x) => x.name !== p.name) }); render();
  };
  CHANGE.rename = (v, d) => {
    const name = v.trim();
    if (!name || db.clients.some((o) => o.id !== d.offer && o.name.toLowerCase() === name.toLowerCase())) alert(name ? 'You already have a client with that name.' : 'The client needs a name.'); else setClient(d.offer, { name });
    render();
  };
  CHANGE.logo = async (v, d, el) => {
    try {
      const img = await createImageBitmap(el.files[0]), c = document.createElement('canvas'), side = Math.min(img.width, img.height);
      c.width = c.height = 128; // small enough to store in the browser
      c.getContext('2d').drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, 128, 128);
      setClient(d.offer, { logo: c.toDataURL('image/png') }); render();
    } catch { alert('That file couldn’t be read as a picture.'); }
  };
  ACT.nologo = (d) => { setClient(d.offer, { logo: '' }); render(); };
  ACT.delclient = (d) => {
    const o = clientOf(d.offer), n = db.calls.filter((c) => c.offer === o.id).length;
    openDialog(`Delete ${o.name}?`, `<p class="mute wide">This deletes the client${n ? `, their ${n} ${n === 1 ? 'call' : 'calls'}` : ''} and all of their payments, leads, scorecards, assets and settings, for everyone. It can’t be undone.</p>`, () => removeClient(o), '', 'Delete client');
    $('.main', dialog).classList.add('red');
    $('.actions .line', dialog).focus(); // Enter cancels unless Delete is chosen
  };
  const removeClient = (o) => {
    const keep = (map, test) => Object.fromEntries(Object.entries(map).filter(([k]) => !test(k))), mine = (k) => k.startsWith(o.id + '|');
    put('calls', db.calls.filter((c) => c.offer !== o.id)); put('leads', db.leads.filter((l) => l.offer !== o.id));
    put('entries', keep(db.entries, mine)); put('funnel', keep(db.funnel, mine)); put('ended', keep(db.ended, (k) => k.split('|')[1] === o.id)); put('settings', keep(db.settings, (k) => k === o.id));
    put('clients', db.clients.filter((x) => x.id !== o.id));
    if (location.hash.startsWith(`#/offers/${o.id}/`)) location.hash = '#/';
  };

  // ---------- integrations ----------
  const PAY = {
    stripe: { name: 'Stripe', how: 'In the client’s Stripe, go to Developers, API keys, Create restricted key. Set “Charges and Refunds” to Read and leave the rest on None. It starts with rk_live_.' },
    whop: { name: 'Whop', how: 'In the client’s Whop dashboard, go to Developer, Account API Keys, Create. Allow payment:basic:read and member:email:read. Without the email one, payments can’t be matched to bookings.' },
    commas: { name: 'Commas', how: 'In the client’s Commas dashboard, go to Account, API Keys, and create a key. It only needs the checkout-sessions scope.' },
  };
  const ONLY = ['only', 'Only these calendars', 'Leave empty for all of them', 'If some calendars aren’t sales calls, such as onboarding, type the words that are in the names of the ones that are. Separate them with commas.'];
  // fields: [name, label, placeholder, help]. what: shown before connecting. now: how it works until then.
  const slackHow = (channel) => `At api.slack.com/apps, create an app once and turn on Incoming Webhooks. Then choose Add New Webhook, pick ${channel} and copy its URL. Use the same app for every channel. Connecting posts one short test message there.`;
  const LINKS = {
    ...PAY,
    calendly: { name: 'Calendly', what: 'Puts booked calls on Today', now: 'add calls by hand on Today', key: 'personal access token', how: 'In Calendly, go to Integrations & apps, API & webhooks, and make a personal access token with users:read, event_types:read and scheduled_events:read. Use an admin’s login, so it covers every closer. Next, you’ll pick which events to bring in.', events: true },
    ghl: { name: 'GoHighLevel', what: 'Brings in booked calls, leads, dials and setter calls', now: 'add leads and calls by hand', key: 'private integration token', how: 'In the client’s sub-account, go to Settings, Private Integrations, Create. Allow View for Calendars, Calendar Events, Contacts, Conversation Messages, Users and Locations. It starts with pit-.', fields: [['location', 'Location ID', 'From the address bar, after /location/'], ONLY] },
    close: { name: 'Close', what: 'Brings in booked calls, leads, dials and setter calls', now: 'add leads by hand and type in dials', key: 'API key', how: 'In Close, go to Settings, Developer, API Keys, and make one. Use a login that can see every lead and call. It starts with api_.', fields: [ONLY] },
    fathom: { name: 'Fathom', what: 'Logs closing calls from the recording', now: 'log calls with the Log a call button', key: 'API key', how: 'In Fathom, go to User Settings, API Access, and make a key. It reads that person’s recordings and any shared with their team, so closers need to share theirs. Claude has to be connected too: it reads the call and picks the outcome. A booked call with no recording is marked as a no-show.' },
    slack: { name: 'Slack', row: '#automated-handoff', what: 'Posts handoffs to your Slack channel', now: 'copy handoffs from the Handoffs page', key: 'webhook URL', how: slackHow('#automated-handoff') },
    discord: { name: 'Discord', row: '#automated-handoff', what: 'Posts handoffs to your Discord channel', now: 'copy handoffs from the Handoffs page', key: 'webhook URL', how: 'In #automated-handoff, go to Edit Channel, Integrations, Webhooks, New Webhook, Copy Webhook URL. Each channel has its own. Connecting posts one short test message there.' },
    discordops: { name: '#sales-ops', what: 'Posts bookings, cancellations, no-shows and results', live: 'Posting every calendar change', now: 'nothing is posted', key: 'webhook URL', how: 'In #sales-ops, go to Edit Channel, Integrations, Webhooks, New Webhook, Copy Webhook URL. Each channel has its own. Connecting posts one short test message there.' },
    discordboard: { name: '#leaderboard-updates', what: 'Posts the $500 race and today’s KPIs', live: 'Posting the table at 7 PM ET, and new leaders', now: 'nothing is posted', key: 'webhook URL', how: 'In #leaderboard-updates, go to Edit Channel, Integrations, Webhooks, New Webhook, Copy Webhook URL. Each channel has its own. Connecting posts one short test message there.', preview: true },
    discordcal: { name: '#tomorrow-calendar', what: 'Short reminders to fill and confirm tomorrow', live: 'Short reminders, 9 AM to 11 PM ET', now: 'nothing is posted', key: 'webhook URL', how: 'In #tomorrow-calendar, go to Edit Channel, Integrations, Webhooks, New Webhook, Copy Webhook URL. Each channel has its own. Connecting posts one short test message there. Set how many confirmed calls you want on Scorecards, under Overall team.', preview: true },
    discordwins: { name: '#wins', what: 'Posts closes and setters who hit every KPI', live: 'Posting wins as they happen', now: 'nothing is posted', key: 'webhook URL', how: 'In #wins, go to Edit Channel, Integrations, Webhooks, New Webhook, Copy Webhook URL. Each channel has its own. Connecting posts one short test message there.' },
    discordalerts: { name: 'Discord #org-notis', row: '#org-notis', what: 'Posts when something in the portal stops working', live: 'Posting problems, and when they’re fixed', now: 'problems only show here', key: 'webhook URL', how: 'In #org-notis, go to Edit Channel, Integrations, Webhooks, New Webhook, Copy Webhook URL. This one covers every client: it posts when a connection breaks, a key is refused or a plan runs out, and again when it’s working. Connecting posts one short test message there.', shared: true },
    claude: { name: 'Claude', what: 'Reads calls to log outcomes and write handoffs', now: 'log outcomes and write handoffs by hand', key: 'API key', how: 'At platform.claude.com, go to API Keys and create one, and add some credit under Billing. You only do this once: it covers every client. Expect roughly 10 cents for an hour-long call, charged by Anthropic.', shared: true },
    discordeod: { name: '#eod-sales-overview', what: 'Posts the day’s results, everyone’s numbers and tomorrow’s focus', live: 'Posting at 7 PM ET', now: 'nothing is posted', key: 'webhook URL', how: 'In #eod-sales-overview, go to Edit Channel, Integrations, Webhooks, New Webhook, Copy Webhook URL. Each channel has its own. Connecting posts one short test message there.', preview: true },
    cloudtalk: { name: 'CloudTalk', what: 'Counts each setter’s dials and connections from the dialler', now: 'dials come from GoHighLevel or Close', keyLabel: 'Access Key ID', how: 'In CloudTalk, go to Settings, API Keys, and click Add API Key. An admin has to do this, and the account needs the Essential plan or higher. Copy the Access Key ID and the Access Key Secret: the secret is only shown once. Each setter’s name or email in CloudTalk has to match the Team page. Once connected, dials and connections come from CloudTalk instead of the CRM.', fields: [['secret', 'Access Key Secret', '', '']] },
    meta: { name: 'Meta Ads', what: 'Brings in spend, CPM, CTR, clicks, hook rate and page visits', now: 'type them into Funnel metrics', key: 'access token', how: 'In Meta Business Settings, go to Users, System Users. Give one access to the client’s ad account, then generate a token with ads_read that never expires. Every campaign in the account is counted.', fields: [['account', 'Ad account ID', 'The long number in Ads Manager']] },
    typeform: { name: 'Typeform', what: 'Counts applications started and submitted', now: 'type them into Funnel metrics', key: 'personal access token', how: 'In Typeform, go to Settings, Personal tokens, and make one with Forms: Read and Responses: Read.', fields: [['form', 'Application form link', 'Leave empty if it’s the only form']] },
    custom: { name: 'Custom page or form', what: 'Counts page views, form starts, each question answered and submits on your own site', now: 'type them into Funnel metrics', key: 'site code', fields: [['page', 'Page address', 'https://…', 'Optional. Just so you know which page this is.']] },
    vturb: { name: 'VTurb', what: 'Tracks VSL visits, plays and how far people watch', now: 'type them into Funnel metrics', key: 'Analytics API key', how: 'Go to app.vturb.com/settings/analytics-api, generate a key and copy it. A token that starts with vt_ is for managing videos and won’t work here.', fields: [['video', 'Sales video name', 'As it’s called in VTurb'], ['confirm', 'Confirmation video name', 'Optional']] },
  };
  // Slack has the same channels as Discord.
  const CHANNELS = ['ops', 'board', 'cal', 'wins', 'eod'], inApp = (app) => [app, ...CHANNELS.map((k) => app + k)];
  for (const k of CHANNELS) { const s = LINKS['discord' + k]; LINKS['slack' + k] = { ...s, name: `Slack ${s.name}`, row: s.name, how: slackHow(s.name) }; LINKS['discord' + k] = { ...s, name: `Discord ${s.name}`, row: s.name }; }
  const GROUPS = [['Sales team', ['calendly', 'ghl', 'close', 'cloudtalk', 'fathom']], ['Front end / funnel', ['meta', 'typeform', 'vturb', 'custom']], ['Organisation', ['claude', 'discordalerts']], ['Discord channels', inApp('discord')], ['Slack channels', inApp('slack')]];
  const linkOf = (o, k) => A.links().find((x) => x.offer === (LINKS[k].shared ? '*' : o.id) && x.service === k);
  const PUSH = ['claude', 'discordalerts', ...inApp('discord'), ...inApp('slack')], wordOf = (k) => (k !== 'claude' && PUSH.includes(k) ? 'webhook' : 'key');
  const serviceRow = (o, k) => {
    const s = LINKS[k], l = linkOf(o, k), pay = Object.hasOwn(PAY, k), push = PUSH.includes(k), n = db.payments.filter((p) => p.offer === o.id && p.source === k && p.amount).length, has = (x) => !!linkOf(o, x);
    const going = pay ? `${num(n)} ${n === 1 ? 'payment' : 'payments'} in. Checked every minute` : k === 'claude' ? 'Reading calls for every client' : push ? s.live || 'Handoffs are posted here' : k === 'fathom' && !has('claude') ? 'Reading recordings. Connect Claude to log outcomes from them' : ['ghl', 'close'].includes(k) && (has('calendly') || (k === 'close' && has('ghl'))) ? `Leads and dials. Booked calls come from ${has('calendly') ? 'Calendly' : 'GoHighLevel'}` : k === 'custom' ? 'Counts arrive as people visit. Added up every 10 minutes' : k === 'cloudtalk' ? 'Dials and connections, checked every minute. Leads and bookings still come from your CRM' : 'Checked every minute';
    const says = !l ? s.what || 'Brings in payments and refunds' : l.error ? `<span class="neg">${esc(l.error)}</span>` : l.ready ? going : pay ? `Bringing in past payments: ${num(n)} so far` : k === 'fathom' ? 'Bringing in the last 4 days' : 'Bringing in the last two weeks';
    // What today's read of the CRM saw: calls by who made them. A caller who matches nobody on the Team page can't be counted.
    const seen = l?.extra?.calls?.day === today() && l.extra.calls, who = (x) => (!x[0] ? '<span class="neg">no user on the call</span>' : !x[2] ? `<span class="neg">${esc(x[0])} (not on the Team page)</span>` : x[3] !== 'setter' ? `${esc(x[2])} (${esc(x[3] || 'not a setter')}, not counted)` : esc(x[2]));
    const today2 = seen ? `<small class="mute callers">Today: ${num(seen.out)} outbound ${seen.out === 1 ? 'call' : 'calls'} read${seen.people.length ? ' · ' + seen.people.map((x) => `${who(x)} ${num(x[1])}`).join(' · ') : ''}${seen.leads ? ` · ${seen.rung} of ${seen.leads} new leads rung` : ''}</small>` : '';
    const attrs = `data-offer="${o.id}" data-k="${k}"`, word = wordOf(k);
    return `<div class="service pay${s.row ? ' chan' : ''}"><b><i class="dot ${!l ? 'grey' : l.error ? 'red' : l.ready ? 'green' : 'amber'}"></i>${s.row || s.name}</b><span>${says}${today2}</span><span class="mute">${l ? `${l.extra?.label ? esc(l.extra.label) + ' · ' : ''}${l.extra?.pick ? `${l.extra.pick.length} ${l.extra.pick.length === 1 ? 'event' : 'events'} · ` : ''}${word === 'key' ? 'Key' : 'Webhook'} ending ${esc(l.hint)}` : `For now: ${s.now || 'add payments by hand'}`}</span><span class="tools">${l ? `${k === 'custom' ? `<button class="pill main" data-act="sitecode" ${attrs}>Get the code</button>` : ''}<button class="pill line" data-act="payedit" aria-label="Edit ${s.name}" ${attrs}>Edit</button>` : `<button class="pill main" data-act="paykey" ${attrs}>Connect</button>`}</span></div>`;
  };
  // People who paid but have no call under the same email or phone.
  function matchList(o) {
    const { unmatched, other } = sales(o.id), left = Object.entries(other);
    const calls = db.calls.filter((c) => c.offer === o.id && !['Cancelled', 'Rescheduled'].includes(c.outcome)).sort((a, b) => byTime(b, a)).slice(0, 300);
    return `${left.length ? `<p class="mute gapt">Not counted, because totals are in US dollars: ${left.map(([c, n]) => `${n} in ${esc(c)}`).join(', ')}.</p>` : ''}${unmatched.length ? `<section class="card pad gapt"><h2 class="blue">Payments without a booking</h2><p class="mute">These already count in the client’s totals. Matching one to a call also credits the closer and setter.</p>
      ${unmatched.slice(0, 20).map((p) => `<div class="service match"><b>${esc(p.name || p.email || 'No name')}</b><span>${esc(p.email || 'No email')}</span><span class="num">${usd(p.total)} · last paid ${day(p.date)}</span><select class="pill chip" data-change="payer" data-offer="${o.id}" data-k="${esc(p.key)}" aria-label="Match ${esc(p.name || p.email || 'this payment')} to a call"><option value="">Match to a call</option><option value="none">Didn’t come from a call</option>${calls.map((c) => `<option value="${esc(c.id)}">${esc(c.prospect)} · ${day(c.date)}</option>`).join('')}</select></div>`).join('')}${unmatched.length > 20 ? `<p class="mute gapt">And ${unmatched.length - 20} more.</p>` : ''}</section>` : ''}`;
  }
  CHANGE.payer = (v, d) => { if (v) { setCfg(d.offer, { payers: { ...cfg(d.offer).payers, [d.k]: v } }); render(); } };
  const bringIn = async (d, now) => { let bad; try { bad = (await bring(d.offer, d.k, now)).error; } catch (e) { bad = e.message; } if (bad) alert(bad); await sync(true); return !bad; };
  ACT.paynow = async (d, el) => { const b = el.querySelector('b'); el.disabled = true; b.textContent = 'Updating…'; const good = await bringIn(d, true); el.disabled = false; b.textContent = good ? 'Up to date' : 'Update now'; };
  ACT.postnow = async (d, el) => { const b = el.querySelector('b'); el.disabled = true; b.textContent = 'Posting…'; try { await A.api('announce', { offer: d.offer, service: d.k }); b.textContent = 'Posted'; } catch (e) { b.textContent = 'Post now'; alert(e.message); } el.disabled = false; sync(true); };
  // Who the CRM or dialler has as users, who each is matched to on the Team page, and whether their calls are being counted.
  function usersOf(d) {
    const l = linkOf(clientOf(d.offer), d.k), c = l?.extra?.calls; if (!c?.users?.length) return '';
    const isToday = c.day === today(), status = ([, , team, role, n]) => (!team ? ['red', 'Not on the Team page', 'Their calls aren’t counted. Add them on Team with the same name or email.'] : role !== 'setter' ? ['grey', `${esc(team)} · ${role === 'closer' ? 'Closer' : esc(role || 'not a setter')}`, 'Only setters’ calls count as dials.'] : ['green', `${esc(team)} · Setter`, n ? 'Reading their calls' : 'Matched. No calls today yet']);
    return `<div class="wide crmusers"><p class="sub">${esc(LINKS[d.k].name)} users</p><p class="mute">${isToday ? `Today so far: ${num(c.out)} outbound ${c.out === 1 ? 'call' : 'calls'} read.` : `From the last read, on ${day(c.day)}.`}${c.nobody ? ` <span class="neg">${num(c.nobody)} had no user on them, so nobody gets them.</span>` : ''}</p>
      <table><thead><tr><th>User</th><th class="l">Connected to</th><th class="l">Calls ${isToday ? 'today' : ''}</th></tr></thead><tbody>${c.users.map((u) => { const [dot, who, note] = status(u); return `<tr><td><b>${esc(u[0] || u[1])}</b>${u[1] && u[0] ? `<small class="mute">${esc(u[1])}</small>` : ''}</td><td class="l"><i class="dot ${dot}"></i>${who}<small class="mute">${note}</small></td><td class="l num">${num(u[4])}${u[4] ? `<small class="mute">${num(u[5])} answered</small>` : ''}</td></tr>`; }).join('')}</tbody></table></div>`;
  }
  // One place for everything about a connected service: its events, an update, a new key, or disconnecting.
  ACT.payedit = async (d) => {
    const s = LINKS[d.k], row = (act, label, note, cls = '') => `<button type="button" class="${cls}" data-act="${act}" data-offer="${esc(d.offer)}" data-k="${d.k}"><b>${label}</b><span>${note}</span></button>`;
    let list = null;
    openDialog(`Edit ${s.name}`, `${s.events ? '<div class="wide" id="events"><p class="mute" role="status">Loading your events…</p></div>' : ''}${usersOf(d)}<div class="wide rows">${PUSH.includes(d.k) ? (s.preview ? row('postnow', 'Post now', `See today’s message in ${d.k.startsWith('slack') ? 'Slack' : 'Discord'}`) : '') : row('paynow', 'Update now', 'Check for anything new')}${row('paykey', `Replace ${wordOf(d.k)}`, s.fields ? 'Or change its settings' : 'Use a different one')}${row('payoff', 'Disconnect', `Stop using it for ${s.shared ? 'every' : 'this'} client`, 'danger2')}</div>`, async () => {
      if (!list) return;
      const on = list.filter((x, i) => ticks()[i].checked); if (!on.length) return 'Tick at least one event.';
      if (list.every((x) => x.on === on.includes(x))) return;
      try { await A.api('choose', { offer: d.offer, service: d.k, pick: on.length === list.length ? [] : on.map(({ id, name }) => ({ id, name })) }); } catch (e) { return e.message; }
      sync(true).then(() => bringIn(d));
    }, '', s.events ? 'Save' : 'Done');
    if (!s.events) return;
    const box = document.querySelector('#events');
    try {
      const r = await A.api('events', { offer: d.offer, service: d.k }); if (!box.isConnected) return;
      if (!r.events.length) { box.innerHTML = '<p class="mute">No events found in this account yet.</p>'; return; }
      box.innerHTML = `<div class="ehead"><b>Events to bring in</b><button type="button" class="quiet" data-act="payall"></button></div><div class="ticks">${r.events.map((x) => `<label><input type="checkbox" ${x.on ? 'checked' : ''}><span><b>${esc(x.name)}</b>${x.note ? `<small>${esc(x.note)}</small>` : ''}</span></label>`).join('')}</div>
        <p class="mute">Tick them all to include events you make later too. Calls from events you untick are taken off, unless someone has worked on them.</p>${r.partial ? '<p class="mute">This key only shows events with recent or upcoming bookings. To see every event, replace it with one that also has event_types:read.</p>' : ''}`;
      list = r.events; box.onchange = tally; tally();
    } catch (e) { if (box.isConnected) box.innerHTML = `<p class="neg">${esc(e.message)}</p>`; }
  };
  const ticks = () => [...document.querySelectorAll('#events input')], tally = () => { document.querySelector('#events .ehead button').textContent = ticks().every((x) => x.checked) ? 'Untick all' : 'Tick all'; };
  ACT.payall = () => { const all = ticks().every((x) => x.checked); ticks().forEach((x) => { x.checked = !all; }); tally(); };
  ACT.payoff = (d) => {
    const n = LINKS[d.k].name, pay = Object.hasOwn(PAY, d.k), client = esc(clientOf(d.offer)?.name || '');
    openDialog(`Disconnect ${n}?`, `<p class="mute wide">${pay ? `This deletes the saved key and removes ${n}’s payments from ${client}’s numbers.` : d.k === 'discordalerts' ? 'This deletes the saved webhook. Problems stop being posted there and only show on this page.' : d.k === 'claude' ? 'This deletes the saved key for every client. Calls stop being logged and handoffs stop being written until you connect it again.' : wordOf(d.k) === 'webhook' ? `This deletes the saved webhook. ${client}’s updates stop being posted there.` : `This deletes the saved key and stops updates. Everything already brought in stays.`} Nothing changes in ${n} itself. You can connect it again later.</p>`, async () => {
      try { await A.api('disconnect', { offer: d.offer, service: d.k }); } catch (e) { return e.message; } sync(true);
    }, '', 'Disconnect');
  };
  // A custom page has no account to sign in to. The portal makes a site code, and the page sends its counts with it.
  const siteCode = () => 'site_' + [...crypto.getRandomValues(new Uint8Array(12))].map((b) => b.toString(16).padStart(2, '0')).join('');
  const customConnect = (d, s, old) => openDialog(`${old.site ? 'New code for' : 'Connect'} ${s.name}`, `<p class="mute wide">For a landing page or application form built on your own site. Connecting makes a short piece of code for this client. Whoever built the page adds it, and the page starts counting.</p><label class="wide">Page address<input name="page" value="${esc(old.page || '')}" placeholder="https://…" maxlength="200" autocomplete="off"></label>${old.site ? '<p class="mute wide">This makes a new code. The page will need the new code, and counts sent with the old one stop.</p>' : ''}`, async (f) => {
    try { await A.api('connect', { offer: d.offer, service: 'custom', key: siteCode(), extra: { page: f.get('page') } }); } catch (e) { return e.message; }
    sync(true).then(() => ACT.sitecode(d));
  }, '', old.site ? 'Make a new code' : 'Connect');
  ACT.sitecode = (d) => {
    const l = linkOf(clientOf(d.offer), 'custom'); if (!l) return;
    const code = `<script src="${location.origin}/track.js" data-site="${l.extra.site}" defer></script>`;
    openDialog('Add this to your page', `<p class="mute wide">Send this to whoever built the page. It goes just before &lt;/body&gt; on the landing page and on the form page.</p><textarea class="wide code" readonly rows="3" aria-label="Code for the page">${esc(code)}</textarea>
      <ol class="wide steps"><li><b>Page views, form starts and submits</b> count on their own for a normal HTML form.</li><li><b>Drop-off by question:</b> put <code>data-question="Monthly income"</code> on each question (or its label is used). Questions are counted in the order they appear.</li><li><b>Forms built in React or with several steps</b> may not use a normal submit. Then the page calls <code>paidcoaching.track('step', { step: 'Monthly income', n: 3 })</code> as each question is answered, and <code>paidcoaching.track('submit', { answers: { 'Monthly income': '$5k-$10k' } })</code> when it’s sent, with the options picked.</li><li><b>Lead DNA:</b> on submit, the options picked (radio buttons, tick boxes, drop-downs) are sent too, so the Lead DNA page can show who is applying. To turn that off, add <code>data-answers="off"</code> to the script.</li></ol>
      <p class="mute wide">Bookings come from your calendar connection, so page view to booking rate works once Calendly or GoHighLevel is connected. Nothing typed is ever sent: no names, emails, phone numbers or written answers. Counts arrive every 10 minutes.</p>`, () => {}, '<button type="button" class="pill line" data-act="copycode">Copy code</button>', 'Done');
    $('dialog [data-act=close]').remove();
  };
  ACT.copycode = (d, b) => { const t = $('dialog textarea.code'); navigator.clipboard.writeText(t.value).then(() => { b.textContent = 'Copied'; }, () => { t.select(); }); };
  ACT.paykey = async (d) => {
    let setup; try { setup = await A.api('setup', {}); } catch (e) { return alert(e.message); }
    const s = LINKS[d.k], old = linkOf(clientOf(d.offer), d.k)?.extra || {}, word = s.key || 'API key';
    if (d.k === 'custom' && setup.ready) return customConnect(d, s, old);
    if (!setup.ready) {
      return openDialog('One setup step first', `<p class="mute wide">Keys are encrypted with a secret that only Vercel holds. Add it once and it covers every client and service.</p>
        <ol class="wide steps"><li>In Vercel, open this project, then Settings, Environment Variables.</li><li>Add the name and value below and save.</li><li>Redeploy, then come back here and connect ${s.name}.</li></ol>
        <label class="wide">Name<input readonly value="CONNECTIONS_KEY"></label><label class="wide">Value<input readonly name="value" value="${esc(setup.value)}"></label><p class="mute wide">Don’t change it later, or every key has to be connected again.</p>`, () => {}, '', 'Done');
    }
    openDialog(`${linkOf(clientOf(d.offer), d.k) ? `Replace ${wordOf(d.k)} for` : 'Connect'} ${s.name}`, `<p class="mute wide">${s.how}</p><label class="wide">${s.name} ${s.keyLabel || word}<input name="key" type="password" autocomplete="off" spellcheck="false" autofocus></label>${(s.fields || []).map(([k, l, ph, help]) => `<label class="wide">${l}<input name="${k}"${k === 'secret' ? ' type="password"' : ` value="${esc(old[k] || '')}"`} placeholder="${ph}" autocomplete="off" spellcheck="false" maxlength="200"></label>${help ? `<p class="mute wide">${help}</p>` : ''}`).join('')}<p class="mute wide">The ${word} is tested, then encrypted. After that nobody can read it back, including you.</p>`, async (f) => {
      try { await A.api('connect', { offer: d.offer, service: d.k, key: f.get('key'), extra: Object.fromEntries((s.fields || []).map(([k]) => [k, f.get(k)])) }); } catch (e) { return e.message; }
      sync(true).then(() => (PUSH.includes(d.k) ? null : s.events ? ACT.payedit(d) : bringIn(d)));
    }, '', 'Connect');
  };
  ACT.copyold = async () => {
    if (!confirm('Copy everything from the old Neon database into this one? Calls, clients and settings from Neon replace the same ones here. It can only run once.')) return;
    try { const { counts } = await A.api('copyold', {}); await A.sync(true); render(); alert(`Copied: ${counts.items} calls, clients and settings, ${counts.users} people (you stay as you are) and ${counts.connections} connections.`); } catch (e) { alert(e.message); }
  };
  clientPages.integrations = (o) => page(`<h1 class="title">Integrations</h1><p class="mute gapt">${ready(o.id).length ? 'Cash, units and AOV come from the payment services connected here. Cash typed in by hand is left out, so nothing counts twice.' : 'No payment service is connected yet, so cash is added by hand.'}</p>
    <section class="card pad gapt"><h2 class="blue">Payments</h2>${Object.keys(PAY).map((k) => serviceRow(o, k)).join('')}</section>${matchList(o)}
    ${GROUPS.map(([g, list]) => `<section class="card pad gapt"><h2 class="blue">${g}</h2>${list.map((k) => serviceRow(o, k)).join('')}${list.includes('vturb') ? '<div class="service pay chan"><b><i class="dot grey"></i>Trakyo</b><span>Shows which ad each lead came from</span><span class="mute">No public Trakyo API found to connect to</span><span class="tag grey">Not available</span></div>' : ''}</section>`).join('')}
    <p class="mute note2">Anything you type over stays yours: updates never replace a number or a detail someone changed.</p>
    ${document.body.classList.contains('member') ? '' : `<section class="card pad gapt"><h2 class="blue">Old database</h2><p class="mute wide">Copies every client’s calls, team, settings, numbers and connected services from the Neon database the portal used until December 22. It runs once. Neon has to be working again first: upgraded, or after its free allowance resets.</p><button class="pill main gapt" data-act="copyold">Copy the old data</button></section>`}`);

  window.Client = { saveCall, page, cfg, setCfg, names, amount, box, outcomes, download, people, clientOf, handed, ticked, clock, byTime, goalsFor };
})();
