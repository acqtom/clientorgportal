// Shared by every service the portal reads from: web requests with plain-English errors, and dates in the reporting timezone.
const { Stop } = require('./stop.js');
const ZONE = 'America/New_York'; // pages count days in this timezone (reportingTimezone in web/config.js)

async function get(s, url, headers = {}, body) {
  let r; try { r = await fetch(url, { method: body ? 'POST' : 'GET', headers: { Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}), ...headers }, body: body && JSON.stringify(body), redirect: 'error', signal: AbortSignal.timeout(20000) }); } catch { throw new Stop(502, `${s.name} couldn’t be reached. Try again in a minute.`); }
  const stop = (status, text) => Object.assign(new Stop(status, text), { code: r.status });
  const out = await r.json().catch(() => null), why = r.ok ? null : s.fail?.(r.status, out);
  if (why) throw stop(400, why);
  if (r.status === 401) throw stop(400, `${s.name} didn’t accept that key. Copy it again and check it hasn’t been deleted.`);
  if (r.status === 403) throw stop(400, `That ${s.name} key isn’t allowed to read everything it needs. ${s.access}`);
  if (r.status === 429) throw stop(502, `${s.name} asked us to slow down. It will try again in a few minutes.`);
  if (!r.ok || !out) { if (r.status !== 404) console.error(`${s.name} answered ${r.status}`); throw stop(502, `${s.name} had a problem (${r.status}). It will try again in a few minutes.`); }
  return out;
}
const list = (s, v) => { if (!Array.isArray(v)) throw new Stop(502, `${s.name} sent something unexpected. It will try again in a few minutes.`); return v; };
// Runs fn over a list a few at a time, so a service isn't hit with everything at once.
async function pool(items, fn, n = 5) {
  const out = []; let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (i < items.length) { const k = i++; out[k] = await fn(items[k]); } }));
  return out;
}

const dayOf = (ms) => new Intl.DateTimeFormat('en-CA', { timeZone: ZONE, year: 'numeric', month: '2-digit', day: '2-digit' }).format(ms);
const clockOf = (ms) => new Intl.DateTimeFormat('en-GB', { timeZone: ZONE, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(ms);
// The moment a clock on the wall in that timezone shows "2026-12-20T09:00:00".
function wall(text, zone = ZONE) {
  const want = Date.parse(text + 'Z'), shown = (ms) => Date.parse(new Intl.DateTimeFormat('sv-SE', { timeZone: zone, dateStyle: 'short', timeStyle: 'medium' }).format(ms).replace(' ', 'T') + 'Z');
  const near = want + (want - shown(want)); return near + (want - shown(near));
}
const dayStart = (day) => wall(day + 'T00:00:00');
const cents = (n) => Math.round(n * 100) / 100;
const str = (v) => String(v ?? '').trim().slice(0, 200);
const low = (v) => str(v).toLowerCase();
const tel = (v) => { const d = String(v ?? '').replace(/\D/g, ''); return d.length >= 7 ? d.slice(-10) : ''; };
module.exports = { ZONE, get, list, pool, dayOf, clockOf, wall, dayStart, cents, str, low, tel };
