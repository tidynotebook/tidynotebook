import assert from 'node:assert/strict';
import test from 'node:test';
import { createNoteIndex, type NoteIndex } from './note-index.ts';

const others = Object.fromEntries(
  Array.from({ length: 40 }, (_, at) => [
    `Log/Day ${at}.md`,
    `Meeting number${at} about plans and people.`,
  ]),
);

function indexOf(notes: Readonly<Record<string, string>>): NoteIndex {
  const index = createNoteIndex();
  for (const [path, text] of Object.entries({ ...others, ...notes }))
    index.put({ fileId: path, path, revisionId: 'r1', text });
  while (index.readNext());
  return index;
}

const paths = (index: NoteIndex, fileId: string): readonly string[] =>
  index.related(fileId, 6).map((note) => note.path);

await test('notes that share rare words are related, the closest first', () => {
  const index = indexOf({
    'Garden.md': 'Tomatoes need compost and a sunny balcony. A meeting.',
    'Balcony.md': 'Compost and tomatoes on the balcony.',
    'Soup.md': 'Cook tomatoes with compost jokes.',
    'Bread.md': 'Flour and water.',
  });
  const found = index.related('Garden.md', 6);
  assert.deepEqual(
    found.map((note) => note.path),
    ['Balcony.md', 'Soup.md'],
  );
  assert.deepEqual([...(found[0]?.words ?? [])].sort(), [
    'Tomatoes',
    'balcony',
    'compost',
  ]);
});

await test('one shared word or a common word relates no notes', () => {
  const index = indexOf({
    'a.md': 'Tomatoes. A meeting about plans and people.',
    'b.md': 'Tomatoes and a sofa.',
  });
  assert.deepEqual(paths(index, 'a.md'), []);
});

await test('words that only join others relate no notes', () => {
  const index = indexOf({
    'a.md': 'With tomatoes from there.',
    'b.md': 'With flour from there.',
  });
  assert.deepEqual(paths(index, 'a.md'), []);
});

await test('a shared tag or a link to the same note relates two notes', () => {
  const index = indexOf({
    'a.md': 'One. #garden',
    'b.md': 'Two. #garden',
    'c.md': 'Three. [Plan](Plan.md)',
    'Home/d.md': 'Four. [Plan](../Plan.md)',
    'Plan.md': 'Five.',
  });
  assert.deepEqual(index.related('a.md', 6), [
    { fileId: 'b.md', path: 'b.md', words: [], tags: ['garden'], links: [] },
  ]);
  assert.deepEqual(index.related('c.md', 6), [
    {
      fileId: 'Home/d.md',
      path: 'Home/d.md',
      words: [],
      tags: [],
      links: ['Plan.md'],
    },
  ]);
});

await test('a note that is linked already is not in the list', () => {
  const index = indexOf({
    'a.md': 'Compost for tomatoes. [b](b.md) #garden',
    'b.md': 'Compost for tomatoes. #garden',
    'c.md': 'Compost for tomatoes. [a](a.md) #garden',
    'd.md': 'Compost for tomatoes. #garden',
  });
  assert.deepEqual(paths(index, 'a.md'), ['d.md']);
});

await test('a note that moves to another folder keeps its links right', () => {
  const index = indexOf({
    'Home/a.md': 'One. [Plan](Plan.md)',
    'Home/b.md': 'Two. [Plan](Plan.md)',
    'Home/Plan.md': 'Three.',
  });
  assert.deepEqual(paths(index, 'Home/a.md'), ['Home/b.md']);
  index.put({
    fileId: 'Home/b.md',
    path: 'Work/b.md',
    revisionId: 'r1',
    text: 'Two. [Plan](Plan.md)',
  });
  while (index.readNext());
  assert.deepEqual(paths(index, 'Home/a.md'), []);
});

await test('a note that the device lacks has no related notes', () => {
  assert.deepEqual(paths(indexOf({}), 'x.md'), []);
});
