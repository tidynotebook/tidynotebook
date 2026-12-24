import assert from 'node:assert/strict';
import test from 'node:test';
import { findPlace, placeOfExcerpt, placeOfState } from './place-in-note.ts';

/** The place of an excerpt that has its mark in square brackets. */
function placeOf(text: string) {
  const [before = '', rest = ''] = text.split('[');
  const [marked = '', after = ''] = rest.split(']');
  return { before, marked, after };
}

function found(source: string, excerpt: string): string | null {
  const range = findPlace(source, placeOf(excerpt));
  return range === null
    ? null
    : `${source.slice(0, range.from)}[${source.slice(range.from, range.to)}]${source.slice(range.to)}`;
}

await test('the words around a match decide between two places', () => {
  assert.equal(
    found(
      'The budget of May.\n\nThe budget of June.',
      'The budget of May. The [budget] of June.',
    ),
    'The budget of May.\n\nThe [budget] of June.',
  );
});

await test('marks and addresses in the source do not hide a place', () => {
  assert.equal(
    found(
      'A budget.\n\nSee **[the plan](https://a.example/long/way/to/plan)** and the _budget_ of `May`.',
      'A budget. See the plan and the [budget] of May.',
    ),
    'A budget.\n\nSee **[the plan](https://a.example/long/way/to/plan)** and the _[budget]_ of `May`.',
  );
});

await test('a match at the start of a word marks only what matched', () => {
  assert.equal(found('Two budgets.', 'Two [budget]s.'), 'Two [budget]s.');
});

await test('a match of some words marks all of them', () => {
  assert.equal(
    found('We go slow and steady.', 'We go [slow and] steady.'),
    'We go [slow and] steady.',
  );
});

await test('accents and case do not hide a place', () => {
  assert.equal(
    found('Meet at the Café today.', 'Meet at the [Cafe\u0301] today.'),
    'Meet at the [Café] today.',
  );
});

await test('a symbol is found by its text', () => {
  assert.equal(found('From a → b.', 'From a [→] b.'), 'From a [→] b.');
});

await test('a place that left the note is not found', () => {
  assert.equal(found('Nothing here.', 'The [budget].'), null);
  assert.equal(found('Nothing here.', 'a [→] b'), null);
});

await test('an excerpt gives its first mark', () => {
  assert.deepEqual(
    placeOfExcerpt([
      { text: 'A ', marked: false },
      { text: 'budget', marked: true },
      { text: ' and a ', marked: false },
      { text: 'budget', marked: true },
    ]),
    { before: 'A ', marked: 'budget', after: ' and a budget' },
  );
  assert.equal(placeOfExcerpt([{ text: 'A', marked: false }]), null);
});

await test('the state of a history entry gives a place only when it holds one', () => {
  const place = placeOf('a [b] c');
  assert.deepEqual(placeOfState({ searchPlace: place }), place);
  for (const state of [
    null,
    'x',
    {},
    { searchPlace: null },
    { searchPlace: { ...place, after: 1 } },
  ])
    assert.equal(placeOfState(state), null);
});
