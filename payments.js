// Brings each client's payments in from Stripe, Whop and Commas. Keys are encrypted before they are saved and never leave the server.
const crypto = require('node:crypto');
const { one, all, run, transaction } = require('./db.js');
const { Stop, need } = require('./stop.js');

// ---------- keys ----------
// CONNECTIONS_KEY lives in Vercel, not in the database, so a copy of the database alone can't open the keys.
const secret = () => { const k = process.env.CONNECTIONS_KEY || ''; return k.length >= 32 ? crypto.createHash('sha256').update(k).digest() : null; };
function lock(text, tied) {
  const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', secret(), iv); c.setAAD(Buffer.from(tied));
  return Buffer.concat([iv, c.update(text, 'utf8'), c.final(), c.getAuthTag()]).toString('base64');
}
function unlock(saved, tied) {
  const b = Buffer.from(saved, 'base64'), key = secret();
  try {
    const d = crypto.createDecipheriv('aes-256-gcm', key, b.subarray(0, 12)); d.setAAD(Buffer.from(tied)); d.setAuthTag(b.subarray(-16));
    return Buffer.concat([d.update(b.subarray(12, -16)), d.final()]).toString('utf8');
  } catch { throw new Stop(400, 'The saved key can’t be opened because CONNECTIONS_KEY changed. Connect it again.'); }
}

// ---------- the three services ----------
async function get(name, url, headers) {
  let r; try { r = await fetch(url, { headers: { Accept: 'application/json', ...headers }, redirect: 'error', signal: AbortSignal.timeout(20000) }); } catch { throw new Stop(502, `${name} couldn’t be reached. Try again in a minute.`); }
  if (r.status === 401) throw new Stop(400, `${name} didn’t accept that key. Copy it again and check it hasn’t been deleted.`);
  if (r.status === 403) throw new Stop(400, `That ${name} key isn’t allowed to read payments. ${SERVICES[name.toLowerCase()].access}`);
  if (r.status === 429) throw new Stop(502, `${name} asked us to slow down. It will try again in a few minutes.`);
  const body = await r.json().catch(() => null);
  if (!r.ok || !body) { console.error(`${name} answered ${r.status}`); throw new Stop(502, `${name} had a problem (${r.status}). It will try again in a few minutes.`); }
  return body;
}
const list = (name, v) => { if (!Array.isArray(v)) throw new Stop(502, `${name} sent something unexpected. It will try again in a few minutes.`); return v; };
// Pages count days in this timezone (reportingTimezone in web/config.js).
const dayOf = (ms) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(ms);
const cents = (n) => Math.round(n * 100) / 100;
const str = (v) => String(v ?? '').trim().slice(0, 200);
const when = (v) => { const ms = typeof v === 'number' ? v * 1000 : Date.parse(v); return Number.isFinite(ms) ? { at: Math.floor(ms / 1000), date: dayOf(ms) } : null; };
const plain = (m) => (m == null ? 0 : Number(m.amount ?? m) || 0);
// Only dollars are added up. Anything else is kept with its currency, so the portal can say it was left out.
const coin = (c) => (c && String(c).toLowerCase() !== 'usd' ? { currency: String(c).toUpperCase().slice(0, 5) } : {});
const NO_CENTS = new Set('bif clp djf gnf jpy kmf krw mga pyg rwf ugx vnd vuv xaf xof xpf'.split(' '));

