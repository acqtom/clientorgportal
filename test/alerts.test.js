// #org-notis: a problem that lasts is posted once, and again when it's fixed.
const test = require('node:test'), assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path'), http = require('http');
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'alerts-')); process.env.CONNECTIONS_KEY = 'k'.repeat(40);
test('problems are posted to #org-notis', async (t) => {
  const posts = [], S = { fail: false };
  const fake = http.createServer((req, res) => { let b = ''; req.on('data', (d) => { b += d; }); req.on('end', () => { if (S.fail) { res.writeHead(404); return res.end(); } posts.push(JSON.parse(b).content); res.writeHead(204); res.end(); }); });
  await new Promise((r) => fake.listen(0, '127.0.0.1', r)); process.env.DISCORD_URL = `http://127.0.0.1:${fake.address().port}`;
  const root = path.join(__dirname, '..'), db = require(root + '/db.js'), C = require(root + '/connections.js');
  t.after(() => { fake.close(); fs.rmSync(process.env.DATA_DIR, { recursive: true, force: true }); });
  await db.ready(); await db.run("INSERT INTO items(kind, id, offer, value) VALUES('clients', 'ib', 'ib', '{\"name\":\"Investors Blueprint\"}')");
  await C.alerts(); // nothing connected: nothing happens
  await C.connect({ service: 'discordalerts', key: 'https://discord.com/api/webhooks/12345678901234/' + 'a'.repeat(60) });
  assert.equal(posts.length, 1); assert.match(posts[0], /Problems with the paidcoaching\.com portal/);
  await db.run("INSERT INTO connections(id, offer, service, key, hint, state, error) VALUES('g', 'ib', 'ghl', 'x', 'xxxx', '{}', 'GoHighLevel didn’t accept that key.')");
  await db.run("INSERT INTO connections(id, offer, service, key, hint, state, error) VALUES('c', '*', 'claude', 'x', 'xxxx', '{}', 'Your Claude account is out of credit.')");
  const t0 = Date.now(); await C.alerts(t0); assert.equal(posts.length, 1, 'not yet: it may be a busy moment');
  await C.alerts(t0 + 21 * 6e4); assert.equal(posts.length, 2); assert.match(posts[1], /\*\*Needs fixing\*\*/); assert.match(posts[1], /Investors Blueprint · GoHighLevel: GoHighLevel didn’t accept that key\./); assert.match(posts[1], /Every client · Claude: Your Claude account is out of credit\./);
  await C.alerts(t0 + 40 * 6e4); assert.equal(posts.length, 2, 'posted once');
  await db.run("UPDATE connections SET error='' WHERE id='g'"); await C.alerts(t0 + 50 * 6e4); assert.equal(posts.length, 3); assert.match(posts[2], /\*\*Working again\*\*\n• Investors Blueprint · GoHighLevel$/);
  await db.run("UPDATE connections SET error='' WHERE id='c'"); S.fail = true; await C.alerts(t0 + 60 * 6e4);
  assert.match((await db.one("SELECT error FROM connections WHERE service='discordalerts'")).error, /didn’t accept that webhook/);
  S.fail = false; await C.alerts(t0 + 70 * 6e4); assert.match(posts[3], /Working again[\s\S]*Every client · Claude/, 'sent once Discord answers again'); assert.equal((await db.one("SELECT error FROM connections WHERE service='discordalerts'")).error, '');
});
