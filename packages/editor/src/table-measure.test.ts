import assert from 'node:assert/strict';
import test from 'node:test';
import { leastWidth, wholeWords } from './table-measure.ts';

const parts = (text: string): readonly string[] =>
  wholeWords(text).map(({ from, to }) => text.slice(from, to));

await test('a column has room for a word with the signs beside it', () => {
  assert.deepEqual(parts('Deadline:'), ['Deadline:']);
  assert.deepEqual(parts('(Due date)  "x"'), ['(Due', 'date)', '"x"']);
  assert.deepEqual(parts(''), []);
});

await test('a word ends where the browser can end a line', () => {
  assert.deepEqual(parts('garden/tools well-known'), [
    'garden/tools',
    'well-',
    'known',
  ]);
  assert.deepEqual(parts('2027-01-02 08:00'), ['2027-01-02', '08:00']);
  assert.deepEqual(parts('東京 天気'), ['東京', '天気']);
  assert.ok(parts('東京の天気').length > 1);
});

await test('a part ends beside a sign that stands alone in a line', () => {
  assert.deepEqual(parts('東京、大阪、「名古屋」。'), [
    '東京、',
    '大阪、',
    '「名古屋」。',
  ]);
  assert.deepEqual(parts('🍎🍏👩‍🌾 ❤️❤️!'), ['🍎', '🍏', '👩‍🌾', '❤️', '❤️!']);
  assert.deepEqual(parts('first—second–third'), ['first—', 'second–', 'third']);
  assert.deepEqual(parts('one\u200btwo'), ['one', 'two']);
  assert.deepEqual(parts('Foo™ "x"'), ['Foo™', '"x"']);
});

await test('a part that is too wide for a phone keeps only its words whole', () => {
  const least = (text: string): number =>
    leastWidth(text, 18, (from, to) => to - from);
  assert.equal(least('Deadline of it'), 8);
  assert.equal(least('See garden/tools now'), 12);
  assert.equal(least('alpha,beta,gamma,delta'), 5);
  assert.equal(least('first.last.name@garden.example'), 15);
  assert.equal(least('https://garden.example/one'), 14);
  assert.equal(least('Incomprehensibilities'), 21);
  assert.equal(least(''), 0);
});
