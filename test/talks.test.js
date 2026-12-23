const test = require('node:test'), assert = require('node:assert/strict');
const { talksFor, same } = require('../records.js');

const box = (talks) => ({ known: new Map(Object.entries(talks).map(([id, v]) => ['talk:' + id, v])) });

test('talks: a local number and the same number with its country code match', () => {
  assert.ok(same({ phone: '0410 111 222' }, { phone: '+61 410 111 222' }));
  assert.ok(!same({ phone: '0410 111 222' }, { phone: '+61 410 111 223' }));
});

test('talks: the newest setter call with that person comes first, even one after the booking', () => {
  const b = box({ old: { at: 1, by: 'Sam', name: 'Ana Test', phone: '+61410111222' }, triage: { at: 5, by: 'Sam', name: 'Ana Test', phone: '0410111222' }, other: { at: 9, by: 'Sam', name: 'Bo Test', phone: '+61410999888' } });
  assert.deepEqual(talksFor(b, { prospect: 'Ana', phone: '+61 410 111 222', email: '' }).map(([k]) => k), ['talk:triage', 'talk:old']);
});

test('talks: any one of email, phone or full name is enough', () => {
  const b = box({ a: { at: 2, by: 'Sam', name: 'Ana Maria Test', email: 'ana@x.co', phone: '+61410111222' }, c: { at: 3, by: 'Kim', name: 'Cy Lee', email: 'cy@x.co', phone: '' } });
  const hit = (call) => talksFor(b, { email: '', phone: '', prospect: '', ...call }).map(([k]) => k);
  assert.deepEqual(hit({ prospect: 'ana test', email: 'other@x.co', phone: '0499000000' }), ['talk:a'], 'name only');
  assert.deepEqual(hit({ prospect: 'Someone Else', email: 'ANA@x.co' }), ['talk:a'], 'email only');
  assert.deepEqual(hit({ prospect: 'A', phone: '0410 111 222' }), ['talk:a'], 'phone only');
  assert.deepEqual(hit({ prospect: 'Ana' }), [], 'a first name alone is not enough');
});
