// Stand-ins for Stripe, Whop and Commas, shaped like their documented answers.
const test = require('node:test'), assert = require('node:assert/strict');
const { spawn } = require('node:child_process'), fs = require('node:fs'), os = require('node:os'), http = require('node:http'), path = require('node:path');
const C = require('../web/calc.js');

test('payments become cash, units and AOV', () => {
  const call = (o) => C.normalise({ offer: 'x', date: '2026-12-05', bookedOn: '2026-12-01', type: 'first', closer: 'Ben', setter: '', funnel: 'VSL', phone: '', outcome: 'Closed', pitched: true, plan: 'full', revenue: 3000, payments: [{ date: '2026-12-05', amount: 999, kind: 'new' }], ...o });
  const pay = (id, date, amount, email, o) => ({ id, source: 'stripe', date, at: Date.parse(date) / 1000, amount, email, name: '', phone: '', who: '', ...o });
  const calls = [call({ id: 'a', email: 'Ana@x.co' }), call({ id: 'b', email: 'bo@x.co', outcome: 'No Close', revenue: 0, payments: [] })];
  const pays = [pay('2', '2026-12-20', 500, 'ana@x.co'), pay('1', '2026-12-06', 1000, 'ana@x.co'), pay('3', '2026-12-07', 200, 'other@x.co'), pay('4', '2026-12-08', 50, 'z@x.co', { currency: 'EUR' }), { id: 'r', of: '1', source: 'stripe', date: '2026-12-21', at: 1, refund: 100 }];
  const r = C.live(calls, pays), s = C.stats(r.calls, '2026-12-01', '2026-12-31');
  assert.deepEqual([s.cash, s.deals, s.worth, s.revenue, s.refunds, s.newCash, s.remainder], [1700, 2, 1200, 3200, 100, 1200, 500]);
  assert.equal(s.closes, 1); assert.equal(s.closeRate, 0.5); assert.deepEqual(r.other, { EUR: 1 });
  assert.deepEqual(r.unmatched.map((x) => [x.key, x.total]), [['other@x.co', 200]]);
  assert.equal(C.stats(r.calls.filter((c) => c.closer === 'Ben'), '2026-12-01', '2026-12-31').cash, 1500);
  assert.equal(C.buckets(r.calls, '2026-12-01', '2026-12-31', 'Weekly').reduce((n, b) => n + b.revenue, 0), 3200);
  const late = C.stats(r.calls, '2026-12-15', '2026-12-31'); assert.deepEqual([late.cash, late.deals], [500, 0]); // paying again is cash, not a unit
  const same = C.live(calls, pays, { 'other@x.co': 'a' }), t = C.stats(same.calls, '2026-12-01', '2026-12-31'); // one person, two emails
  assert.deepEqual([t.cash, t.deals, t.worth, same.unmatched.length], [1700, 1, 1000, 0]);
  const none = C.live(calls, pays, { 'other@x.co': 'none' }); assert.equal(none.unmatched.length, 0); assert.equal(C.stats(none.calls, '2026-12-01', '2026-12-31').deals, 2);
  const phone = C.live([call({ id: 'a', email: '', phone: '+1 (305) 555-0100' })], [pay('1', '2026-12-06', 10, 'new@x.co', { phone: '3055550100' })]); assert.equal(phone.unmatched.length, 0);
});

