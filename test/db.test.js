const test = require('node:test'), assert = require('node:assert/strict');
const { address } = require('../db.js'), { parse } = require('pg-connection-string');
test('Supabase connects encrypted, other databases also check the certificate', () => {
  assert.equal(parse(address('postgres://u:p%40@aws-0-us-east-1.pooler.supabase.com:6543/postgres?sslmode=require&supa=base-pooler.x')).ssl.rejectUnauthorized, false);
  assert.equal(parse(address('postgres://u:p%40@aws-0-us-east-1.pooler.supabase.com:6543/postgres')).password, 'p@');
  assert.notEqual(parse(address('postgres://u:p@ep-x.us-east-1.aws.neon.tech/db?sslmode=require')).ssl.rejectUnauthorized, false);
  assert.equal(address(undefined), '');
});
