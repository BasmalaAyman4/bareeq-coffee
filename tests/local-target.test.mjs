import test from 'node:test';
import assert from 'node:assert/strict';
import { localTestTarget } from './helpers/local-target.mjs';
test('HTTP test harness can never default to or target hosted production', () => {
  for (const url of [
    undefined,
    'https://vdoxjbftaegdjvjpspql.supabase.co',
    'https://localhost.evil.test',
    'http://localhost@evil.test',
    'http://localhost/?target=production',
    'file:///localhost/',
  ]) {
    assert.throws(() => localTestTarget(url));
  }
  assert.equal(
    localTestTarget('http://127.0.0.1:54321'),
    'http://127.0.0.1:54321',
  );
  assert.equal(
    localTestTarget('http://localhost:54321/'),
    'http://localhost:54321',
  );
});