// Each step returns rows of [id, record], or [id, null] when that payment doesn't count, and where to carry on from.
const STEP = { payments: 'refunds' };
const onward = (at, next) => (next ? { step: at.step, cursor: next } : STEP[at.step] ? { step: STEP[at.step], cursor: '' } : null);
const SERVICES = {
  stripe: {
    name: 'Stripe', access: 'Use a restricted key with Read turned on for “Charges and Refunds”.',
    check(key) {
      need(!/^pk_/.test(key), 'That’s the publishable key. Use a restricted key, which starts with rk_live_.');
      need(!/^[rs]k_test_/.test(key), 'That’s a test key, so it has no real payments. Use one that starts with rk_live_.');
      need(/^[rs]k_live_/.test(key), 'A Stripe key starts with rk_live_ or sk_live_.');
    },
    async page(key, at, since) {
      const refunds = at.step === 'refunds', q = new URLSearchParams({ limit: 100, ...(since ? { 'created[gte]': Math.floor(since / 1000) } : {}), ...(at.cursor ? { starting_after: at.cursor } : {}) });
      const r = await get('Stripe', `${process.env.STRIPE_URL || 'https://api.stripe.com'}/v1/${refunds ? 'refunds' : 'charges'}?${q}`, { Authorization: `Bearer ${key}` });
      const rows = list('Stripe', r.data).map((x) => {
        const t = when(x.created), money = (n) => cents(n / (NO_CENTS.has(x.currency) ? 1 : 100));
        if (refunds) return [x.id, t && x.charge && !['failed', 'canceled'].includes(x.status) && x.amount > 0 ? { ...t, refund: money(x.amount), of: str(x.charge), ...coin(x.currency) } : null];
        const b = x.billing_details || {}, n = x.amount_captured ?? x.amount;
        return [x.id, t && x.paid && x.status === 'succeeded' && n > 0 ? { ...t, amount: money(n), email: str(b.email || x.receipt_email).toLowerCase(), name: str(b.name), phone: str(b.phone), who: str(x.customer), ...coin(x.currency) } : null];
      });
      return { rows, next: onward(at, r.has_more && r.data.at(-1)?.id) };
    },
  },
  whop: {
    name: 'Whop', access: 'Give it the payment:basic:read and member:email:read permissions.',
    check() {},
    async page(key, at, since) {
      const refunds = at.step === 'refunds', q = new URLSearchParams({ first: 100, order: 'created_at', direction: 'asc', ...(since ? { created_after: new Date(since).toISOString() } : {}), ...(at.cursor ? { after: at.cursor } : {}) });
      const r = await get('Whop', `${process.env.WHOP_URL || 'https://api.whop.com'}/api/v1/${refunds ? 'refunds' : 'payments'}?${q}`, { Authorization: `Bearer ${key}`, 'Api-Version-Date': '2026-12-16-2' });
      const rows = list('Whop', r.data).map((x) => {
        const t = when(refunds ? x.created_at : x.paid_at || x.created_at);
        if (refunds) { const n = plain(x.amount); return [x.id, t && x.payment_id && !['failed', 'canceled'].includes(x.status) && n > 0 ? { ...t, refund: cents(n), of: str(x.payment_id), ...coin(x.amount?.currency) } : null]; }
        const usd = plain(x.usd_total), n = usd || plain(x.total);
        return [x.id, t && x.status === 'paid' && n > 0 ? { ...t, amount: cents(n), email: str(x.customer_email).toLowerCase(), name: str(x.user?.name || x.billing_address?.name || x.user?.username), phone: str(x.customer_phone), who: str(x.user?.id), ...(usd ? {} : coin(x.currency)) } : null];
      });
      return { rows, next: onward(at, r.page_info?.has_next_page && r.page_info.end_cursor) };
    },
  },
  commas: {
    name: 'Commas', access: 'Give it the checkout-sessions scope.', everything: true, // Commas can't be asked for new payments only, so each update reads the whole list
    check() {},
    async page(key, at) {
      const n = Number(at.cursor) || 1, r = await get('Commas', `${process.env.COMMAS_URL || 'https://www.fanbasis.com'}/public-api/checkout-sessions/transactions?page=${n}&per_page=100`, { 'x-api-key': key });
      const rows = list('Commas', r.data?.transactions).flatMap((x) => {
        const t = when(x.transaction_date), f = x.fan || {}, id = String(x.id);
        if (!t || !(Number(x.amount) > 0)) return [[id, null]];
        const back = (Array.isArray(x.refunds) ? x.refunds : []).map((y, i) => {
          const sent = Number(y.amount ?? y.refund_amount) || (y.refund_amount_cents || y.amount_cents || 0) / 100;
          return [`${id}-refund-${y.id ?? i + 1}`, sent > 0 ? { ...(when(y.created_at || y.refunded_at || y.date) || t), refund: cents(sent), of: id } : null];
        });
        return [[id, { ...t, amount: cents(Number(x.amount)), email: str(f.email).toLowerCase(), name: str(f.name), phone: str(f.phone), who: str(f.id) }], ...back];
      });
      return { rows, next: r.data.pagination?.has_more && rows.length ? { step: 'payments', cursor: String(n + 1) } : null };
    },
  },
};
const START = { step: 'payments', cursor: '' }, OVERLAP = 30 * 864e5; // a bank payment can take days to clear, so each update looks back a month
const service = (s) => { need(typeof s === 'string' && Object.hasOwn(SERVICES, s), 'Bad request.'); return SERVICES[s]; };

