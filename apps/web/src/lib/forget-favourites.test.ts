import assert from 'node:assert/strict';
import test from 'node:test';
import { forgetFavourites, forgetIdleFavourites } from './forget-favourites.ts';

const idle = JSON.stringify({ items: [{ kind: 'folder', path: 'Work' }] });
const waits = JSON.stringify({
  items: [],
  pending: [{ type: 'add', item: { kind: 'folder', path: 'Work' } }],
});

function browser() {
  const kept = new Map([
    ['notesapp.favourites:a:one', idle],
    ['notesapp.favourites:a:two', waits],
    ['notesapp.favourites:b:one', idle],
    ['notesapp.empty-folders:one', '[]'],
  ]);
  return {
    kept,
    storage: {
      get length() {
        return kept.size;
      },
      key: (at: number) => [...kept.keys()][at] ?? null,
      getItem: (key: string) => kept.get(key) ?? null,
      removeItem: (key: string) => void kept.delete(key),
    },
  };
}

await test('a sign-out keeps only what the server does not have', () => {
  const { kept, storage } = browser();
  forgetIdleFavourites(null, storage);
  assert.deepEqual(
    [...kept.keys()],
    ['notesapp.favourites:a:two', 'notesapp.empty-folders:one'],
  );
});

await test('a sign-in keeps the favourites of its own account', () => {
  const { kept, storage } = browser();
  forgetIdleFavourites('b', storage);
  assert.ok(kept.has('notesapp.favourites:b:one'));
  assert.ok(!kept.has('notesapp.favourites:a:one'));
});

await test('an account that is removed leaves nothing', () => {
  const { kept, storage } = browser();
  forgetFavourites('a', storage);
  assert.deepEqual(
    [...kept.keys()],
    ['notesapp.favourites:b:one', 'notesapp.empty-folders:one'],
  );
});
