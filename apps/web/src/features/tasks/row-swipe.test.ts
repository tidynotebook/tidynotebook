import assert from 'node:assert/strict';
import test from 'node:test';
import {
  swipeDistance,
  swipeOffset,
  swipeOpens,
  swipeStarts,
} from './row-swipe.ts';

await test('only a move that goes more to the left than up or down is a swipe', () => {
  assert.equal(swipeStarts(-5, 3), null);
  assert.equal(swipeStarts(-12, 3), true);
  assert.equal(swipeStarts(-12, 14), false);
  assert.equal(swipeStarts(12, 3), false);
});

await test('a short swipe opens nothing, and the row resists a long one', () => {
  assert.equal(swipeOpens(swipeOffset(-40)), false);
  assert.equal(swipeOpens(swipeOffset(-72)), true);
  assert.equal(swipeOffset(-172), 97);
  assert.equal(swipeOffset(30), 0);
});

await test('a new swipe finds the way that brought the row to its place', () => {
  for (const way of [40, 72, 172])
    assert.equal(swipeDistance(swipeOffset(-way)), way);
});
