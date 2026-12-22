// Starts a real server on a throwaway database and checks who can do what.
const test = require('node:test'), assert = require('node:assert/strict');
const { spawn } = require('node:child_process'), fs = require('node:fs'), os = require('node:os'), http = require('node:http'), path = require('node:path');

test('sign-in, invites and access', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'portal-'));
  // A stand-in for the email service.
  const mail = []; let refuse = false;
  const box = http.createServer((req, res) => { let b = ''; req.on('data', (d) => { b += d; }); req.on('end', () => { mail.push({ auth: req.headers.authorization, ...JSON.parse(b) }); res.writeHead(refuse ? 403 : 200); res.end('{}'); }); });
  await new Promise((r) => box.listen(0, '127.0.0.1', r));
  const child = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], { env: { PATH: process.env.PATH, DATA_DIR: dir, PORT: '0', OWNER_NAME: 'Boss', OWNER_EMAIL: 'Boss@x.co', OWNER_PASSWORD: 'boss-password', RESEND_API_KEY: 'key', MAIL_FROM: 'Portal <hi@x.co>', RESEND_URL: `http://127.0.0.1:${box.address().port}`, ...(process.env.TEST_DATABASE_URL ? { DATABASE_URL: process.env.TEST_DATABASE_URL } : {}) } });
  t.after(() => { child.kill(); box.close(); fs.rmSync(dir, { recursive: true, force: true }); });
  const base = await new Promise((ok, no) => { let out = ''; child.stdout.on('data', (d) => { out += d; const m = out.match(/http:\/\/localhost:\d+/); if (m) ok(m[0]); }); child.stderr.on('data', (d) => { out += d; }); child.on('exit', () => no(Error(out))); });
  const post = async (name, body, cookie = '', headers = {}) => {
    const r = await fetch(`${base}/api/${name}`, { method: 'POST', headers: { 'Content-Type': 'application/json', cookie, ...headers }, body: JSON.stringify(body) });
    return { status: r.status, body: await r.json(), cookie: (r.headers.get('set-cookie') || '').split(';')[0], raw: r.headers.get('set-cookie') };
  };
  const page = async (p, cookie = '') => (await fetch(base + p, { redirect: 'manual', headers: { cookie } })).status;

  // signed out
  assert.equal(await page('/'), 302);
  for (const p of ['/app.js', '/config.js', '/server.js', '/portal.js', '/db.js', '/web/app.js', '/.git/config', '/package.json', '/..%2fserver.js']) assert.equal(await page(p), 404, p);
  for (const n of ['data', 'save', 'people', 'invite', 'password']) assert.equal((await post(n, {})).status, 401, n);
  assert.equal((await post('constructor', {})).status, 404);
  assert.equal((await post('login', { email: 'boss@x.co', password: 'nope' })).status, 401);
  assert.equal((await post('login', { email: 'nobody@x.co', password: 'boss-password' })).status, 401);
  assert.equal((await post('login', { email: 'boss@x.co', password: 'boss-password' }, '', { origin: 'https://evil.example' })).status, 403);

  // king admin
  const login = await post('login', { email: 'BOSS@x.co', password: 'boss-password' }), boss = login.cookie;
  assert.match(login.raw, /HttpOnly; SameSite=Lax/);
  assert.equal(await page('/', boss), 200); assert.equal(await page('/server.js', boss), 404);
  assert.equal((await post('save', { set: [['clients', 'acme', { id: 'acme', name: 'Acme', team: [] }], ['calls', 'c1', { id: 'c1', offer: 'acme', prospect: 'Secret' }], ['settings', 'acme|assets', { a: 1 }]] }, boss)).status, 200);
  // an open portal fetches only what changed since it last asked, and hears about deletions
  const full = (await post('data', {}, boss)).body; assert.ok(full.items.length >= 3 && full.since > 0 && !full.partial);
  for (let i = 0; i < 205; i++) await post('save', { set: [['entries', `acme|x|2026-01-01|n${i}`, i]] }, boss); // more than the few sent again
  await post('save', { set: [['calls', 'c9', { id: 'c9', offer: 'acme', prospect: 'New' }]], del: [['entries', 'acme|x|2026-01-01|n0']] }, boss);
  const step = (await post('data', { version: full.version, since: (await post('data', {}, boss)).body.since - 1, scope: full.scope }, boss)).body;
  assert.equal(step.partial, true); assert.ok(step.items.some((i) => i[1] === 'c9') && !step.items.some((i) => i[1] === 'acme'), 'only what changed'); assert.deepEqual(step.gone, [['entries', 'acme|x|2026-01-01|n0']]);
  assert.equal((await post('data', { version: full.version, since: full.since, scope: 'other' }, boss)).body.partial, undefined, 'a different set of clients gets everything');
  await post('save', { del: [['calls', 'c9'], ...Array.from({ length: 205 }, (_, i) => ['entries', `acme|x|2026-01-01|n${i}`]).slice(1)] }, boss);
  const inv = await post('invite', { name: 'Rep', email: 'rep@x.co', offers: ['investors-blueprint', 'made-up'] }, boss), token = inv.body.link.split('=')[1];
  assert.equal(inv.body.problem, ''); assert.deepEqual(mail[0].to, ['rep@x.co']); assert.equal(mail[0].auth, 'Bearer key'); assert.ok(mail[0].text.includes(inv.body.link) && mail[0].html.includes(inv.body.link));
  refuse = true; const lost = await post('invite', { name: '<b>X', email: 'lost@x.co', offers: [] }, boss);
  assert.equal(lost.body.problem, 'The email service refused it.'); assert.match(lost.body.link, /#invite=/); assert.ok(mail[1].html.includes('&lt;b&gt;X')); refuse = false;
  assert.equal((await post('invite', { name: 'Rep', email: 'REP@x.co', offers: [] }, boss)).status, 400);
  assert.equal((await post('login', { email: 'rep@x.co', password: '' })).status, 401); // invited, no password yet

  // invite works once
  assert.equal((await post('invited', { token })).body.email, 'rep@x.co');
  assert.equal((await post('join', { token, password: 'short' })).status, 400);
  const both = await Promise.all([post('join', { token, password: 'rep-password' }), post('join', { token, password: 'rep-password' })]);
  assert.deepEqual(both.map((r) => r.status).sort(), [200, 404]);
  const rep = both.find((r) => r.status === 200).cookie;

  // member sees and changes only their own client
  const seen = (await post('data', {}, rep)).body;
  assert.equal(seen.user.owner, false); assert.deepEqual(seen.items.map((i) => i[1]), ['investors-blueprint']);
  const save = async (set, del) => (await post('save', { set, del }, rep)).status, IB = 'investors-blueprint';
  assert.equal(await save([['calls', 'c2', { id: 'c2', offer: IB }]]), 200);
  assert.equal(await save([['huddles', `${IB}|2026-12-10|notes`, { text: 'Hi' }]]), 200); assert.equal(await save([['huddles', 'acme|2026-12-10|notes', { text: 'Hi' }]]), 403); assert.equal(await save([], [['huddles', `${IB}|2026-12-10|notes`]]), 200);
  assert.equal(await save([['settings', `${IB}|pay`, {}]]), 403);
  assert.equal(await save([['calls', 'c3', { id: 'c3', offer: 'acme' }]]), 403);
  assert.equal(await save([['calls', 'c1', { id: 'c1', offer: IB }]]), 403); // taking over another client's call
  assert.equal(await save([], [['calls', 'c1']]), 403);
  assert.equal(await save([['clients', IB, { id: IB, name: 'Mine' }]]), 403);
  assert.equal(await save([], [['clients', IB]]), 403);
  assert.equal(await save([['users', 'x', {}]]), 400);
  assert.equal(await save([['calls', 'c4', { id: 'c4', offer: IB }], ['calls', 'c5', { id: 'c5', offer: 'acme' }]]), 403);
  assert.ok(!(await post('data', {}, rep)).body.items.some((i) => i[1] === 'c4'), 'a refused save changes nothing');
  for (const n of ['people', 'invite', 'link', 'access', 'remove']) assert.equal((await post(n, {}, rep)).status, 403, n);

  // access, removal, deleting a client
  const { joined, open } = (await post('people', {}, boss)).body.people.find((p) => p.email === 'lost@x.co'); assert.deepEqual([joined, open], [false, true], 'invited, and the link still works');
  const people = (await post('people', {}, boss)).body.people, id = people.find((p) => p.email === 'rep@x.co').id, king = people.find((p) => p.role === 'owner').id;
  assert.ok(!JSON.stringify(people).includes('password'));
  assert.equal((await post('remove', { id: king }, boss)).status, 400);
  await post('access', { id, offers: ['acme'] }, boss);
  assert.deepEqual((await post('data', {}, rep)).body.items.map((i) => i[1]).sort(), ['acme', 'acme|assets', 'c1']);
  await post('save', { del: [['clients', 'acme']] }, boss);
  assert.deepEqual((await post('data', {}, rep)).body.items, []);
  assert.ok(!(await post('data', {}, boss)).body.items.some((i) => i[1] === 'c1'));
  assert.equal((await post('save', { set: [['calls', 'c9', { id: 'c9', offer: 'acme' }]] }, boss)).status, 409);

  // passwords
  assert.equal((await post('password', { current: 'wrong', next: 'rep-password-2' }, rep)).status, 403);
  const again = await post('password', { current: 'rep-password', next: 'rep-password-2' }, rep);
  assert.equal(again.status, 200); assert.equal((await post('data', {}, rep)).status, 401); assert.equal((await post('data', {}, again.cookie)).status, 200);
  await post('remove', { id }, boss); assert.equal((await post('data', {}, again.cookie)).status, 401);
  for (let i = 0; i < 10; i++) await post('login', { email: 'guess@x.co', password: 'x' });
  assert.equal((await post('login', { email: 'guess@x.co', password: 'x' })).status, 429);
  await post('logout', {}, boss); assert.equal((await post('data', {}, boss)).status, 401);
  const raw = fs.readdirSync(dir, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => fs.readFileSync(path.join(f.parentPath, f.name), 'latin1')).join('');
  assert.ok(!raw.includes('boss-password') && !raw.includes(token) && !raw.includes(boss.split('=')[1]), 'no password, invite or session is stored readable');
});
