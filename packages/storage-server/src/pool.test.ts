import assert from 'node:assert/strict';
import test from 'node:test';
import { poolSizes } from './pool.ts';

await test('all serving pools fit the documented 42-connection budget', () => {
  const total = Object.values(poolSizes).reduce((sum, size) => sum + size, 0);
  assert.equal(total, 42);
});
