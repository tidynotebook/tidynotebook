import assert from 'node:assert/strict';
import test from 'node:test';
import { createNoteIndex, mostExcerpts, type NoteIndex } from './note-index.ts';

function indexOf(notes: Readonly<Record<string, string>>): NoteIndex {
  const index = createNoteIndex(() => Date.UTC(2026, 11, 25));
  for (const [path, text] of Object.entries(notes))
    index.put({ fileId: path, path, revisionId: 'r1', text });
  while (index.readNext());
  return index;
}

const paths = (list: ReturnType<NoteIndex['list']>): readonly string[] =>
  list.notes.map((note) => note.path);

const filler = 'word '.repeat(80);

await test('a list counts every note and gives the first ones', () => {
  const index = indexOf(
    Object.fromEntries(
      Array.from({ length: 120 }, (_, at) => [`n${at}.md`, 'The budget.']),
    ),
  );
  const list = index.list('budget', 'match', 50);
  assert.equal(list.total, 120);
  assert.equal(list.notes.length, 50);
});

await test('a list gives each place of a note once, in the order of the note', () => {
  const index = indexOf({
    'a.md': `One budget here. ${filler}A second budget and a third budget. ${filler}The last budget.`,
  });
  const [note] = index.list('budget', 'match', 50).notes;
  assert.ok(note);
  assert.equal(note.more, false);
  assert.deepEqual(
    note.excerpts.map(
      (excerpt) => excerpt.filter((part) => part.marked).length,
    ),
    [1, 2, 1],
  );
});

await test('a list says when a note has more places than it gives', () => {
  const index = indexOf({
    'a.md': `budget ${filler}`.repeat(mostExcerpts + 1),
    'b.md': `budget ${filler}`.repeat(mostExcerpts),
  });
  const { notes } = index.list('budget', 'name', 50);
  assert.deepEqual(
    notes.map(({ excerpts, more }) => [excerpts.length, more]),
    [
      [mostExcerpts, true],
      [mostExcerpts, false],
    ],
  );
});

await test('a match in the name alone has no excerpt', () => {
  const [note] = indexOf({ 'Budget.md': 'Nothing.' }).list(
    'budget',
    'match',
    50,
  ).notes;
  assert.deepEqual(note?.excerpts, []);
});

await test('a list sorts by the name or by the last change', () => {
  const index = indexOf({
    'b/Plan 10.md': 'budget',
    'a/Plan 9.md': 'budget',
    'Budget.md': 'budget',
  });
  index.use(
    new Map(
      ['b/Plan 10.md', 'Budget.md', 'a/Plan 9.md'].map((path, at) => [
        path,
        { changedAt: 100 - at, openedAt: null, opens: 0 },
      ]),
    ),
  );
  assert.deepEqual(paths(index.list('budget', 'name', 50)), [
    'Budget.md',
    'a/Plan 9.md',
    'b/Plan 10.md',
  ]);
  assert.deepEqual(paths(index.list('budget', 'changed', 50)), [
    'b/Plan 10.md',
    'Budget.md',
    'a/Plan 9.md',
  ]);
});

await test('a filter alone lists its notes with no excerpt', () => {
  const index = indexOf({ 'Work/a.md': 'One.', 'Home/b.md': 'Two.' });
  const list = index.list('in:Work', 'match', 50);
  assert.deepEqual(paths(list), ['Work/a.md']);
  assert.deepEqual(list.notes[0]?.excerpts, []);
});

await test('a note that a person opened keeps its place in a list', () => {
  const index = indexOf({ 'a.md': 'The budget.', 'b.md': 'The budget.' });
  const before = paths(index.list('budget', 'match', 50));
  const last = before.at(-1) ?? '';
  index.use(
    new Map([
      [last, { changedAt: null, openedAt: Date.UTC(2026, 11, 25), opens: 9 }],
    ]),
  );
  assert.equal(index.search('budget')[0]?.path, last);
  assert.deepEqual(paths(index.list('budget', 'match', 50)), before);
});
