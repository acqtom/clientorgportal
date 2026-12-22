const test = require('node:test'), assert = require('node:assert/strict');
const { cloudtalk } = require('../sources.js'), { dialerDay, crmDay } = require('../records.js'), { dayStart } = require('../common.js');

const DAY = '2026-12-23', at = (h) => dayStart(DAY) + h * 36e5;
const iso = (t) => new Date(t).toISOString().slice(0, 19).replace('T', ' '); // CloudTalk's plain UTC form

test('cloudtalk: reads the day’s calls, page by page, with who made them', async () => {
  const asked = [], real = global.fetch;
  global.fetch = async (url, o) => {
    const u = new URL(url); asked.push([u.pathname, Object.fromEntries(u.searchParams), o.headers.Authorization, o.headers['User-Agent']]);
    const body = u.pathname.endsWith('/agents/index.json') ? { responseData: { pageCount: 1, data: [{ Agent: { id: 7, firstname: 'Sam', lastname: 'Reed', email: 'Sam@x.co' } }] } }
      : u.searchParams.get('page') === '1' ? { responseData: { pageCount: 2, data: [{ Cdr: { id: 1, type: 'outgoing', started_at: iso(at(10)), answered_at: iso(at(10)), talking_time: 200, user_id: 7, public_external: '+1 (305) 555-0101' } }, { Cdr: { id: 2, type: 'internal', started_at: iso(at(11)), user_id: 7 } }] } }
        : { responseData: { pageCount: 2, data: [{ Cdr: { id: 3, type: 'outgoing', started_at: new Date(at(12)).toISOString(), talking_time: 0, user_id: 9, public_external: '+13055550102' }, Agent: { id: 9, fullname: 'Pat Lee' } }, { Cdr: { id: 4, type: 'incoming', started_at: iso(at(-2)), user_id: 7 } }] } };
    return { ok: true, status: 200, json: async () => body };
  };
  try {
    await assert.rejects(cloudtalk.check('onlyonehalf'), /Access Key Secret/);
    assert.deepEqual(await cloudtalk.check('KEYID123:secret456'), { label: '1 agent' });
    const r = await cloudtalk.page({ key: 'KEYID123:secret456', memo: {} }, { step: 'day', day: DAY }, { today: DAY });
    assert.equal(r.next, null);
    assert.deepEqual(r.dialer.dials.map((d) => [d.id, d.out, d.answered, d.secs, d.user.name, d.phone]), [['1', true, true, 200, 'Sam Reed', '+1 (305) 555-0101'], ['3', true, false, 0, 'Pat Lee', '+13055550102']], 'internal calls and calls from the day before are left out');
    const calls = asked.filter((x) => x[0].endsWith('/calls/index.json'));
    assert.deepEqual(calls.map((x) => x[1].page), ['1', '2']); assert.equal(calls[0][1].date_from, iso(dayStart(DAY)));
    assert.equal(calls[0][2], 'Basic ' + Buffer.from('KEYID123:secret456').toString('base64')); assert.ok(calls[0][3]);
  } finally { global.fetch = real; }
});

test('dialler day: dials and connections per setter, leads ticked off by phone, and the CRM stops counting dials', () => {
  const lead = { id: 'L1', phone: '305-555-0101', when: at(9), called: false }, touched = [];
  const b = { offer: 'o', team: [{ name: 'Sam', role: 'setter', email: 'sam@x.co' }, { name: 'Ben', role: 'closer' }], leads: new Map([['L1', lead]]), calls: new Map(), known: new Map(), touch: (k, id) => touched.push(id) };
  const d = (id, user, o) => ({ id, at: at(10), out: true, secs: 0, answered: false, user, phone: '', ...o });
  const rows = dialerDay(b, { day: DAY, dials: [d('1', { name: 'Sam Reed', email: 'sam@x.co' }, { phone: '+1 305 555 0101', answered: true, secs: 200 }), d('2', { email: 'sam@x.co' }, { phone: '+1 305 555 0101', answered: true, secs: 40 }), d('3', { email: 'sam@x.co' }, { phone: '+44 7700 900123' }), d('4', { name: 'Pat Lee' }), d('5', { email: 'sam@x.co' }, { out: false })] });
  assert.deepEqual(rows, [['entries', `o|Sam|${DAY}|newDials`, 2], ['entries', `o|Sam|${DAY}|outDials`, 1], ['entries', `o|Sam|${DAY}|answered`, 1], ['entries', `o|Sam|${DAY}|conversations`, 1]]);
  assert.equal(lead.called, true); assert.deepEqual(touched, ['L1']);
  const crm = crmDay({ ...b, leads: new Map(), touch() {} }, { day: DAY, leads: [], dials: [] }, () => '', true).map((x) => x[1].split('|')[3]);
  assert.deepEqual(crm, ['bookings', 'leads', 'fast']);
});
