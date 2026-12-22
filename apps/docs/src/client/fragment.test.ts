import assert from 'node:assert/strict';
import test from 'node:test';
import { plainFragment } from './fragment.ts';

await test('a fragment names its heading with or without the namespace', () => {
  assert.equal(plainFragment('#not_found'), 'not_found');
  assert.equal(plainFragment('#a%20b'), 'a b');
  assert.equal(plainFragment('#user-content-not_found'), 'not_found');
});

await test('an empty or malformed fragment names no heading', () => {
  assert.equal(plainFragment(''), null);
  assert.equal(plainFragment('#'), null);
  assert.equal(plainFragment('#%E0%A4%A'), null);
});
