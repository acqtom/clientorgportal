// How to read payments from Stripe, Whop and Commas. connections.js saves what comes back.
const { need } = require('./stop.js');
const { get, list, dayOf, cents, str } = require('./common.js');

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
      const r = await get(this, `${process.env.STRIPE_URL || 'https://api.stripe.com'}/v1/${refunds ? 'refunds' : 'charges'}?${q}`, { Authorization: `Bearer ${key}` });
      const rows = list(this, r.data).map((x) => {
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
      const r = await get(this, `${process.env.WHOP_URL || 'https://api.whop.com'}/api/v1/${refunds ? 'refunds' : 'payments'}?${q}`, { Authorization: `Bearer ${key}`, 'Api-Version-Date': '2026-12-16-2' });
      const rows = list(this, r.data).map((x) => {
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
      const n = Number(at.cursor) || 1, r = await get(this, `${process.env.COMMAS_URL || 'https://www.fanbasis.com'}/public-api/checkout-sessions/transactions?page=${n}&per_page=100`, { 'x-api-key': key });
      const rows = list(this, r.data?.transactions).flatMap((x) => {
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
module.exports = SERVICES;
