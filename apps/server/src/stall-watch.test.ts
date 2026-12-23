import assert from 'node:assert/strict';
import test from 'node:test';
import { createStallJudge, stackText } from './stall-watch.ts';

/** The steps of a judge that reports after 3 ticks. */
function stepsOf(beats: readonly number[], stopTicks: number | null) {
  const judge = createStallJudge(3, stopTicks);
  return beats.map((beat) => judge(beat).step);
}

await test('a main thread that answers gives no step', () => {
  assert.deepEqual(
    new Set(stepsOf([0, 1, 1, 1, 2, 5, 5, 6], 6)),
    new Set(['none']),
  );
});

await test('a stall gives one report and one stop', () => {
  assert.deepEqual(stepsOf([4, 4, 4, 4, 4, 4, 4], 6), [
    'none',
    'none',
    'none',
    'report',
    'none',
    'none',
    'stop',
  ]);
});

await test('a stall that ends before the limit gives its length', () => {
  const judge = createStallJudge(3, 6);
  for (const beat of [4, 4, 4, 4, 4]) judge(beat);
  assert.deepEqual(judge(5), { step: 'recover', ticks: 4 });
  assert.deepEqual(judge(5), { step: 'none', ticks: 1 });
});

await test('a limit that is off never gives a stop', () => {
  const beats = Array.from({ length: 100 }, () => 1);
  assert.ok(!stepsOf(beats, null).includes('stop'));
});

await test('the stack names functions and places and no more than 20', () => {
  const frame = {
    functionName: 'compare',
    location: { scriptId: '7', lineNumber: 41 },
  };
  const scripts = new Map([['7', 'file:///app/server/dist/mcp/edit.js']]);
  assert.equal(
    stackText(
      [frame, { functionName: '', location: { scriptId: '8', lineNumber: 0 } }],
      scripts,
    ),
    'compare (dist/mcp/edit.js:42) < anonymous (:1)',
  );
  const deep = Array.from({ length: 30 }, () => frame);
  assert.equal(stackText(deep, scripts).split(' < ').length, 20);
});
