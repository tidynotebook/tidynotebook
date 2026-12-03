import assert from 'node:assert/strict';
import test from 'node:test';
import { horizontalScrollEdges, scrollEdgesFrom } from './scroll-edges.ts';

await test('horizontal cues mark only edges with hidden content', () => {
  assert.deepEqual(horizontalScrollEdges(0, 0), { start: false, end: false });
  assert.deepEqual(horizontalScrollEdges(0, 190), { start: false, end: true });
  assert.deepEqual(horizontalScrollEdges(60, 190), { start: true, end: true });
  assert.deepEqual(horizontalScrollEdges(189.5, 190), {
    start: true,
    end: false,
  });
});

await test('scroll edges follow the top, middle and end sentinels', () => {
  const start = {},
    end = {};
  const entry = (target: unknown, intersectionRatio: number) => ({
    target,
    intersectionRatio,
    isIntersecting: intersectionRatio > 0,
  });
  const top = scrollEdgesFrom(
    { start: false, end: false },
    [entry(start, 1), entry(end, 0)],
    start,
    end,
  );
  assert.deepEqual(top, { start: false, end: true });
  const middle = scrollEdgesFrom(top, [entry(start, 0)], start, end);
  assert.deepEqual(middle, { start: true, end: true });
  assert.deepEqual(scrollEdgesFrom(middle, [entry(end, 1)], start, end), {
    start: true,
    end: false,
  });
  assert.deepEqual(
    scrollEdgesFrom(top, [entry(start, 0.5), entry({}, 1)], start, end),
    { start: true, end: true },
  );
});
