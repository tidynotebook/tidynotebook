import assert from 'node:assert/strict';
import test from 'node:test';
import {
  firstScreenBudgetBytes,
  firstScreenCeilingBytes,
  withinFirstScreenBudget,
} from './performance/bundle-policy.ts';
await test('the budget keeps the owner-approved finite margin for reviewed UI fixes', () => {
  const taskSyncAllowance = 1_792;
  assert.equal(firstScreenBudgetBytes, 320_768);
  assert.ok(
    firstScreenBudgetBytes - 307_456 <= 11 * 1024 + 256 + taskSyncAllowance,
  );
  assert.equal(firstScreenBudgetBytes - 315_904, 3072 + taskSyncAllowance);
  assert.equal(firstScreenBudgetBytes - 318_976, taskSyncAllowance);
  assert.equal(firstScreenBudgetBytes - 320_711, 57);
  assert.equal(firstScreenCeilingBytes, Math.floor(0.62 * 1024 * 1024));
});
await test('the limit accepts its boundary and refuses larger or invalid samples', () => {
  assert.equal(withinFirstScreenBudget(firstScreenBudgetBytes), true);
  for (const sample of [firstScreenBudgetBytes + 1, NaN, Infinity, -1])
    assert.equal(withinFirstScreenBudget(sample), false);
});
