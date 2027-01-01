import assert from 'node:assert/strict';
import test from 'node:test';
import { rangesAreSeparate, rangesCovered } from './deleted-ranges.ts';

const ranges = (...pairs: readonly (readonly [number, number])[]) =>
  pairs.map(([clock, len]) => ({ clock, len }));

await test('ranges in any order cover a range that they hold together', () => {
  const held = ranges([10, 5], [0, 4], [4, 2], [12, 8]);
  assert.ok(rangesCovered(ranges([11, 9], [0, 6], [2, 1]), held));
  assert.ok(rangesCovered([], []));
  for (const range of [
    [5, 2],
    [6, 1],
    [9, 2],
    [19, 2],
    [30, 1],
  ] as const)
    assert.equal(rangesCovered(ranges([0, 1], range), held), false);
  assert.equal(rangesCovered(ranges([0, 1]), []), false);
});

await test('ranges are separate when no two of them meet in a clock', () => {
  assert.ok(rangesAreSeparate(ranges([4, 2], [0, 4], [9, 1])));
  assert.equal(rangesAreSeparate(ranges([0, 4], [3, 1])), false);
  assert.equal(rangesAreSeparate(ranges([0, 0])), false);
});
