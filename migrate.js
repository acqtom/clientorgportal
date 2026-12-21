// Copies the portal's data from the old database (the Neon one, still connected as DATABASE_URL) into the one in use, once.
// What's already here wins for people and connections; the old database wins for calls, clients and settings, which is what was lost.
const { Stop, need } = require('./stop.js');
const db = require('./db.js');

const TABLES = { // table: [columns copied, how a clash is settled]
  users: [['id', 'email', 'name', 'role', 'offers', 'password'], 'ON CONFLICT DO NOTHING'],
  items: [['kind', 'id', 'offer', 'value'], 'ON CONFLICT(kind, id) DO UPDATE SET value=excluded.value, offer=excluded.offer'],
  connections: [['id', 'offer', 'service', 'key', 'hint', 'state', 'ready', 'error', 'synced', 'busy', 'extra'], 'ON CONFLICT DO NOTHING'],
  synced: [['offer', 'service', 'ref', 'value'], 'ON CONFLICT DO NOTHING'],
  hits: [['site', 'day', 'k', 'n'], 'ON CONFLICT DO NOTHING'],
  answers: [['offer', 'id', 'at', 'value'], 'ON CONFLICT DO NOTHING'],
};

// Reads every table the old database has. Items keep their order, so lists come back in the same order.
async function readOld(url) {
  const { Pool } = require('pg'), src = new Pool({ connectionString: db.address(url), max: 1, connectionTimeoutMillis: 10000 });
  try {
    const have = new Set((await src.query("SELECT table_name FROM information_schema.tables WHERE table_schema='public'")).rows.map((r) => r.table_name)), out = {};
    for (const t of Object.keys(TABLES)) out[t] = have.has(t) ? (await src.query(`SELECT * FROM ${t}${t === 'items' ? ' ORDER BY seq' : ''}`)).rows : [];
    return out;
  } catch (e) { throw new Stop(503, `The old database can’t be read yet: ${String(e.message || e).slice(0, 300)}`); } finally { await src.end().catch(() => {}); }
}

async function copyOld(read) { // read is only passed in by the tests
  if (!read) { need(db.oldUrl, 'There is no old database connected to copy from.', 404); read = () => readOld(db.oldUrl); }
  const done = await db.one('SELECT imported FROM meta'); need(!done?.imported, `The old data was already copied, on ${new Date(Number(done?.imported)).toDateString()}.`, 409);
  const old = await read(), counts = {};
  await db.transaction(async (q) => {
    const m = await q.one('SELECT imported FROM meta FOR UPDATE'); need(!m.imported, 'The old data was already copied.', 409);
    for (const [t, [cols, clash]] of Object.entries(TABLES)) {
      const rows = (old[t] || []).map((r) => Object.fromEntries(cols.map((c) => [c, c === 'busy' ? 0 : r[c] ?? null])));
      for (let i = 0; i < rows.length; i += 500) await q.run(`INSERT INTO ${t}(${cols.join(', ')}) SELECT ${cols.join(', ')} FROM json_populate_recordset(NULL::${t}, $1::json) ${clash}`, JSON.stringify(rows.slice(i, i + 500)));
      counts[t] = rows.length;
    }
    await q.run('UPDATE meta SET imported=$1, v=v+1', Date.now());
  });
  return { counts };
}
module.exports = { copyOld, readOld, TABLES };