test('connecting Stripe, Whop and Commas', async (t) => {
  const now = Math.floor(Date.now() / 1000), iso = (s) => new Date(s * 1000).toISOString(), usd = (n) => ({ amount: n.toFixed(2), currency: 'usd', decimals: 2 });
  const charge = (id, o) => ({ id, created: now - 864000, currency: 'usd', paid: true, status: 'succeeded', amount: 100000, amount_captured: 100000, customer: 'cus_' + id, billing_details: { email: `${id}@X.co`, name: id, phone: null }, ...o });
  const charges = [...Array.from({ length: 120 }, (_, i) => charge('ch_' + i)), charge('ch_failed', { paid: false, status: 'failed' }), charge('ch_pending', { status: 'pending' }), charge('ch_yen', { currency: 'jpy', amount_captured: 5000 })];
  const seen = []; let blocked = false, extra = [];
  const fake = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x'), q = u.searchParams, send = (b, s = 200) => { res.writeHead(s, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(b)); };
    seen.push(req.url);
    if (u.pathname.startsWith('/v1/')) {
      const k = req.headers.authorization; if (k === 'Bearer rk_live_noaccess') return send({ error: {} }, 403); if (k !== 'Bearer rk_live_goodkey1234' || blocked) return send({ error: {} }, 401);
      if (u.pathname === '/v1/refunds') return send({ data: [{ id: 're_1', created: now - 1000, amount: 25000, currency: 'usd', charge: 'ch_0', status: 'succeeded' }, { id: 're_2', created: now, amount: 100, currency: 'usd', charge: 'ch_1', status: 'failed' }], has_more: false });
      const all = [...charges, ...extra].filter((x) => x.created >= Number(q.get('created[gte]') || 0)), i = q.get('starting_after') ? all.findIndex((x) => x.id === q.get('starting_after')) + 1 : 0;
      return send({ data: all.slice(i, i + 100), has_more: all.length > i + 100 });
    }
    if (u.pathname.startsWith('/api/v1/')) {
      if (req.headers.authorization !== 'Bearer whop-good-key' || !req.headers['api-version-date']) return send({ error: {} }, 401);
      const page_info = { has_next_page: false, end_cursor: null };
      if (u.pathname.endsWith('refunds')) return send({ data: [], page_info });
      if (!q.get('after')) return send({ data: [{ id: 'pay_1', status: 'paid', created_at: iso(now - 5000), paid_at: iso(now - 4000), currency: 'eur', total: { ...usd(90), currency: 'eur' }, usd_total: usd(100), customer_email: 'w@x.co', customer_phone: null, user: { id: 'user_1', name: 'Wendy', username: 'w' } }], page_info: { has_next_page: true, end_cursor: 'c2' } });
      return send({ data: [{ id: 'pay_2', status: 'open', created_at: iso(now), paid_at: null, currency: 'usd', total: usd(100), usd_total: usd(100), customer_email: null, user: null }], page_info });
    }
    if (req.headers['x-api-key'] !== 'commas-good-key') return send({ status: 'error' }, 401);
    const n = +q.get('page');
    send({ status: 'success', data: { transactions: [{ id: 900 + n, transaction_date: iso(now - n), fan: { id: 'f' + n, name: 'Jane', email: 'jane@x.co', phone: '3055550100' }, refunds: n === 2 ? [{ id: 'rf', amount: 5 }] : [], amount: 29.99 }], pagination: { current_page: n, has_more: n < 2 } } });
  });
  await new Promise((r) => fake.listen(0, '127.0.0.1', r));
  const at = `http://127.0.0.1:${fake.address().port}`, dir = fs.mkdtempSync(path.join(os.tmpdir(), 'portal-'));
  const children = []; t.after(() => { children.forEach((c) => c.kill()); fake.close(); fs.rmSync(dir, { recursive: true, force: true }); });
  const boot = async (env) => {
    const child = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], { env: { PATH: process.env.PATH, DATA_DIR: dir, PORT: '0', OWNER_NAME: 'Boss', OWNER_EMAIL: 'boss@x.co', OWNER_PASSWORD: 'boss-password', STRIPE_URL: at, WHOP_URL: at, COMMAS_URL: at, ...(process.env.TEST_DATABASE_URL ? { DATABASE_URL: process.env.TEST_DATABASE_URL } : {}), ...env } }); children.push(child);
    const base = await new Promise((ok, no) => { let out = ''; child.stdout.on('data', (d) => { out += d; const m = out.match(/http:\/\/localhost:\d+/); if (m) ok(m[0]); }); child.stderr.on('data', (d) => { out += d; }); child.on('exit', () => no(Error(out))); });
    const post = async (name, body, cookie = '') => { const r = await fetch(`${base}/api/${name}`, { method: 'POST', headers: { 'Content-Type': 'application/json', cookie }, body: JSON.stringify(body) }); return { status: r.status, body: await r.json(), zip: r.headers.get('content-encoding'), cookie: (r.headers.get('set-cookie') || '').split(';')[0] }; };
    return { post, stop: () => new Promise((r) => { child.on('exit', r); child.kill(); }) };
  };
  const IB = 'investors-blueprint';
  // without the encryption secret nothing can be connected
  let s = await boot({}), boss = (await s.post('login', { email: 'boss@x.co', password: 'boss-password' })).cookie;
  const setup = (await s.post('setup', {}, boss)).body; assert.equal(setup.ready, false); assert.ok(setup.value.length >= 32);
  assert.equal((await s.post('connect', { offer: IB, service: 'stripe', key: 'rk_live_goodkey1234' }, boss)).status, 503);
  await s.stop(); s = await boot({ CONNECTIONS_KEY: setup.value });
  const { post } = s, connect = (service, key, who = boss, offer = IB) => post('connect', { offer, service, key }, who);
  const run = async (service, body = {}, who = boss) => { let r, n = 0; do { r = await post('sync', { offer: IB, service, ...body }, who); } while (r.body.more && ++n < 20); return r; };
  const data = async (who = boss) => (await post('data', {}, who)).body, pays = async () => (await data()).items.filter((i) => i[0] === 'payments').map((i) => i[2]);

  // bad keys are refused and not saved
  assert.match((await connect('stripe', 'pk_live_abcdefgh')).body.error, /publishable/); assert.match((await connect('stripe', 'rk_test_abcdefgh')).body.error, /test key/);
  assert.match((await connect('stripe', 'rk_live_wrongkey')).body.error, /didn’t accept/); assert.match((await connect('stripe', 'rk_live_noaccess')).body.error, /Charges and Refunds/);
  for (const k of ['', 'has space in it', 'line\nbreak-key', 5]) assert.equal((await connect('whop', k)).status, 400);
  assert.equal((await connect('constructor', 'whatever-key')).status, 400); assert.equal((await connect('whop', 'whop-good-key', boss, 'made-up')).status, 409);
  assert.deepEqual((await data()).links, []);

  // Stripe: pages, failed and pending left out, refunds, other currencies marked
  assert.equal((await connect('stripe', 'rk_live_goodkey1234')).status, 200); assert.equal((await data()).links[0].ready, false);
  await run('stripe'); let got = await pays();
  assert.equal(got.filter((p) => p.amount && !p.currency).length, 120); assert.equal(got.filter((p) => p.amount).reduce((n, p) => n + (p.currency ? 0 : p.amount), 0), 120000);
  assert.deepEqual(got.filter((p) => p.refund).map((p) => [p.refund, p.of]), [[250, `${IB}|stripe|ch_0`]]);
  assert.deepEqual(got.filter((p) => p.currency).map((p) => [p.amount, p.currency]), [[5000, 'JPY']]); assert.equal(got.find((p) => p.id.endsWith('ch_5')).email, 'ch_5@x.co');
  const first = await data(); assert.equal(first.links[0].ready, true); assert.equal(first.links[0].hint, '1234'); assert.equal(first.links[0].due, false);
  assert.ok(!JSON.stringify(first).includes('goodkey'));

  // updates: nothing new changes nothing; a cleared payment and a new one come in; a bad key keeps the old numbers
  let calls = seen.length; await run('stripe'); assert.equal(seen.length, calls, 'not read again within ten minutes');
  await run('stripe', { now: true }); assert.equal((await data()).version, first.version); assert.ok(seen.slice(calls).every((u) => u.includes('created%5Bgte%5D')));
  charges.find((c) => c.id === 'ch_pending').status = 'succeeded'; extra = [charge('ch_new', { created: now })]; await run('stripe', { now: true }); assert.equal((await pays()).filter((p) => p.amount && !p.currency).length, 122);
  blocked = true; assert.match((await run('stripe', { now: true })).body.error, /didn’t accept/); assert.match((await data()).links[0].error, /didn’t accept/); assert.equal((await pays()).filter((p) => p.amount && !p.currency).length, 122); blocked = false;
  await run('stripe', { now: true }); assert.equal((await data()).links[0].error, '');

  // Whop in dollars, Commas page by page
  assert.equal((await connect('whop', ' whop-good-key ')).status, 200); await run('whop'); assert.equal((await connect('commas', 'commas-good-key')).status, 200); await run('commas'); got = await pays();
  assert.deepEqual(got.filter((p) => p.source === 'whop').map((p) => [p.amount, p.email, p.name, p.currency]), [[100, 'w@x.co', 'Wendy', undefined]]);
  assert.deepEqual(got.filter((p) => p.source === 'commas').map((p) => [p.amount ?? -p.refund, p.email]), [[29.99, 'jane@x.co'], [29.99, 'jane@x.co'], [-5, undefined]]);

  // members: their own clients only, no key details, and no way to fake a payment
  const join = async (email, offers) => { const token = (await post('invite', { name: 'M', email, offers }, boss)).body.link.split('=')[1]; return (await post('join', { token, password: 'member-password' })).cookie; };
  const rep = await join('rep@x.co', [IB]), out = await join('out@x.co', []);
  const view = await data(rep); assert.deepEqual(Object.keys(view.links[0]).sort(), ['due', 'offer', 'ready', 'service']); assert.ok(view.items.some((i) => i[0] === 'payments'));
  assert.deepEqual([(await data(out)).links, (await data(out)).items], [[], []]);
  assert.equal((await post('sync', { offer: IB, service: 'stripe' }, out)).status, 404); assert.equal((await post('sync', { offer: IB, service: 'stripe' }, rep)).status, 200); assert.equal((await post('sync', {}, '')).status, 401);
  for (const n of ['connect', 'disconnect', 'setup']) assert.equal((await post(n, { offer: IB, service: 'stripe' }, rep)).status, 403);
  assert.equal((await post('save', { set: [['payments', 'x', { id: 'x', offer: IB, amount: 1 }]] }, boss)).status, 400);
  assert.equal((await post('save', { set: [['settings', `${IB}|payers`, {}]] }, rep)).status, 403);

  // replacing, disconnecting, deleting a client
  await post('disconnect', { offer: IB, service: 'stripe' }, boss); got = await pays(); assert.deepEqual([...new Set(got.map((p) => p.source))].sort(), ['commas', 'whop']);
  await post('save', { del: [['clients', IB]] }, boss); assert.deepEqual([(await data()).links, await pays()], [[], []]);
  if (!process.env.TEST_DATABASE_URL) {
    await post('save', { set: [['clients', IB, { id: IB, name: 'IB', team: [] }]] }, boss); await connect('whop', 'whop-good-key'); await s.stop();
    const raw = fs.readdirSync(dir, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => fs.readFileSync(path.join(f.parentPath, f.name), 'latin1')).join('');
    assert.ok(!raw.includes('whop-good-key') && !raw.includes('rk_live_goodkey') && !raw.includes(setup.value), 'keys are never stored readable');
    s = await boot({ CONNECTIONS_KEY: 'a different secret that is long enough' }); assert.match((await s.post('sync', { offer: IB, service: 'whop', now: true }, boss)).body.error, /Connect it again/);
  }
});