// ---------- saving ----------
// Writes only what changed, and only if the connection is still the one this update started with.
const store = (c, rows, state, done) => transaction(async (q) => {
  await q.one('SELECT v FROM meta FOR UPDATE'); // same order as a normal save, so the two never block each other
  if (!await q.one('SELECT 1 AS x FROM connections WHERE id=$1', c.id)) return false;
  const want = new Map(rows.map(([id, v]) => { const key = `${c.offer}|${c.service}|${str(id)}`; return [key, v && JSON.stringify({ id: key, offer: c.offer, source: c.service, ...v, ...(v.of ? { of: `${c.offer}|${c.service}|${v.of}` } : {}) })]; }));
  const old = new Map((await q.all("SELECT id, value FROM items WHERE kind='payments' AND id=ANY($1::text[])", [...want.keys()])).map((x) => [x.id, x.value]));
  const set = [...want].filter(([id, v]) => v && v !== old.get(id)), del = [...want].filter(([id, v]) => !v && old.has(id)).map(([id]) => id);
  if (set.length) await q.run("INSERT INTO items(kind, id, offer, value) SELECT 'payments', id, $1, value FROM unnest($2::text[], $3::text[]) AS t(id, value) ON CONFLICT(kind, id) DO UPDATE SET value=excluded.value", c.offer, set.map((x) => x[0]), set.map((x) => x[1]));
  if (del.length) await q.run("DELETE FROM items WHERE kind='payments' AND id=ANY($1::text[])", del);
  if (set.length || del.length) await q.run('UPDATE meta SET v=v+1');
  await q.run('UPDATE connections SET state=$1, ready=ready OR $2, error=$3 WHERE id=$4', JSON.stringify(state), done, '', c.id);
  return true;
});
// Reads for a few seconds and remembers its place, so a long history comes in over several calls.
async function update(c) {
  const s = SERVICES[c.service], state = JSON.parse(c.state), began = state.began || Date.now(), stop = Date.now() + 15000;
  let at = state.at || START;
  try {
    const key = unlock(c.key, `${c.offer}|${c.service}`);
    do {
      const { rows, next } = await s.page(key, at, s.everything ? 0 : state.since);
      const last = next ? { since: state.since, began, at: next } : { since: began - OVERLAP };
      if (!await store(c, rows, last, !next)) return { more: false };
      at = next;
    } while (at && Date.now() < stop);
    return { more: !!at };
  } catch (e) {
    if (!(e instanceof Stop)) throw e;
    await run('UPDATE connections SET error=$1 WHERE id=$2', e.message, c.id);
    return { more: false, error: e.message };
  }
}

// ---------- what the portal calls ----------
const WAIT = 10 * 6e4, STUCK = 9e4;
// Members learn only that a service is connected. The king admin also sees the last four characters and any problem.
async function links(u) {
  const rows = await all('SELECT offer, service, hint, ready, error, synced, busy, state FROM connections WHERE $1::boolean OR offer=ANY($2::text[]) ORDER BY offer, service', u.owner, u.offers), now = Date.now();
  return rows.map((r) => ({
    offer: r.offer, service: r.service, ready: r.ready, due: Number(r.busy) < now - STUCK && (Number(r.synced) < now - WAIT || (!r.error && !!JSON.parse(r.state).at)),
    ...(u.owner ? { hint: r.hint, error: r.error } : {}),
  }));
}
// Any signed-in person's open portal keeps the numbers fresh. One update per connection runs at a time.
async function sync(u, b) {
  const s = service(b.service); need(typeof b.offer === 'string' && (u.owner || u.offers.includes(b.offer)), 'Not found.', 404);
  need(secret(), NOT_SET(s), 503);
  const now = Date.now(), c = await one(`UPDATE connections SET busy=$1 WHERE offer=$2 AND service=$3 AND busy<$4 AND ($5::boolean OR synced<$6 OR state LIKE '%"at"%') RETURNING *`, now, b.offer, b.service, now - STUCK, u.owner && b.now === true, now - WAIT);
  if (!c) return { more: false };
  try { const r = await update(c); return u.owner ? r : { more: r.more }; } finally { await run('UPDATE connections SET busy=0, synced=$1 WHERE id=$2 AND busy=$3', Date.now(), c.id, now); }
}
const NOT_SET = (s) => `One setup step first: add CONNECTIONS_KEY in Vercel, then redeploy. After that you can connect ${s.name}.`;
async function connect(b) {
  const s = service(b.service), key = typeof b.key === 'string' ? b.key.trim() : '';
  need(secret(), NOT_SET(s), 503);
  need(/^[\x21-\x7e]{8,500}$/.test(key), `Paste the ${s.name} API key.`);
  s.check(key);
  await s.page(key, START, 0); // a key that can't read payments is refused here, before anything is saved
  if (!s.everything) await s.page(key, { step: 'refunds', cursor: '' }, 0);
  await transaction(async (q) => {
    await q.one('UPDATE meta SET v=v+1 RETURNING v');
    need(await q.one("SELECT 1 AS x FROM items WHERE kind='clients' AND id=$1", String(b.offer)), 'That client has been deleted.', 409);
    await drop(q, b.offer, b.service); // a new key may be a different account, so its payments start from scratch
    await q.run("INSERT INTO connections(id, offer, service, key, hint, state) VALUES($1,$2,$3,$4,$5,'{}')", crypto.randomUUID(), b.offer, b.service, lock(key, `${b.offer}|${b.service}`), key.slice(-4));
  });
  return {};
}
async function drop(q, offer, name) {
  await q.run('DELETE FROM connections WHERE offer=$1 AND service=$2', offer, name);
  await q.run("DELETE FROM items WHERE kind='payments' AND offer=$1 AND starts_with(id, $2)", offer, `${offer}|${name}|`);
}
async function disconnect(b) {
  service(b.service); need(typeof b.offer === 'string', 'Bad request.');
  await transaction(async (q) => { await q.one('UPDATE meta SET v=v+1 RETURNING v'); await drop(q, b.offer, b.service); });
  return {};
}
module.exports = { links, sync, connect, disconnect, isSetUp: () => !!secret() };
