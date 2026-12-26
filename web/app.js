(function () {
  const P = window.PORTAL, C = window.Calc;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const dialog = $('#dialog');

  // ---------- saved in this browser: theme and projection numbers ----------
  const load = (k, d) => { try { return JSON.parse(localStorage.getItem('pc:' + k)) ?? d; } catch { return d; } };
  const save = (k, v) => { try { localStorage.setItem('pc:' + k, JSON.stringify(v)); return true; } catch { alert('This browser would not save that change.'); return false; } };

  // ---------- formatting ----------
  const num = (n, dp = 0) => n.toLocaleString('en-US', { minimumFractionDigits: dp, maximumFractionDigits: dp });
  const usd = (n, dp = 2) => n == null ? '—' : (n < 0 ? '−' : '') + '$' + num(Math.abs(n), dp);
  const usdShort = (n) => usd(n, Number.isInteger(n) ? 0 : 2);
  const pct = (n) => n == null ? '—' : num(n * 100) + '%';
  const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: P.reportingTimezone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  const day = (iso, o = { month: 'short', day: 'numeric' }) => new Intl.DateTimeFormat('en-US', { ...o, timeZone: 'UTC' }).format(new Date(iso + 'T00:00:00Z'));
  const rangeText = (a, b) => `${day(a)} – ${day(b)}`;
  const longDay = { weekday: 'long', month: 'short', day: 'numeric' };

  const ICON = {
    home: '<path d="M2.5 7 8 2.3 13.5 7v6.5h-4V10h-3v3.5h-4z"/>',
    grid: '<rect x="2" y="2" width="5" height="5" rx="1.3"/><rect x="9" y="2" width="5" height="5" rx="1.3"/><rect x="2" y="9" width="5" height="5" rx="1.3"/><rect x="9" y="9" width="5" height="5" rx="1.3"/>',
    chart: '<path d="M2 2v12h12M5 10l2.5-3 2 1.5L13 4"/>',
    trend: '<path d="m1.5 11.5 4-4 3 2.5 5.5-6M10 4h4v4"/>',
    book: '<path d="M3 12.2V3.5A1.5 1.5 0 0 1 4.5 2H13v12H4.7a1.75 1.75 0 0 1 0-3.5H13"/>',
    sun: '<circle cx="8" cy="8" r="2.8"/><path d="M8 1v1.5M8 13.5V15M1 8h1.5M13.5 8H15M3 3l1 1M12 12l1 1M3 13l1-1M12 4l1-1"/>',
    left: '<path d="m9.5 4-4 4 4 4"/>', right: '<path d="m6.5 4 4 4-4 4"/>',
    cal: '<rect x="2" y="3" width="12" height="11" rx="2"/><path d="M2 6.5h12M5 1.5V4M11 1.5V4"/>',
    eye: '<path d="M1 8s2.5-4.5 7-4.5S15 8 15 8s-2.5 4.5-7 4.5S1 8 1 8z"/><circle cx="8" cy="8" r="2"/>',
    filter: '<path d="M2 2.5h12L9.5 8v5l-3 1V8z"/>',
    check: '<circle cx="8" cy="8" r="6"/><path d="m5.5 8 1.8 1.8 3.5-3.5"/>',
    x: '<path d="m4.5 4.5 7 7m0-7-7 7"/>',
    video: '<rect x="1.5" y="4" width="9" height="8" rx="1.5"/><path d="m10.5 7 4-2v6l-4-2"/>',
    dollar: '<path d="M8 1.5v13M11 4.8C10.6 3.6 9.5 3 8 3 6.2 3 5 4 5 5.400c0 3.400 6 1.800 6 5.100C11 12 9.800 13 8 13c-1.600 0-2.700-.7-3.200-1.900"/>',
    doc: '<path d="M3.500 1.500h6l3 3v10h-9zM9.500 1.500v3h3M6 8h4M6 11h4"/>',
    out: '<path d="m5 11 6-6M6 5h5v5"/>', swap: '<path d="M2 6h12l-3-3M14 10H2l3 3"/>', plus: '<path d="M8 3v10M3 8h10"/>',
    list: '<path d="M6 4h8M6 8h8M6 12h8M2 4h1M2 8h1M2 12h1"/>', star: '<path d="m8 1.800 1.900 4 4.300.600-3.100 3 .700 4.400L8 11.700l-3.800 2.100.700-4.400-3.100-3 4.300-.600z"/>',
    folder: '<path d="M1.800 12.500v-9h4l1.500 2h6.900v7z"/>', link: '<path d="M6.500 9.500a3 3 0 0 0 4.300 0l2.300-2.300a3 3 0 0 0-4.300-4.300l-.800.800M9.500 6.500a3 3 0 0 0-4.300 0L2.900 8.800a3 3 0 0 0 4.300 4.300l.800-.800"/>',
    send: '<path d="M14 2 2 6.800l5 2.200 2.200 5z"/>', people: '<circle cx="6" cy="5" r="2.500"/><path d="M1.500 13.500c0-5 9-5 9 0M11 2.700a2.500 2.500 0 0 1 0 4.600M12.500 9.700c1.300.600 2 1.900 2 3.800"/>',
    plug: '<path d="M5.500 1.500V5M10.500 1.500V5M4 5h8v2.500a4 4 0 0 1-8 0zM8 11.500v3"/>', phone: '<path d="M3 2h2.500l1.200 3-1.500 1.200a8 8 0 0 0 4.600 4.600L11 9.300l3 1.200V13a1 1 0 0 1-1 1A11 11 0 0 1 2 3a1 1 0 0 1 1-1z"/>',
    search: '<circle cx="7" cy="7" r="4.500"/><path d="m10.500 10.500 3.500 3.500"/>', mic: '<rect x="6" y="1.500" width="4" height="8" rx="2"/><path d="M3.500 7.500a4.500 4.500 0 0 0 9 0M8 12v2.500"/>', down: '<path d="M8 2v8M4.500 7 8 10.500 11.500 7M3 13.500h10"/>', mail: '<rect x="1.500" y="3.500" width="13" height="9" rx="1.500"/><path d="m2 4.500 6 4.500 6-4.500"/>',
  };
  ICON.cup = '<path d="M5 2h6v4a3 3 0 0 1-6 0zM5 3H2.500c0 2.500 1 3.500 2.700 3.500M11 3h2.500c0 2.500-1 3.500-2.700 3.500M8 9v3M5.500 13.500h5"/>';
  ICON.chat = '<path d="M3.500 2.500h9a1.500 1.500 0 0 1 1.500 1.500v5.500a1.500 1.500 0 0 1-1.500 1.500H8l-3.500 3v-3h-1A1.500 1.500 0 0 1 2 9.500V4a1.500 1.500 0 0 1 1.500-1.500zM5 5.500h6M5 8h4"/>';
  ICON.dna = '<path d="M4.5 1.5c0 4.5 7 4.5 7 6.5s-7 2-7 6.5M11.5 1.5c0 4.5-7 4.5-7 6.5s7 2 7 6.5M5.5 4h5M5.5 12h5"/>';
  ICON.side = '<rect x="2" y="3" width="12" height="10" rx="2"/><path d="M6 3v10"/>';
  const icon = (n) => `<svg class="i" viewBox="0 0 16 16" aria-hidden="true">${ICON[n]}</svg>`;
  const badge = (o) => (o.logo ? `<img class="badge" src="${esc(o.logo)}" alt="">` : `<span class="badge">${esc(o.name[0].toUpperCase())}</span>`);

  // ---------- state ----------
  // Everything the client pages share lives on the server. put() updates the screen at once and sends only what changed.
  const EMPTY = { clients: [], calls: [], leads: [], payments: [], ended: {}, entries: {}, funnel: {}, huddles: {}, settings: {} };
  const db = structuredClone(EMPTY);
  let version = 0, queue = Promise.resolve(), waiting = 0, failed = false, failures = 0, stale = false;
  async function api(name, body) {
    const r = await fetch('/api/' + name, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null);
    if (r?.status === 401) { location.replace('/login'); return new Promise(() => {}); } // leaving this page
    const out = await r?.json().catch(() => null);
    if (!r?.ok) throw Error(out?.error || 'The portal can’t be reached. Check your connection.');
    return out;
  }
  // One row per record. Settings are split by section, so two people editing different sections don't clash.
  const rows = (k, v) => new Map(Array.isArray(v) ? v.map((x) => [x.id, x]) : k === 'settings' ? Object.entries(v).flatMap(([o, s]) => Object.entries(s).map(([n, x]) => [`${o}|${n}`, x])) : Object.entries(v));
  function put(k, v) {
    const was = rows(k, db[k]), now = rows(k, v);
    const set = [...now].filter(([id, x]) => x !== was.get(id) && x !== undefined && JSON.stringify(x) !== JSON.stringify(was.get(id))).map(([id, x]) => [k, id, x]);
    const del = [...was.keys()].filter((id) => !now.has(id)).map((id) => [k, id]);
    db[k] = v;
    if (!set.length && !del.length) return true;
    waiting++;
    queue = queue.then(async () => {
      if (failed) return; // a later change may depend on the one that failed
      try { const r = await api('save', { set, del }); if (r.version === version + 1) version = r.version; } catch (e) { failed = e.message; failures++; }
    }).then(async () => {
      if (--waiting || !failed) return;
      const why = failed; failed = false; version = 0;
      alert(`Your last change wasn’t saved. ${why}`);
      await sync(true);
    });
    return true;
  }
  // Resolves to false if anything in the queue was refused.
  const saved = async () => { const n = failures; while (waiting) await queue; return n === failures; };
  // Picks up what other people changed, without redrawing over something being typed.
  async function sync(force) {
    if (waiting) return;
    const whole = Date.now() - fullAt > 36e5; // once an hour everything is fetched again, in case a change slipped past
    let r; try { r = await api('data', { version, ...(since && !whole ? { since, scope } : {}) }); } catch { return force === 'first' ? Promise.reject() : undefined; }
    if (waiting) return;
    if (JSON.stringify(r.links) !== JSON.stringify(links)) { links = r.links; stale = true; }
    freshen();
    if (r.items) {
      if (!r.partial) { Object.assign(db, structuredClone(EMPTY)); fullAt = Date.now(); }
      version = r.version; since = r.since; scope = r.scope; me = r.user; stale = true;
      // Only what changed comes back after the first time: each record replaces its old copy, and deleted ones are taken out.
      const where = (k, id) => (Array.isArray(db[k]) ? db[k].findIndex((x) => x.id === id) : -1);
      for (const [k, id] of r.gone || []) {
        if (!Object.hasOwn(EMPTY, k)) continue;
        if (Array.isArray(db[k])) { const i = where(k, id); if (i >= 0) db[k].splice(i, 1); } else if (k === 'settings') { const [o, n] = id.split('|'); delete db.settings[o]?.[n]; } else delete db[k][id];
      }
      for (const [k, id, raw] of r.items) {
        if (!Object.hasOwn(EMPTY, k)) continue;
        const v = k === 'calls' ? C.normalise(raw) : raw;
        if (Array.isArray(db[k])) { const i = r.partial ? where(k, id) : -1; if (i >= 0) db[k][i] = v; else db[k].push(v); } else if (k === 'settings') { const [o, n] = id.split('|'); (db.settings[o] ??= {})[n] = v; } else db[k][id] = v;
      }
    }
    const typing = dialog.open || App.editing || document.activeElement?.matches('input:not([type=checkbox]),textarea,select');
    if (stale && (force || !typing)) { stale = false; render(); }
  }
  // Connected services are read again every minute while anyone has the portal open.
  let links = [], reading = false, since = 0, scope = '', fullAt = 0; // since: the last change this page has
  const bring = async (offer, service, now) => { let r; do { r = await api('sync', { offer, service, now }); now = false; } while (r.more); return r; };
  async function freshen() {
    if (reading || document.hidden) return;
    reading = true;
    try { for (const l of links.filter((x) => x.due)) if ((await api('sync', { offer: l.offer, service: l.service })).more) setTimeout(sync, 500); } catch { /* the next check tries again */ } finally { reading = false; }
  }
  let me = { name: '', email: '', owner: false };
  const newId = () => crypto.getRandomValues(new Uint32Array(2)).join('-');
  let standards = load('standards', {});
  const inputs = { vsl: { ...C.EXAMPLES.vsl, ...load('vsl', {}) }, webinar: { ...C.EXAMPLES.webinar, ...load('webinar', {}) } };
  let kind = load('kind', 'vsl') === 'webinar' ? 'webinar' : 'vsl';
  let metric = 'revenue', unit = 'Daily', range;
  const PRESETS = {
    'Today': (t) => [t, t],
    'Last 7 days': (t) => [C.addDays(t, -6), t],
    'This month': (t) => [t.slice(0, 8) + '01', t],
    'Last month': (t) => { const f = C.addMonths(t.slice(0, 8) + '01', -1); return [f, f.slice(0, 8) + C.daysInMonth(f)]; },
    'Last 3 months': (t) => [C.addDays(C.addMonths(t, -3), 1), t],
    'Last 12 months': (t) => [C.addDays(C.addMonths(t, -12), 1), t],
    'Year to date': (t) => [t.slice(0, 5) + '01-01', t],
    'All time': (t) => [callsFor().reduce((a, c) => [a, c.date, c.bookedOn, ...c.payments.map((p) => p.date)].filter(Boolean).sort()[0], t), t],
  };
  const setPreset = (p) => { const [from, to] = PRESETS[p](today()); range = { preset: p, from, to }; };
  setPreset('Last 3 months');

  // A client's calls with their cash. Once a processor is connected and has been read, its payments are the cash.
  let sums = { from: [], at: new Map() };
  const PAYS = ['stripe', 'whop', 'commas'];
  const ready = (id) => links.filter((l) => l.offer === id && l.ready && PAYS.includes(l.service)).map((l) => l.service);
  function sales(id) {
    const from = [db.calls, db.payments, db.settings, links];
    if (from.some((x, i) => x !== sums.from[i])) sums = { from, at: new Map() };
    if (!sums.at.has(id)) {
      const calls = db.calls.filter((c) => c.offer === id), on = ready(id);
      sums.at.set(id, on.length ? C.live(calls, db.payments.filter((p) => p.offer === id && on.includes(p.source)), db.settings[id]?.payers) : { calls, unmatched: [], other: {} });
    }
    return sums.at.get(id);
  }
  const callsFor = (id) => (id ? sales(id).calls : db.clients.flatMap((o) => sales(o.id).calls));
  const dayKey = (offer, who) => `${today()}|${offer}|${who}`;

  // ---------- shell ----------
  const NAV = [
    ['General', [['', 'Home', 'home'], ['sales-boards', 'Sales boards', 'chart']]],
    ['Growth', [['projections', 'Projections', 'trend']]],
    ['Library', [['playbooks', 'Playbooks', 'book']]],
    ['Admin', [['people', 'People', 'people']]],
  ];
  const CLIENT_NAV = [
    ['', [['today', 'Today', 'check'], ['dashboard', 'Dashboard', 'chart'], ['calls', 'Logged calls', 'list'], ['scorecards', 'Scorecards', 'star'], ['huddles', 'Daily Huddles', 'chat'], ['funnel', 'Funnel metrics', 'filter'], ['dna', 'Lead DNA', 'dna']]],
    ['Resources', [['payments', 'Payment links', 'dollar'], ['assets', 'Client assets', 'folder'], ['hub', 'Rep Hub', 'link'], ['handoffs', 'Handoffs', 'send'], ['tracker', 'Client Tracker', 'people']]],
    ['Admin', [['team', 'Team', 'sun'], ['integrations', 'Integrations', 'plug']]],
  ];
  const clientPages = {}, pages = {}; // filled in by client.js, funnel.js and people.js
  const route = () => location.hash.replace(/^#\/?/, '');
  let shownRoute;
  // Redrawing replaces every element, so this finds the one that had focus.
  const sign = (el) => (el?.dataset && (el.dataset.act || el.dataset.change) ? JSON.stringify({ ...el.dataset }) : '');

  function render() {
    const r = route(), scroll = r === shownRoute ? $('.panel')?.scrollTop || 0 : 0;
    const focus = r === shownRoute && sign(document.activeElement);
    if (r !== shownRoute) App.editing = null;
    shownRoute = r;
    const [, id, sub = 'today'] = r.match(/^offers\/([^/]+)(?:\/(\w+))?$/) || [];
    const offer = db.clients.find((o) => o.id === id && Object.hasOwn(clientPages, sub) && (me.owner || !['team', 'integrations'].includes(sub)));
    Object.assign(pages, { 'sales-boards': ['Sales boards', salesPage], projections: ['Projections', projectionsPage], playbooks: ['Playbooks', playbooksPage] });
    const [name, view] = offer ? [CLIENT_NAV.flatMap((g) => g[1]).find((x) => x[0] === sub)[1], () => clientPages[sub](offer)] : (Object.hasOwn(pages, r) && (r !== 'people' || me.owner) && pages[r]) || ['Home', homePage];
    const title = offer ? `${offer.name} · ${name}` : name;
    const onRail = (x) => (x ? 'class="on" aria-current="true"' : '');
    const nav = (offer ? CLIENT_NAV : NAV).filter(([g]) => me.owner || g !== 'Admin').map(([g, items]) => `${g ? `<h2>${g}</h2>` : ''}${items.map(([h, l, i]) => `<a href="#/${offer ? `offers/${offer.id}/` : ''}${h}" ${l === name ? 'class="on" aria-current="page"' : ''}>${icon(i)}${l}</a>`).join('')}`).join('');
    document.title = `${title} · ${P.brand}`;
    $('#app').innerHTML = `<div class="shell ${load('side', true) ? '' : 'noside'}">
      <aside class="rail" aria-label="Clients">
        <a href="#/" ${onRail(!offer && r !== 'sales-boards')} aria-label="Home" title="Home">${icon('home')}</a><hr>
        <div class="clients">${db.clients.map((o) => `<a href="#/offers/${o.id}/today" data-client="${o.id}" ${onRail(o === offer)} aria-label="${esc(o.name)}" title="${esc(o.name)}">${badge(o)}</a>`).join('')}
        ${me.owner ? `<button class="add" data-act="addclient" aria-label="Add a client" title="Add a client">${icon('plus')}</button>` : ''}</div>
        <a href="#/sales-boards" ${onRail(r === 'sales-boards')} aria-label="All sales boards" title="All sales boards">${icon('grid')}</a>
        <div class="gap"></div>
        <button data-act="theme" aria-label="Switch light or dark" title="Switch light or dark">${icon('sun')}</button>
        <button data-act="password" aria-label="${esc(me.name)}: change your password" title="${esc(me.name)}: change your password"><span class="badge me">${esc(me.name[0] || '?')}</span></button>
      </aside>
      <aside class="side"><div class="sidehead">${offer ? `<a class="brand" href="#/offers/${offer.id}/today">${badge(offer)}<span>${esc(offer.name)}</span></a>` : `<a class="brand" href="#/"><img class="mark" src="assets/mentem-mark.png" alt="" height="16"><span>${esc(P.brand)}</span></a>`}<button class="fold" data-act="side" aria-label="Hide the side bar" title="Hide the side bar">${icon('side')}</button></div><nav aria-label="Main">${nav}</nav></aside>
      <div class="panel"><div class="top"><button class="fold" data-act="side" aria-label="Show the side bar" title="Show the side bar">${icon('side')}</button><strong>${esc(title)}</strong><div class="tools">${offer ? `<button class="pill main" data-act="call" data-offer="${offer.id}">${icon('phone')}Log a call</button>` : ''}<button class="quiet" data-act="signout">Sign out</button></div></div><main class="page ${name === 'Home' ? 'home' : ''}"></main></div></div>`;
    view();
    $('.panel').scrollTop = scroll;
    if (focus) $$('[data-act],[data-change]', $('#app')).find((el) => sign(el) === focus)?.focus({ preventScroll: true });
  }

  // ---------- shared pieces ----------
  // Change against an earlier figure. Nothing is shown when there is no base to compare with.
  function delta(now, before) {
    if (!before) return '';
    const d = (now - before) / before * 100;
    return `<span class="delta ${d < 0 ? 'down' : 'up'} num">${d < 0 ? '↓' : '↑'} ${num(Math.abs(d), 1)}%</span>`;
  }
  const stat = (label, value, note, money, change = '') => {
    const text = money ? usdShort(value).slice(1) : value;
    return `<section class="card stat"><h3>${label}</h3><div class="big num ${text.length > 7 ? 'long' : ''}">${money ? '<sup>$</sup>' : ''}${text}</div><p class="mute">${note} ${change}</p></section>`;
  };

  function niceMax(n) {
    if (n <= 0) return 1000;
    const step = n / 4, mag = 10 ** Math.floor(Math.log10(step));
    return [1, 2, 2.5, 5, 10].find((m) => m * mag >= step * 0.9999) * mag * 4;
  }
  // Eases between points with flat ends, so a curve never dips below zero or overshoots a real value.
  const curve = (pts) => pts.map(([x, y], i) => {
    if (!i) return `M${x},${y}`;
    const [px, py] = pts[i - 1], mid = (px + x) / 2;
    return `C${mid},${py} ${mid},${y} ${x},${y}`;
  }).join('');

  // series: [{ name, values, color, dash, fill }]. Null values are skipped. The first series is drawn on top.
  function lineChart(el, { series, count, height, ticks, axis, dot, tip, max: fixed }) {
    el.redraw = () => {
      const w = el.clientWidth, left = axis ? 54 : 0, right = w - 1, top = 8, bottom = height - 28;
      const max = fixed || niceMax(Math.max(0, ...series.flatMap((s) => s.values)));
      const x = (i) => count < 2 ? (left + right) / 2 : left + (i / (count - 1)) * (right - left);
      const y = (v) => bottom - (v / max) * (bottom - top);
      let g = '<defs><linearGradient id="fill" x2="0" y2="1"><stop stop-color="var(--blue)" stop-opacity=".2"/><stop offset="1" stop-color="var(--blue)" stop-opacity="0"/></linearGradient></defs>';
      for (let i = 0; i <= 4; i++) {
        const v = max * i / 4;
        g += `<line x1="${left}" x2="${right}" y1="${y(v)}" y2="${y(v)}" stroke="var(--line)"/>`;
        if (axis) g += `<text x="${left - 9}" y="${y(v) + 4}" text-anchor="end">${axis(v)}</text>`;
      }
      ticks.forEach(([i, t], k) => {
        const anchor = count < 2 ? 'middle' : k === 0 ? 'start' : k === ticks.length - 1 ? 'end' : 'middle';
        g += `<text x="${x(i)}" y="${height - 5}" text-anchor="${anchor}">${t}</text>`;
      });
      [...series].reverse().forEach((s) => {
        const pts = s.values.map((v, i) => (v == null ? null : [x(i), y(v)])).filter(Boolean);
        if (!pts.length) return;
        if (s.fill) g += `<path d="${curve(pts)}L${pts.at(-1)[0]},${bottom}L${pts[0][0]},${bottom}Z" fill="url(#fill)"/>`;
        g += `<path d="${curve(pts)}" fill="none" stroke="${s.color}" stroke-width="${s.dash ? 1.5 : 2.2}" ${s.dash ? 'stroke-dasharray="4 4"' : ''}/>`;
        if (!s.dash && (pts.length < 2 || (dot && s === series[0]))) g += `<circle cx="${pts.at(-1)[0]}" cy="${pts.at(-1)[1]}" r="5.5" fill="${s.color}" stroke="var(--card)" stroke-width="2"/>`;
      });
      el.innerHTML = `<svg height="${height}" viewBox="0 0 ${w} ${height}" role="img" aria-label="${esc(el.dataset.label)}">${g}<line class="cross" y1="${top}" y2="${bottom}" stroke="var(--mute)" visibility="hidden"/></svg><div class="tip num" hidden></div>`;
      const box = $('.tip', el), cross = $('.cross', el);
      el.onpointermove = (e) => {
        const px = e.clientX - el.getBoundingClientRect().left;
        const i = Math.max(0, Math.min(count - 1, Math.round((px - left) / (right - left) * (count - 1))));
        box.hidden = false; box.innerHTML = tip(i);
        const half = box.offsetWidth / 2;
        box.style.left = Math.max(half, Math.min(w - half, x(i))) + 'px';
        cross.setAttribute('x1', x(i)); cross.setAttribute('x2', x(i)); cross.setAttribute('visibility', 'visible');
      };
      el.onpointerleave = () => { box.hidden = true; cross.setAttribute('visibility', 'hidden'); };
    };
    el.redraw();
  }
  function barChart(el, { values, labels, height, axis, tip }) {
    el.redraw = () => {
      const w = el.clientWidth, left = 54, right = w - 1, top = 8, bottom = height - 28, max = niceMax(Math.max(0, ...values));
      const slot = (right - left) / values.length, wide = Math.min(34, slot * 0.62), y = (v) => bottom - v / max * (bottom - top), every = Math.ceil(values.length / Math.max(1, Math.floor((right - left) / 58)));
      let g = '';
      for (let i = 0; i <= 4; i++) g += `<line x1="${left}" x2="${right}" y1="${y(max * i / 4)}" y2="${y(max * i / 4)}" stroke="var(--line)"/><text x="${left - 9}" y="${y(max * i / 4) + 4}" text-anchor="end">${axis(max * i / 4)}</text>`;
      values.forEach((v, i) => {
        const x = left + slot * (i + 0.5);
        if (v > 0) g += `<rect x="${x - wide / 2}" y="${y(v)}" width="${wide}" height="${bottom - y(v)}" rx="${Math.min(4, wide / 3)}" fill="var(--blue)"><title>${tip(i)}</title></rect>`;
        if (i % every === 0) g += `<text x="${x}" y="${height - 5}" text-anchor="middle">${labels[i]}</text>`;
      });
      el.innerHTML = `<svg height="${height}" viewBox="0 0 ${w} ${height}" role="img" aria-label="${esc(el.dataset.label)}">${g}</svg>`;
    };
    el.redraw();
  }
  const money = (v) => usd(v, v % 1 ? 2 : 0);
  const spread = (n, parts) => [...new Set(Array.from({ length: parts }, (_, i) => Math.round(i * (n - 1) / (parts - 1))))];

  // ---------- home ----------
  // someone on two offers counts once: matched by email, or by name where an email is missing
  function repCount() {
    const all = db.clients.flatMap((o) => o.team).map((p) => ({ name: p.name.trim().toLowerCase(), email: (p.email || '').trim().toLowerCase() }));
    const withEmail = all.filter((p) => p.email), named = new Set(withEmail.map((p) => p.name));
    return new Set(withEmail.map((p) => p.email)).size + new Set(all.filter((p) => !p.email && !named.has(p.name)).map((p) => p.name)).size;
  }
  let shownDay, homeSpan = 'This month';
  // The king admin's own to-do list. Ticking one off removes it.
  // Each client's to-do list, for the king admin, opened from the Offers table. Ticking one off removes it.
  const todos = (id) => db.settings[id]?.todo || [], saveTodos = (id, list) => put('settings', { ...db.settings, [id]: { ...db.settings[id], todo: list } });
  const todoButton = (o) => { const n = todos(o.id).length; return `<button class="pill ${n ? 'chip' : 'line'} sm" data-act="todos" data-offer="${o.id}" aria-label="To-do for ${esc(o.name)}">${n ? `${n} to do` : '+ Add'}</button>`; };
  // Starred to-dos are the most important: they're highlighted and sit at the top, in the order they were added.
  const STAR = '<svg class="i" viewBox="0 0 16 16" aria-hidden="true"><path d="m8 1.8 1.9 3.9 4.3.6-3.1 3 .7 4.3L8 11.6l-3.8 2 .7-4.3-3.1-3 4.3-.6z"/></svg>';
  const todoList = (id) => { const list = [...todos(id)].sort((a, b) => !!b.star - !!a.star); return list.length ? `<ul>${list.map((x) => `<li class="${x.star ? 'star' : ''}"><button type="button" class="todotick" data-act="tododone" data-offer="${id}" data-id="${esc(x.id)}" aria-label="Done: ${esc(x.text)}"></button><span>${esc(x.text)}</span><button type="button" class="todostar" data-act="todostar" data-offer="${id}" data-id="${esc(x.id)}" aria-pressed="${!!x.star}" aria-label="${x.star ? 'Unstar' : 'Star as most important'}: ${esc(x.text)}" title="${x.star ? 'Unstar' : 'Most important'}">${STAR}</button></li>`).join('')}</ul>` : '<p class="mute">Nothing on the list.</p>'; };
  function homePage() {
    const t = shownDay = today(), first = t.slice(0, 8) + '01';
    const lastFirst = C.addMonths(first, -1), lastSame = C.addMonths(t, -1);
    const every = callsFor(), month = C.stats(every, first, t), lastMonth = C.stats(every, lastFirst, lastSame), all = C.stats(every, '0000', '9999');
    const days = C.daysInMonth(t), daily = homeSpan === 'Today', from = daily ? t : first, then = daily ? 'yesterday' : `by ${day(lastSame)}`; // the cards and the Offers table; the chart is always the month
    const now = daily ? C.stats(every, t, t) : month, prev = daily ? C.stats(every, C.addDays(t, -1), C.addDays(t, -1)) : lastMonth;
    const running = (from, n) => { const to = C.addDays(from, n - 1); let sum = 0; return C.buckets(every, from, to, 'Daily').map((b) => (sum += b.cash)); };
    const cur = running(first, +t.slice(8)), old = running(lastFirst, C.daysInMonth(lastFirst)).slice(0, days);
    const aov = (s) => (s.deals ? s.worth / s.deals : 0);
    const by = (v) => `${usdShort(v)} ${then}`;
    const offerRow = (o) => {
      const s = C.stats(callsFor(o.id), from, t);
      return `<tr><td><a class="who" href="#/offers/${o.id}/today">${badge(o)}${esc(o.name)}</a></td>${[usd(s.cash), usd(s.revenue), s.deals, pct(s.showRate), pct(s.closeRate)].map((x) => `<td class="num">${x}</td>`).join('')}${me.owner ? `<td>${todoButton(o)}</td>` : ''}</tr>`;
    };
    $('.page').innerHTML = `
      <div class="row hello"><div><p class="eyebrow">${day(t, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })}</p><h1>Welcome back, ${esc(me.name.split(' ')[0])}.</h1></div>
        <div class="clock num"><b></b><small></small><div><span>${esc(P.clock.city)}</span><span class="mute date"></span></div></div></div>
      <div class="row sec first"><h2>${homeSpan}</h2><div class="tools"><span class="mute">All offers combined · ${daily ? day(t) : rangeText(first, t)}</span><div class="seg">${['Today', 'This month'].map((l) => `<button data-act="homespan" data-k="${l}" aria-pressed="${homeSpan === l}">${l}</button>`).join('')}</div></div></div>
      <div class="stats six">${stat('Cash collected', now.cash, by(prev.cash), true, delta(now.cash, prev.cash))}${stat('Sales calls taken', num(now.shown), `${num(prev.shown)} ${then}`, false, delta(now.shown, prev.shown))}${stat('Units closed', num(now.deals), `${num(prev.deals)} ${then}`, false, delta(now.deals, prev.deals))}${now.deals ? stat('AOV', aov(now), prev.deals ? by(aov(prev)) : 'Average paid per new customer', true, delta(aov(now), aov(prev))) : stat('AOV', '—', 'No units closed yet')}${stat('Offers', num(db.clients.length), 'Client accounts right now')}${stat('Sales reps', num(repCount()), 'Closers and setters across all offers')}</div>
      <div class="duo"><section class="card pad"><div class="row head"><div><h3 class="label">Cash collected</h3><span class="total num">${usd(month.cash)}</span> ${delta(month.cash, lastMonth.cash)} <span class="mute">${rangeText(first, t)}</span></div><div class="legend"><span>This month</span><span class="dash">Last month</span></div></div><div class="chart" data-label="Running cash collected, this month against last month"></div></section>
        <section class="card pad"><h3 class="label" style="padding-bottom:12px">All time</h3><div class="kv">Revenue <b class="num">${usd(all.revenue)}</b></div><div class="kv">Cash collected <b class="num">${usd(all.cash)}</b></div><div class="kv">Deals closed <b class="num">${all.deals}</b></div></section></div>
      <div class="row sec"><h2>Offers</h2><span class="mute">${homeSpan}</span></div>
      <section class="card scroll"><table><thead><tr><th>Offer</th><th>Cash collected</th><th>Revenue</th><th>Deals</th><th>Show rate</th><th>Close rate on pitched</th>${me.owner ? '<th>To-do</th>' : ''}</tr></thead><tbody>${db.clients.map(offerRow).join('')}</tbody></table></section>
      <div class="row sec"><h2>Team today</h2><span class="mute">${day(t, longDay)}</span></div>${db.clients.map(teamCard).join('')}`;
    lineChart($('.chart'), {
      series: [{ values: cur, color: 'var(--blue)', fill: true }, { values: old, color: 'var(--dash)', dash: true }], count: days, height: 260, dot: true, ticks: spread(days, 5).map((i) => [i, i + 1]),
      tip: (i) => `Day ${i + 1}${i < cur.length ? `<br>This month ${usd(cur[i])}` : ''}${i < old.length ? `<br>Last month ${usd(old[i])}` : ''}`,
    });
    tick();
  }
  function teamCard(o) {
    const person = ({ name: w }) => {
      const d = db.ended[dayKey(o.id, w)];
      return `<div class="person ${d ? 'done' : ''}"><span class="avatar" title="${esc(w)}: ${d ? 'day ended' : 'day not ended'}"><i>${esc(w[0])}</i></span>${esc(w)}</div>`;
    };
    const reps = o.team.filter((w) => w.role !== 'admin'), n = reps.filter((w) => db.ended[dayKey(o.id, w.name)]).length;
    return `<section class="card team"><div class="who">${badge(o)}<div>${esc(o.name)}<div class="mute">${reps.length ? `${n} of ${reps.length} ended their day` : 'Nobody on the team yet'}</div></div></div><div class="people">${reps.map(person).join('')}</div></section>`;
  }
  function tick() {
    const c = $('.clock'); if (!c) return;
    if (shownDay !== today()) return render();
    const now = new Date(), f = (o) => new Intl.DateTimeFormat('en-US', { timeZone: P.clock.timezone, ...o }).format(now);
    $('b', c).textContent = f({ hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
    $('small', c).textContent = String(now.getSeconds()).padStart(2, '0');
    $('.date', c).textContent = f({ weekday: 'short', month: 'short', day: 'numeric' });
  }
  setInterval(tick, 1000);

  // ---------- sales boards ----------
  const options = (list, picked) => list.map((x) => `<option ${x === picked ? 'selected' : ''}>${esc(x)}</option>`).join('');
  const rangeTools = () => `<div class="tools"><button class="arrow" data-act="shift" data-dir="-1" aria-label="Previous period">${icon('left')}</button>
    <select class="pill chip" data-change="preset" aria-label="Period">${range.preset ? '' : '<option selected>Custom</option>'}${options(Object.keys(PRESETS), range.preset)}</select>
    <button class="pill chip num" data-act="dates">${icon('cal')}<em>${rangeText(range.from, range.to)}, ${range.to.slice(0, 4)}</em></button>
    <button class="arrow" data-act="shift" data-dir="1" aria-label="Next period" ${range.to >= today() ? 'disabled' : ''}>${icon('right')}</button></div>`;

  function revenueCard() {
    const n = C.span(range.from, range.to);
    const list = callsFor(), t = C.stats(list, range.from, range.to), before = C.stats(list, C.addDays(range.from, -n), C.addDays(range.from, -1));
    const seg = [['revenue', 'Revenue'], ['cash', 'Cash Collected']];
    return `<section class="card pad"><h3 class="label">Agency ${metric === 'revenue' ? 'Revenue' : 'Cash Collected'} · ${range.preset || 'Custom'}</h3>
      <div class="row head"><div><span class="total lg num">${usd(t[metric])}</span> ${delta(t[metric], before[metric])}</div><div class="tools"><div class="seg solid">${seg.map(([k, l]) => `<button data-act="metric" data-k="${k}" aria-pressed="${metric === k}">${l}</button>`).join('')}</div><select class="pill chip" data-change="unit" aria-label="Group by">${options(['Daily', 'Weekly', 'Monthly'], unit)}</select></div></div>
      <div class="chart" data-label="Revenue and cash collected over the selected period"></div>
      <div class="legend end">${seg.map(([k, l]) => `<span class="${metric === k ? '' : 'dash'}">${l}</span>`).join('')}</div></section>`;
  }
  function drawRevenue() {
    const b = C.buckets(callsFor(), range.from, range.to, unit), other = metric === 'revenue' ? 'cash' : 'revenue';
    lineChart($('.chart'), {
      series: [{ values: b.map((x) => x[metric]), color: 'var(--blue)', fill: true }, { values: b.map((x) => x[other]), color: 'var(--dash)', dash: true }], count: b.length, height: 210, axis: money,
      ticks: spread(b.length, innerWidth < 640 ? 3 : 7).map((i) => [i, day(b[i].start)]),
      tip: (i) => `${b[i].start === b[i].end ? day(b[i].start) : rangeText(b[i].start, b[i].end)}<br>Revenue ${usd(b[i].revenue)}<br>Cash ${usd(b[i].cash)}`,
    });
  }
  function salesPage() {
    const card = (o) => {
      const t = C.stats(callsFor(o.id), range.from, range.to);
      return `<section class="card offer"><div class="row"><div class="who">${badge(o)}<div>${esc(o.name)}<div class="mute">${o.team.length} ${o.team.length === 1 ? 'person' : 'people'} on the team</div></div></div><a class="pill line" href="#/offers/${o.id}/dashboard">Open board</a></div><div class="pair num"><div><p class="mute">Cash collected</p>${usd(t.cash)}</div><div><p class="mute">Revenue generated</p>${usd(t.revenue)}</div></div></section>`;
    };
    $('.page').innerHTML = `<div class="row head"><h1 class="title">Sales boards</h1>${rangeTools()}</div><div class="offers">${db.clients.map(card).join('')}</div>${revenueCard()}`;
    drawRevenue();
  }

  // ---------- dialogs ----------
  // onSubmit returns an error message to show, or nothing when it saved.
  const KEEP_OPEN = Symbol('keep open');
  function openDialog(title, body, onSubmit, extra = '', action = 'Save') {
    dialog.innerHTML = `<form novalidate><h2 id="dt">${esc(title)}</h2><div class="form">${body}</div><p class="error" role="alert"></p><div class="actions">${extra}<button type="button" class="pill line" data-act="close">Cancel</button><button class="pill main">${action}</button></div></form>`;
    dialog.setAttribute('aria-labelledby', 'dt');
    $('form', dialog).onsubmit = (e) => {
      e.preventDefault();
      const form = e.target, done = (error) => { if (!form.isConnected) return; form.inert = false; if (error === KEEP_OPEN) return; if (error) $('.error', dialog).textContent = error; else { dialog.close(); render(); } };
      const result = onSubmit(new FormData(form));
      if (result instanceof Promise) { form.inert = true; result.then(done); } else done(result);
    };
    dialog.showModal();
  }
  function datesDialog() {
    openDialog('Choose dates', `<label>From<input type="date" name="from" value="${range.from}" max="${today()}"></label><label>To<input type="date" name="to" value="${range.to}" max="${today()}"></label>`, (f) => {
      const from = f.get('from'), to = f.get('to');
      if (!from || !to || from > to || to > today()) return 'Pick a start date on or before the end date, up to today.';
      if (C.span(from, to) > 1830) return 'Pick a range of five years or less.';
      range = { preset: null, from, to };
    });
  }

  // ---------- playbooks ----------
  function playbooksPage() {
    $('.page').innerHTML = `<h1 class="title">$1M/Month Playbooks</h1><p class="mute" style="margin-top:4px">How the offer is run, written down. Open one and it takes you straight to its doc.</p><div class="books">
      ${P.playbooks.map((b) => `<a class="card book" href="${esc(b.url)}" target="_blank" rel="noopener"><span class="badge">${icon('doc')}</span><div><b>${esc(b.title)}</b><span class="mute">Opens in Google Docs</span></div>${icon('out')}</a>`).join('')}</div>`;
  }

  // ---------- projections ----------
  // Formats: n = people, $ = whole dollars, $2 = cents, % = percent.
  const pair = (count, label, hint, rate, rateLabel, fmt = '%') => ({ pair: [count, label, hint, rate, rateLabel, fmt] });
  const lone = (key, label, fmt, hint = '', mode = 'out', std) => ({ lone: [key, label, fmt, hint, mode, std] });
  const CLICKS = pair('clicks', 'Clicks', 'Ad Spend ÷ Cost Per Click', 'cpc', 'Cost Per Click', '$2');
  const SPEND = lone('spend', 'Ad Spend', '$', '', 'in');
  const SECTIONS = {
    vsl: [
      ['Front-End Awareness', 'eye', 'Top-of-funnel numbers at a glance', [
        SPEND, CLICKS, { refs: true },
        { outs: ['leads', 'Leads', '= Applications Submitted', 'cpl', 'Cost Per Lead'] },
        { outs: ['calls', 'Booked Calls', '= Total Calls on Calendar', 'costCall', 'Cost Per Booked Call'] },
        lone('leadBook', 'Lead → Booking Rate', '%', 'Booked Calls ÷ Leads')]],
      ['Funnel Conversions', 'filter', 'Clicks to submitted applications (leads)', [
        pair('visits', 'VSL Page Visits', 'Clicks × Connect Rate', 'connect', 'Landing Page Connect Rate'),
        pair('plays', 'VSL Plays', 'Page Visits × Play Rate', 'play', 'VSL Play Rate'),
        pair('engaged', 'Engaged Viewers', 'VSL Plays × Engagement Rate', 'engage', 'VSL Engagement Rate'),
        pair('starts', 'Application Starts', 'Engaged Viewers × Application Rate', 'start', 'Click → Application Rate'),
        pair('submitted', 'Applications Submitted', 'Application Starts × Completion Rate', 'complete', 'Application Completion Rate')]],
      ['Setting', 'cal', 'Booking calls and getting them to show', [
        lone('dials', 'Dials', 'n', 'Reference only', 'in'),
        pair('calls', 'Total Calls on Calendar', 'Applications Submitted × Booking Rate', 'book', 'Application → Booking Rate'),
        pair('shows', 'Total Calls Show', 'Calls on Calendar × Show Rate', 'show', 'Show Rate')]],
      ['Closing', 'check', 'Qualifying, closing and cash collected', [
        pair('dqs', 'DQ’d Calls', 'Calls Show × DQ Rate', 'dq', 'Closing DQ Rate'),
        lone('qualified', 'Qualified Calls', 'n', 'Calls Show − DQ’d Calls'),
        pair('units', 'Units Sold', 'Qualified Calls × Close Rate', 'close', 'Close Rate'),
        lone('aov', 'AOV (Average Order Value)', '$', '', 'in'),
        lone('contract', 'Total Contract Value', '$', 'Units Sold × AOV'),
        lone('deposits', 'Deposits', '$', 'Enter manually', 'in'),
        lone('cash', 'Cash Collected', '$', 'Received to date', 'in'),
        lone('cashPerCall', 'Cash Per Qualified Live Call', '$2', 'Cash Collected ÷ Qualified Calls')]],
    ],
    webinar: [
      ['Pre-Webinar', 'trend', 'Ad spend, clicks and registrants', [
        SPEND, CLICKS,
        pair('registrants', 'Registrants / Leads', 'Clicks × Registration Rate', 'register', 'Registration Rate'),
        lone('cpl', 'Cost Per Lead', '$2', 'Ad Spend ÷ Registrants', 'out', true)]],
      ['Webinar Conversion', 'video', 'Show-up and retention', [
        pair('attendees', 'Attendees', 'Registrants × Show Rate', 'attend', 'Show Rate to Webinar'),
        lone('costAttendee', 'Cost Per Attendee', '$2', 'Ad Spend ÷ Attendees'),
        pair('retained', 'Retained Attendees', 'Attendees × Retention Rate', 'retain', 'Retention Rate')]],
      ['Sales Conversion', 'dollar', 'Calls, closes and revenue', [
        pair('calls', 'Calls Booked', 'Retained × Apply Rate', 'book', 'Apply / Book Rate'),
        lone('costCall', 'Cost Per Booked Call', '$2', 'Ad Spend ÷ Calls Booked'),
        pair('shows', 'Calls Shown', 'Calls Booked × Show Rate', 'show', 'Show Rate to Call'),
        lone('costShow', 'Cost Per Shown Call', '$2', 'Ad Spend ÷ Calls Shown'),
        pair('units', 'Deals Closed', 'Calls Shown × Close Rate', 'close', 'Close Rate'),
        lone('costDeal', 'Cost Per Deal', '$2', 'Ad Spend ÷ Deals Closed'),
        lone('aov', 'AOV (Average Order Value)', '$', '', 'in')]],
    ],
  };
  const show = (v, fmt) => v == null ? '—' : fmt === 'n' ? num(C.people(v)) : fmt === '$2' ? num(v, 2) : fmt === '%' ? num(v, 1) : num(v);
  const box = (key, label, fmt, mode) => `<div class="box ${{ out: 'out', count: 'green' }[mode] || ''}">${fmt[0] === '$' ? '<span>$</span>' : ''}<input data-key="${key}" data-fmt="${fmt}" data-mode="${mode}" aria-label="${esc(label)}" inputmode="decimal" autocomplete="off" ${mode === 'out' ? 'readonly tabindex="-1"' : ''}>${fmt === '%' ? '<span>%</span>' : ''}</div>`;
  const std = (key, fmt, label) => {
    const v = standards[kind + '.' + key];
    return `<button class="std" data-act="std" data-key="${key}" data-fmt="${fmt}" data-label="${esc(label)}" title="Set the industry standard to compare against">${v == null ? '+ Ind. Std' : `Ind. Std ${fmt === '%' ? num(v, 1) + '%' : usd(v)}`}</button>`;
  };

  function projRow(r) {
    if (r.refs) return `<div><div class="two">${[['ctr', 'CTR (Link)'], ['hook', 'Hook Rate']].map(([k, l]) => `<div>${l}${box(k, l, '%', 'in')}${std(k, '%', l)}</div>`).join('')}</div><span class="sub">Reference only. Tracked in your ad platform, not used in the maths here.</span></div>`;
    if (r.lone) { const [k, l, f, h, m, s] = r.lone; return `<div class="row lone"><span>${l}</span><div>${s ? std(k, f, l) : ''}${h}${box(k, l, f, m)}</div></div>`; }
    const [c, l, h, k, kl, f = '$2'] = r.pair || r.outs, out = !!r.outs;
    return `<div class="two"><div>${l}${box(c, l, 'n', out ? 'out' : 'count')}<span class="sub">${h}</span></div><span class="swap">${icon('swap')}</span><div>${kl}${box(k, kl, f, out ? 'out' : 'in')}${out ? '' : std(k, f, kl)}</div></div>`;
  }
  function projectionsPage() {
    $('.page').innerHTML = `<div class="proj"><header><h1>Funnel Revenue Projections</h1><p>Model your funnel from ad spend to revenue. Edit any box and watch it cascade.</p>
      <div class="seg">${[['vsl', 'VSL'], ['webinar', 'Webinar']].map(([k, l]) => `<button data-act="kind" data-k="${k}" aria-pressed="${kind === k}">${l}</button>`).join('')}</div><p><span class="which"></span> &nbsp; <button class="std" data-act="reset">Reset to example numbers</button></p></header>
      ${SECTIONS[kind].map(([t, i, foot, rows]) => `<section class="card block"><div class="row"><h2>${t}</h2><span class="badge">${icon(i)}</span></div>${rows.map(projRow).join('')}<div class="row foot"><span>${foot}</span><span class="live">Live</span></div></section>`).join('')}
      <section class="card sum" aria-label="Results"></section></div>`;
    refresh();
  }
  // Updates every box except the one being typed in.
  function refresh(active) {
    const s = inputs[kind], v = C.funnel(kind, s), vsl = kind === 'vsl';
    $$('input[data-mode]').forEach((i) => { if (i !== active) i.value = show(v[i.dataset.key], i.dataset.fmt); });
    $('.which').textContent = Object.keys(C.EXAMPLES[kind]).every((k) => s[k] === C.EXAMPLES[kind][k]) ? 'Example numbers: edit any box' : 'Your numbers, saved in this browser';
    const kv = (l, x, c = '') => `<div class="kv">${l} <b class="num ${c}">${x}</b></div>`;
    const rate = (n) => n == null ? '—' : num(n, 2) + '%';
    $('.sum').innerHTML = `<div><h3>Your conversion rates</h3>${kv('Click → Sale', rate(v.clickSale))}${kv('Lead → Sale', rate(v.leadSale))}${kv('Break-Even AOV', usd(v.costDeal))}</div>
      <div><h3>Your earnings</h3><div class="hero">${vsl ? 'Total Contract Value' : 'Total Revenue'} <b class="num">${usd(v.contract, 0)}</b></div>${kv('Earning Per Click', usd(v.epc))}${kv('Earning Per Lead', usd(v.epl))}${vsl ? kv('Earning Per Booked Call', usd(v.epCall)) + '<p class="note">Earnings use Cash Collected</p>' : kv('Earning Per Attendee', usd(v.epAttendee))}</div>
      <div><h3>Profitability</h3>${kv('Profit', usd(v.profit, 0), v.profit < 0 ? 'neg' : 'pos')}${kv('ROAS', v.roas == null ? '—' : num(v.roas, 1) + 'x')}<p class="note" style="text-align:right;margin:0">${v.roas == null ? '' : num(v.roas * 100) + '% return'}</p><p class="note">${vsl ? 'Cash Collected' : 'Total Revenue'} − Ad Spend</p></div>`;
  }
  document.addEventListener('input', (e) => {
    const { key, mode } = e.target.dataset;
    if (!mode || mode === 'out') return;
    const n = Number(e.target.value.replace(/[$,%\s]/g, ''));
    if (!Number.isFinite(n) || n < 0) return; // leaving the box puts the last good number back
    const next = mode === 'count' ? C.solve(kind, inputs[kind], key, n) : { ...inputs[kind], [key]: n };
    if (!next) return;
    inputs[kind] = next; save(kind, next); refresh(e.target);
  });
  document.addEventListener('focusout', (e) => { if (e.target.dataset?.mode && e.target.isConnected) refresh(); });
  document.addEventListener('focusin', (e) => { if (e.target.dataset?.mode) e.target.select(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.dataset?.mode) e.target.blur(); });
  function stdDialog({ key, fmt, label }) {
    const id = kind + '.' + key;
    openDialog(`Industry standard: ${label}`, `<label class="wide">${fmt === '%' ? 'Percent' : 'Dollars'}<input name="v" inputmode="decimal" value="${standards[id] ?? ''}" placeholder="Leave empty to remove" autofocus></label>`, (f) => {
      const raw = f.get('v').replace(/[$,%\s]/g, ''), n = Number(raw), next = { ...standards };
      if (!Number.isFinite(n) || n < 0) return 'Enter a number of 0 or more.';
      if (raw === '') delete next[id]; else next[id] = n;
      if (!save('standards', next)) return 'Not saved.';
      standards = next;
    });
  }

  // ---------- events ----------
  const ACT = {
    theme() { const t = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'; document.documentElement.dataset.theme = t; save('theme', t); },
    // Only hides it, without redrawing, so nothing being typed is lost.
    side() {
      const shell = $('.shell'), off = shell.classList.toggle('noside'), end = performance.now() + 340; save('side', !off);
      const follow = () => { // charts keep their width in step with the page while it moves
        $$('.chart').forEach((el) => el.redraw?.());
        if (performance.now() < end) return requestAnimationFrame(follow);
        if (shell.isConnected && shell.classList.contains('noside') === off && (document.activeElement === document.body || document.activeElement.matches('.fold'))) $(off ? '.top .fold' : '.side .fold').focus({ preventScroll: true });
      };
      requestAnimationFrame(follow);
    },
    homespan(d) { homeSpan = d.k; render(); },
    async signout() { await queue; try { await api('logout', {}); location.replace('/login'); } catch (e) { alert(e.message); } },
    oldfile() {
      const a = document.createElement('a'), old = Object.fromEntries(Object.keys(EMPTY).map((k) => [k, load(k, EMPTY[k])]));
      a.href = URL.createObjectURL(new Blob([JSON.stringify(old)], { type: 'application/json' })); a.download = 'portal-data.json'; a.click();
    },
    close() { dialog.close(); },
    dates: datesDialog,
    shift(d) {
      const n = C.span(range.from, range.to) * d.dir, t = today();
      let from = C.addDays(range.from, n), to = C.addDays(range.to, n);
      if (to > t) { from = C.addDays(from, 1 - C.span(t, to)); to = t; }
      range = { preset: null, from, to }; render();
    },
    metric(d) { metric = d.k; render(); },
    kind(d) { kind = d.k; save('kind', kind); render(); },
    reset() { inputs[kind] = { ...C.EXAMPLES[kind] }; save(kind, inputs[kind]); render(); },
    std: stdDialog,
  };
  document.addEventListener('click', (e) => { const b = e.target.closest('[data-act]'); if (b) ACT[b.dataset.act](b.dataset, b); });
  const CHANGE = {
    unit(v) { unit = v; render(); },
    preset(v) { if (PRESETS[v]) { setPreset(v); render(); } },
  };
  document.addEventListener('change', (e) => {
    const d = e.target.dataset;
    // Wait for focus to move on first, so tabbing from box to box survives the redraw.
    if (d.change) setTimeout(() => CHANGE[d.change](e.target.value, d, e.target));
  });
  const FORMS = {};
  // The dialog stays open while you add and tick, so a list can be worked through in one go.
  ACT.todos = (d) => {
    const o = db.clients.find((x) => x.id === d.offer);
    openDialog(`To-do · ${o.name}`, `<div class="wide todo"><input name="text" placeholder="Add a to-do and press Enter" maxlength="200" aria-label="New to-do" autocomplete="off" autofocus><div class="todolist">${todoList(o.id)}</div></div>`, (f) => {
      const text = f.get('text').trim().slice(0, 200), box = $('dialog [name=text]');
      if (!text) return 'Type a to-do first.';
      if (!saveTodos(o.id, [...todos(o.id), { id: crypto.randomUUID(), text }])) return 'Not saved.';
      box.value = ''; box.focus(); $('dialog .todolist').innerHTML = todoList(o.id); $('dialog .error').textContent = ''; render();
      return KEEP_OPEN;
    }, '', 'Add');
    $('dialog [data-act=close]').textContent = 'Done';
  };
  ACT.todostar = (d) => { if (saveTodos(d.offer, todos(d.offer).map((x) => (x.id === d.id ? { ...x, star: !x.star } : x)))) { const l = $('dialog .todolist'); if (l) l.innerHTML = todoList(d.offer); render(); } };
  ACT.tododone = (d, b) => {
    if (b.disabled) return; b.disabled = true; b.closest('li').classList.add('done');
    setTimeout(() => { if (saveTodos(d.offer, todos(d.offer).filter((x) => x.id !== d.id))) { const l = $('dialog .todolist'); if (l) l.innerHTML = todoList(d.offer); render(); } }, matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 380);
  };
  document.addEventListener('submit', (e) => { const d = e.target.dataset; if (d.form) { e.preventDefault(); FORMS[d.form](new FormData(e.target), d); } });
  setInterval(() => { if (!document.hidden) sync(); }, 15000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) sync(); });
  addEventListener('beforeunload', (e) => { if (waiting) e.preventDefault(); });
  // Right-click a client in the left bar. Only the king admin can delete, so only they get this menu.
  const closeMenu = () => $('.menu')?.remove();
  document.addEventListener('contextmenu', (e) => {
    closeMenu();
    const link = e.target.closest('[data-client]'), o = link && me.owner && db.clients.find((x) => x.id === link.dataset.client);
    if (!o) return;
    e.preventDefault();
    const box = link.getBoundingClientRect(), menu = document.createElement('div');
    menu.className = 'menu';
    menu.innerHTML = `<p>${esc(o.name)}</p><a href="#/offers/${o.id}/today">Open</a><button data-act="delclient" data-offer="${o.id}">Delete client</button>`;
    document.body.append(menu);
    menu.style.left = Math.min(box.right + 6, innerWidth - menu.offsetWidth - 8) + 'px';
    menu.style.top = Math.max(8, Math.min(box.top, innerHeight - menu.offsetHeight - 8)) + 'px';
    $('a', menu).focus({ preventScroll: true });
  });
  document.addEventListener('pointerdown', (e) => { if (!e.target.closest('.menu')) closeMenu(); });
  document.addEventListener('click', closeMenu);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeMenu(); });
  addEventListener('hashchange', () => { if (dialog.open) dialog.close(); render(); scrollTo(0, 0); });
  addEventListener('resize', () => $$('.chart').forEach((el) => el.redraw?.()));
  // Opened as a file there is no server to sign in to, so all this offers is the data the old version saved.
  async function start() {
    if (location.protocol !== 'file:') { try { await sync('first'); document.body.classList.toggle('member', !me.owner); } catch { $('#app').innerHTML = '<main class="gate"><p>The portal can’t be reached. Check your connection, then reload.</p></main>'; } return; }
    const has = localStorage.getItem('pc:clients') || localStorage.getItem('pc:calls') || localStorage.getItem('pc:settings') || localStorage.getItem('pc:entries') || localStorage.getItem('pc:funnel') || localStorage.getItem('pc:leads');
    $('#app').innerHTML = `<main class="gate"><h1 class="title">The portal now needs a sign-in</h1><p class="mute">Open it at <a class="blue" href="https://org.paidcoaching.com">org.paidcoaching.com</a>.</p>${has ? '<p class="mute">This browser has data from the old version. Download it, then bring it in on the People page.</p><button class="pill main" data-act="oldfile">Download old data</button>' : ''}</main>`;
  }
  const App = window.App = { api, start, saved, pages, $, $$, esc, num, usd, usdShort, pct, money, today, day, rangeText, longDay, icon, badge, db, put, newId, callsFor, sales, ready, bring, sync, links: () => links, dayKey, range: () => range, rangeTools, options, openDialog, dialog, lineChart, barChart, spread, render, clientPages, ACT, CHANGE, FORMS, editing: null };
})();
