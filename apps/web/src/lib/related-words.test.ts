import assert from 'node:assert/strict';
import test from 'node:test';
import { relatedReason, relatedView } from './related-words.ts';

const note = { fileId: 'a', path: 'a.md', tags: [], words: [], links: [] };

await test('a related note says what it shares', () => {
  assert.equal(
    relatedReason({
      ...note,
      tags: ['garden'],
      words: ['tomatoes', 'river', 'market', 'seeds'],
    }),
    'Shares #garden, tomatoes, river, market',
  );
  assert.equal(
    relatedReason({ ...note, links: ['Home/Plan.md'], words: ['seeds'] }),
    'Also links to Plan. Shares seeds',
  );
});

const notes = [
  { fileId: 'a', path: 'Home/Plan.md' },
  { fileId: 'b', path: 'Work/Plan.md' },
  { fileId: 'c', path: 'c.md' },
];
const related = (...ids: string[]) =>
  ids.map((fileId) => ({ ...note, fileId, path: `${fileId} before.md` }));
const answer = {
  notes: related('a', 'b', 'c'),
  complete: true,
  holds: new Set(['a', 'b', 'c']),
};

await test('a list that is not complete says so and waits', () => {
  for (const found of [related(), related('a')]) {
    const view = relatedView(
      { ...answer, notes: found, complete: false },
      notes,
    );
    assert.equal(view.text, 'Reading your notes…');
    assert.equal(view.rows.length, found.length);
    assert.equal(view.waits, true);
  }
});

await test('a complete list says how many notes it has', () => {
  const textOf = (...ids: string[]) =>
    relatedView({ ...answer, notes: related(...ids) }, notes).text;
  assert.equal(textOf('a', 'b', 'c'), '3 related notes');
  assert.equal(textOf('a'), '1 related note');
  assert.equal(textOf(), 'No related notes');
  assert.equal(relatedView(answer, notes).waits, false);
});

await test('a list waits for a note that the device does not hold', () => {
  const more = [...notes, { fileId: 'd', path: 'd.md' }];
  const view = relatedView(answer, more);
  assert.equal(view.waits, true);
  assert.equal(
    view.text,
    '3 related notes on this device. Some notes are not on it yet.',
  );
  const holds = new Set([...answer.holds, 'd']);
  assert.equal(relatedView({ ...answer, holds }, more).waits, false);
});

await test('a row follows a rename and goes with its note', () => {
  const { rows, text } = relatedView(answer, notes.slice(1));
  assert.deepEqual(
    rows.map(({ path }) => path),
    ['Work/Plan.md', 'c.md'],
  );
  assert.equal(text, '2 related notes');
});

await test('two rows with one name are twins', () => {
  assert.deepEqual(
    relatedView(answer, notes).rows.map(({ twin }) => twin),
    [true, true, false],
  );
});
