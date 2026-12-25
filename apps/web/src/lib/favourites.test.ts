import assert from 'node:assert/strict';
import test from 'node:test';
import type { Favorite } from '@tidynotebook/core';
import {
  favouriteRows,
  moveToPlace,
  noFavourites,
  parseFavourites,
} from './favourites.ts';
import type { NoteSummary } from './note-list.ts';

const note = (fileId: string): Favorite => ({ kind: 'note', fileId });
const folder = (path: string): Favorite => ({ kind: 'folder', path });
const search: Favorite = {
  kind: 'search',
  query: 'tag:idea',
  name: 'Ideas',
};
const summary = (fileId: string, path: string): NoteSummary => ({
  fileId,
  path,
  createdAt: '2026-12-24T10:00:00.000Z',
  updatedAt: '2026-12-24T10:00:00.000Z',
  localOnly: false,
  unsent: false,
});

await test('a kept copy reads back as it was written', () => {
  const held = {
    items: [note('a'), folder('Work/Plans'), search],
    pending: [
      { type: 'add', item: note('b') },
      { type: 'move', item: note('b'), before: note('a') },
      { type: 'move', item: note('a'), before: null },
      { type: 'replace', item: folder('Work'), with: folder('Job') },
      { type: 'remove', item: note('a') },
      { type: 'add', item: search },
    ],
    batch: { id: 'one', count: 2 },
    round: 3,
  };
  assert.deepEqual(parseFavourites(JSON.stringify(held)), held);
});

await test('a kept copy keeps what this version can read', () => {
  assert.equal(parseFavourites(null), null);
  assert.equal(parseFavourites('{'), null);
  assert.deepEqual(parseFavourites('{}'), noFavourites);
  assert.deepEqual(
    parseFavourites(
      JSON.stringify({
        items: [{ kind: 'search', query: 'x' }, note('a'), { kind: 'note' }],
        pending: [
          { type: 'move', item: note('a'), before: { kind: 'search' } },
          { type: 'color', item: note('a') },
          { type: 'add', item: note('b') },
        ],
        batch: { id: 'one', count: 3 },
      }),
    ),
    {
      ...noFavourites,
      items: [note('a')],
      pending: [{ type: 'add', item: note('b') }],
    },
  );
});

const list = [
  note('a'),
  folder('Work'),
  search,
  note('gone'),
  note('b'),
  folder('Old'),
];
const rows = favouriteRows(
  list,
  [summary('b', 'Work/Plan.md'), summary('a', 'Ideas.md')],
  ['Work'],
);

await test('a favourite that is not in the workspace now has no row, and a search has one', () => {
  assert.deepEqual(rows, [
    { item: note('a'), name: 'Ideas', path: 'Ideas' },
    { item: folder('Work'), name: 'Work', path: 'Work' },
    { item: search, name: 'Ideas', path: 'tag:idea' },
    { item: note('b'), name: 'Plan', path: 'Work/Plan' },
  ]);
});

await test('a move names the row that follows the new place', () => {
  assert.deepEqual(moveToPlace(rows, 3, 0), {
    type: 'move',
    item: note('b'),
    before: note('a'),
  });
  assert.deepEqual(moveToPlace(rows, 0, 1), {
    type: 'move',
    item: note('a'),
    before: search,
  });
  assert.deepEqual(moveToPlace(rows, 0, 3), {
    type: 'move',
    item: note('a'),
    before: null,
  });
  assert.equal(moveToPlace(rows, 0, 0), null);
  assert.equal(moveToPlace(rows, 0, -1), null);
  assert.equal(moveToPlace(rows, 3, 4), null);
});
