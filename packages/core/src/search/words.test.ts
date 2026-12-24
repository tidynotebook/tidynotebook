import assert from 'node:assert/strict';
import test from 'node:test';
import {
  foldText,
  indexTerms,
  maxQueryLength,
  nameScore,
  nameWords,
  queryParts,
  wordsOf,
} from './words.ts';

await test('a fold removes case and accents and keeps the letters of other scripts', () => {
  assert.equal(foldText('Café CRÈME'), 'cafe creme');
  assert.equal(foldText('Straße Łódź'), 'strasse lodz');
  assert.equal(foldText('ガイド'), 'ガイド');
  assert.equal(foldText('한국어'), '한국어');
  assert.equal(foldText('हिन्दी'), 'हिन्दी');
  assert.equal(foldText('ＡＢＣ'), 'abc');
});

await test('a text without spaces gives a term for each pair of neighbours', () => {
  const [word] = wordsOf('京都旅行');
  assert.deepEqual(word === undefined ? [] : indexTerms(word), [
    '京都',
    '都旅',
    '旅行',
    '行',
  ]);
  assert.deepEqual(
    wordsOf('iphone用ケース 15').map((found) => found.text),
    ['iphone', '用ケース', '15'],
  );
});

await test('quotes make one exact part and an open quote reads to the end', () => {
  assert.deepEqual(queryParts('plan "Slow  is smooth'), [
    { text: 'plan', terms: ['plan'], exact: false },
    { text: 'slow is smooth', terms: ['slow', 'is', 'smooth'], exact: true },
  ]);
  assert.deepEqual(queryParts('“big plan”'), queryParts('"big plan"'));
  assert.deepEqual(queryParts(' "" '), []);
});

await test('a word with a symbol also asks for the text as typed', () => {
  assert.deepEqual(queryParts('C++ memory'), [
    { text: 'c', terms: ['c'], exact: false },
    { text: 'c++', terms: [], exact: false },
    { text: 'memory', terms: ['memory'], exact: false },
  ]);
  for (const typed of [
    'c#',
    '#project',
    'foo_bar',
    'bob@',
    '€45',
    '50%',
    '.net',
  ])
    assert.equal(queryParts(typed).at(-1)?.text, typed);
  assert.deepEqual(queryParts('Really, yes?'), queryParts('really yes'));
});

await test('a symbol alone must be in the note and lone punctuation beside words must not', () => {
  assert.deepEqual(queryParts('→'), [{ text: '→', terms: [], exact: true }]);
  assert.deepEqual(queryParts('✔\ufe0f'), queryParts('✔'));
  assert.deepEqual(queryParts('salt & pepper'), queryParts('salt pepper'));
  assert.deepEqual(queryParts('?'), [{ text: '?', terms: [], exact: true }]);
});

await test('a pasted text of any length is a short query', () => {
  const huge = queryParts('word '.repeat(200_000));
  assert.deepEqual(huge, queryParts('word '.repeat(maxQueryLength)));
});

await test('an apostrophe hides no word', () => {
  const [word] = wordsOf(foldText('Don’t'));
  assert.deepEqual(word === undefined ? [] : indexTerms(word), [
    'dont',
    'don',
    't',
  ]);
  assert.equal(queryParts("don't")[0]?.text, 'dont');
});

await test('a name that holds little more than the query scores higher', () => {
  const parts = queryParts('budget');
  const score = (name: string) => nameScore(parts, nameWords(name)) ?? -1;
  assert.ok(score('Budget') > score('Budget 2026'));
  assert.ok(score('Budget 2026') > score('Budgeting apps compared'));
  assert.equal(score('The rebudget'), -1);
  const typed = queryParts('c++');
  assert.equal(nameScore(typed, nameWords('Cooking')), null);
  assert.notEqual(nameScore(typed, nameWords('Notes on C++')), null);
});