test('cash changed by hand: tops up what is owed, and gives way to the real payment', () => {
  const call = (o) => C.normalise({ offer: 'x', date: '2026-12-05', bookedOn: '2026-12-01', type: 'first', closer: 'Ben', setter: '', funnel: 'VSL', phone: '', pitched: true, plan: 'full', ...o }), pay = (id, date, amount, email) => ({ id, source: 'stripe', date, at: Date.parse(date) / 1000, amount, email, name: '', phone: '', who: '' });
  const of = (own, pays, o) => { const r = C.live([call({ id: 'h', email: 'h@x.co', outcome: 'Closed', revenue: 3000, payments: own, ...o })], pays), s = C.stats(r.calls, '2026-12-01', '2026-12-31'); return [C.paid(r.calls[0]), s.cash, s.deals, s.revenue]; };
  const half = pay('1', '2026-12-06', 1500, 'h@x.co'), rest = pay('2', '2026-12-09', 1500, 'h@x.co'), hand = (n, date = '2026-12-08') => ({ date, amount: n, kind: 'remainder', byHand: true });
  assert.deepEqual(of([], [half]), [1500, 1500, 1, 3000]); assert.deepEqual(of([hand(1500)], [half]), [3000, 3000, 1, 3000]); assert.deepEqual(of([hand(1500)], [half, rest]), [3000, 3000, 1, 3000], 'not counted twice');
  assert.deepEqual(of([hand(500)], [half, pay('2', '2026-12-09', 1000, 'h@x.co')]), [3000, 3000, 1, 3000]); assert.deepEqual(of([hand(-500)], [half]), [1000, 1000, 1, 3000]); assert.deepEqual(of([hand(1000)], []), [1000, 1000, 1, 3000], 'paid only by hand is still a sale');
  assert.deepEqual(of([{ date: '2026-12-02', amount: 900, kind: 'new' }], [half]), [1500, 1500, 1, 3000], 'cash typed before the processor was connected still doesn’t count');
});
