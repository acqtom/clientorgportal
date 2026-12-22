const test = require('node:test'), assert = require('node:assert/strict');
const { callers } = require('../records.js');

test('callers: today’s calls by who made them, flagging anyone not on the team', () => {
  const b = { team: [{ name: 'Sam', role: 'setter' }, { name: 'Ben Cole', role: 'closer' }] };
  const d = (id, user, out = true, lead = 'l1') => ({ id, out, user, lead, at: 1, secs: 0 });
  const r = callers(b, { day: '2026-12-23', leads: [{ ref: 'l1' }, { ref: 'l2' }], dials: [d(1, { name: 'Sam Smith' }), d(2, { name: 'Sam Smith' }), d(3, { name: 'Pat Lee' }), d(4, {}), d(5, { name: 'Ben Cole' }), d(6, { name: 'Sam Smith' }, false)] });
  assert.deepEqual(r, { day: '2026-12-23', out: 5, in: 1, people: [['Sam Smith', 2, 'Sam', 'setter'], ['Pat Lee', 1, '', ''], ['', 1, '', ''], ['Ben Cole', 1, 'Ben Cole', 'closer']], leads: 2, rung: 1 });
});
