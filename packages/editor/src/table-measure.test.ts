import assert from 'node:assert/strict';
import test from 'node:test';
import { pathParts, wholeWords } from './table-measure.ts';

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

await test('a long address divides after its slashes', () => {
  const text = 'See https://a.example/b now';
  const [, address] = wholeWords(text);
  assert.ok(address !== undefined);
  assert.deepEqual(
    pathParts(text, address).map(({ from, to }) => text.slice(from, to)),
    ['https://', 'a.example/', 'b'],
  );
});
