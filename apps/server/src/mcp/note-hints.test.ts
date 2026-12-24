import assert from 'node:assert/strict';
import test from 'node:test';
import { closestLines, linesWith } from './note-hints.ts';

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

await test('the closest line can be the last line of a long note', () => {
  const other = '- Pay the rent of November to Anna\n';
  const wanted = '- Pay the rent of December to Anna';
  const source = `${other.repeat(Math.ceil((1024 * 1024) / other.length))}${wanted}`;
  assert.equal(closestLines(source, `${wanted}.`)[0], wanted);
});

await test('the comparison reads the note one time, also for a long missing text', () => {
  const missing = Array.from({ length: 10_000 }, (_, at) => `w${String(at)}`);
  for (const [line, partsOfLine] of [
    ['w1 w2\n', 3],
    ['a\n', 2],
    ['\n', 1],
    ['w1 ', 1],
  ] as const) {
    const lines = Math.ceil((1024 * 1024) / line.length);
    for (const wanted of ['w1', missing.join(' '), missing.join('\n')]) {
      const work = { parts: 0 };
      closestLines(line.repeat(lines), wanted, work);
      assert.equal(work.parts, lines * partsOfLine, line);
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
