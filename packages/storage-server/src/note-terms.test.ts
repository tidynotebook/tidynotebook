import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mostVectorBytes, noteTerms } from './note-terms.ts';
import { searchableNote } from './search-text.ts';

const termsOf = (path: string, text: string) =>
  searchableNote(text, path).terms;

void test('a term says how often it is there and where it is', () => {
  const { terms, length } = termsOf(
    'Garden/Spring plan.md',
    `# Seeds\n\nseeds ${'soil '.repeat(7)}Plan\n`,
  );
  assert.equal(
    terms,
    "'spring':16383A 'plan':16383A,1 'garden':16382B 'seeds':1C,2C 'soil':1,2,3,4,7",
  );
  assert.equal(length, 10);
});

void test('a pair of letters is a term in a script with no spaces', () => {
  assert.equal(
    noteTerms('a.md', '会議室', [], []).terms,
    "'a':16383A '会議':1 '議室':1 '室':1",
  );
});

void test('a very long word keeps the start that a query can hold', () => {
  const { terms } = noteTerms(
    'a.md',
    `${'x'.repeat(255)}𐐷${'y'.repeat(9000)}`,
    [],
    [],
  );
  assert.equal(terms, `'a':16383A '${'x'.repeat(255)}':1`);
});

void test('a note with too many different words keeps the first ones', () => {
  const words = Array.from({ length: 120_000 }, (_, at) => `word${String(at)}`);
  const { terms, length } = noteTerms('Name.md', words.join(' '), [], []);
  assert.equal(length, 120_000);
  assert.ok(terms.startsWith("'name':16383A 'word0':1 "));
  assert.ok(!terms.includes('word119999'));
  assert.ok(Buffer.byteLength(terms) < 1.2 * mostVectorBytes);
});

void test('a note with no text has its name', () => {
  assert.deepEqual(termsOf("It's.md", ''), {
    length: 0,
    holds: [],
    terms: "'its':16383A 'it':16383A 's':16383A",
  });
});

void test('a note says what the filters of a query ask', () => {
  assert.deepEqual(
    termsOf('a.md', '- [ ] one #tag\n- [x] two [b](b.md)\n').holds,
    ['open-task', 'done-task', 'link', 'tag'],
  );
});
