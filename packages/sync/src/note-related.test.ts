import assert from 'node:assert/strict';
import test from 'node:test';
import { nameWords } from '@tidynotebook/core';
import { createNoteIndex, type NoteIndex } from './note-index.ts';
import { relatedNotes, type ComparedNote } from './note-related.ts';
import { createTermLists } from './term-lists.ts';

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

await test('a reason shows whole words when a fold moves them', () => {
  const index = indexOf({
    'a.md': '⚠️ Zebra quokka walrus Straße',
    'b.md': 'zebra quokka walrus',
  });
  assert.deepEqual([...(index.related('a.md', 6)[0]?.words ?? [])].sort(), [
    'quokka',
    'walrus',
    'zebra',
  ]);
});

await test('one word that gives many terms is one shared word', () => {
  for (const [left, right] of [
    ["The tap doesn't close.", "My bank doesn't answer."],
    ['自転車 is new.', 'Old 自転車.'],
    ['图书馆 is new.', 'Old 图书馆.'],
  ] as const)
    assert.deepEqual(
      paths(indexOf({ 'a.md': left, 'b.md': right }), 'a.md'),
      [],
      left,
    );
  const two = indexOf({
    'a.md': "The faucet doesn't close.",
    'b.md': "This faucet doesn't drip.",
    'c.md': '自転車 と 图书馆',
    'd.md': '图书馆 と 自転車',
  });
  assert.deepEqual([...(two.related('a.md', 6)[0]?.words ?? [])].sort(), [
    "doesn't",
    'faucet',
  ]);
  assert.equal(two.related('c.md', 6)[0]?.words.length, 2);
});

await test('grammar, addresses and very long words relate no notes', () => {
  const long = 'x'.repeat(50);
  for (const text of [
    'Because it goes through.',
    'https and http',
    'まし と した と です',
    'é ü',
    `${long} ${long}y`,
  ])
    assert.deepEqual(
      paths(indexOf({ 'a.md': text, 'b.md': text }), 'a.md'),
      [],
      text,
    );
});

await test('many links and tags read each note a fixed number of times', () => {
  let reads = 0;
  const some = (count: number, name: string) =>
    Array.from({ length: count }, (_, at) => `${name}${at}`);
  const entries = some(300, 'n').map((fileId, at): ComparedNote => {
    const body = {
      text: '',
      folded: '',
      length: 0,
      tags: some(at === 0 ? 100 : 1, 't').map((key) => ({ key, name: key })),
      links: new Set(some(at === 0 ? 200 : 1, 'n').map((id) => `${id}9`)),
    };
    return {
      fileId,
      path: `${fileId}.md`,
      foldedPath: `${fileId}.md`,
      name: nameWords(''),
      get body() {
        reads += 1;
        return body;
      },
    };
  });
  const found = relatedNotes(
    0,
    {
      lists: createTermLists(),
      entries,
      size: () => ({ notes: entries.length, averageLength: 1 }),
    },
    6,
  );
  assert.equal(found.length, 6);
  assert.ok(reads < 10 * entries.length, `${reads} reads`);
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
