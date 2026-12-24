import assert from 'node:assert/strict';
import test from 'node:test';
import {
  closestLines,
  linesWith,
  maxComparedParts,
  maxComparedUnits,
} from './note-hints.ts';

await test('the closest lines come first, also from a last line without a break', () => {
  assert.deepEqual(
    closestLines(
      'Buy the red paint\r\nCall Anna\nBuy the green paint now\nBuy red paint',
      'buy  red paint\nsecond line',
    ),
    ['Buy red paint', 'Buy the red paint'],
  );
  assert.deepEqual(closestLines('One\nTwo', '- [ ]'), []);
});

await test('the comparison work does not grow with the note or the missing text', () => {
  const missing = Array.from({ length: 10_000 }, (_, at) => `w${String(at)}`);
  for (const line of ['w1 w2\n', 'a\n', '\n', 'w1 ', 'a']) {
    const source = line.repeat(Math.ceil((1024 * 1024) / line.length));
    for (const wanted of ['w1', missing.join(' '), missing.join('\n')]) {
      const work = { parts: 0, units: 0 };
      closestLines(source, wanted, work);
      assert.ok(work.parts <= maxComparedParts, line);
      assert.ok(work.units <= maxComparedUnits, line);
    }
  }
});

await test('a repeated text gives its first complete lines', () => {
  assert.deepEqual(linesWith('a b\r\na a\nc\ra d\na', 'a', 3), [
    'a b',
    'a a',
    'a d',
  ]);
  assert.deepEqual(linesWith('a\nb\na\nb', 'a\nb', 3), []);
});
