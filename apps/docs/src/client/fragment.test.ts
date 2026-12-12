import assert from 'node:assert/strict';
import test from 'node:test';
import { namespacedHeading } from './fragment.ts';

await test('a bare fragment names the namespaced heading', () => {
  assert.equal(namespacedHeading('#not_found'), 'user-content-not_found');
  assert.equal(namespacedHeading('#a%20b'), 'user-content-a b');
});

await test('an empty, namespaced or malformed fragment names no heading', () => {
  assert.equal(namespacedHeading(''), null);
  assert.equal(namespacedHeading('#'), null);
  assert.equal(namespacedHeading('#user-content-not_found'), null);
  assert.equal(namespacedHeading('#%E0%A4%A'), null);
});
