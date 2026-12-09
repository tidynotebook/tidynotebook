import assert from 'node:assert/strict';
import test from 'node:test';
import {
  firstScreenBudgetBytes,
  firstScreenCeilingBytes,
  withinFirstScreenBudget,
} from './performance/bundle-policy.ts';
await test('the budget keeps a margin of about 1 KiB over the start-file build', () => {
  // The budget went down after the start files measured 307268 bytes.
  assert.equal(firstScreenBudgetBytes, 308_224);
  assert.equal(firstScreenBudgetBytes - 307_268, 956);
  assert.ok(firstScreenBudgetBytes < 321_024);
  assert.equal(firstScreenCeilingBytes, Math.floor(0.62 * 1024 * 1024));
});
await test('the limit accepts its boundary and refuses larger or invalid samples', () => {
  assert.equal(withinFirstScreenBudget(firstScreenBudgetBytes), true);
  for (const sample of [firstScreenBudgetBytes + 1, NaN, Infinity, -1])
    assert.equal(withinFirstScreenBudget(sample), false);
});
