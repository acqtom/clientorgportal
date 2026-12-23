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

test('talks: with no email or phone match, a full name finds them, but only when one person has it', () => {
  const b = box({ a: { at: 2, by: 'Sam', name: 'Ana  Test', email: 'ana@x.co', phone: '' }, c: { at: 3, by: 'Kim', name: 'Cy Lee', email: 'cy@x.co', phone: '' } });
  assert.deepEqual(talksFor(b, { prospect: 'ana test', email: 'other@x.co', phone: '' }).map(([k]) => k), ['talk:a']);
  assert.deepEqual(talksFor(b, { prospect: 'Ana', email: '', phone: '' }), [], 'a first name alone is not enough');
  b.known.set('talk:d', { at: 4, by: 'Kim', name: 'Ana Test', email: 'ana2@x.co', phone: '' });
  assert.deepEqual(talksFor(b, { prospect: 'Ana Test', email: '', phone: '' }), [], 'two different people with that name');
});
