import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applyFavoriteChanges,
  favoriteKey,
  followMovedFolder,
  maxFavorites,
  type Favorite,
  type FavoriteChange,
} from './model.ts';

const note = (fileId: string): Favorite => ({ kind: 'note', fileId });
const folder = (path: string): Favorite => ({ kind: 'folder', path });
const keys = (list: readonly Favorite[]): string =>
  list.map(favoriteKey).join(' ');
const list = [note('a'), folder('Work'), note('b')];

const after = (...changes: readonly FavoriteChange[]): string =>
  keys(applyFavoriteChanges(list, changes));

await test('a new favourite stands at the end, one time', () => {
  assert.equal(
    after({ type: 'add', item: note('c') }, { type: 'add', item: note('c') }),
    'note:a folder:Work note:b note:c',
  );
  assert.equal(after({ type: 'add', item: note('a') }), keys(list));
});

await test('a removed favourite leaves the others in their order', () => {
  assert.equal(
    after({ type: 'remove', item: folder('Work') }),
    'note:a note:b',
  );
  assert.equal(after({ type: 'remove', item: note('x') }), keys(list));
});

await test('a favourite moves in front of another one or to the end', () => {
  assert.equal(
    after({ type: 'move', item: note('b'), before: note('a') }),
    'note:b note:a folder:Work',
  );
  assert.equal(
    after({ type: 'move', item: note('a'), before: null }),
    'folder:Work note:b note:a',
  );
  assert.equal(
    after({ type: 'move', item: note('a'), before: note('b') }),
    'folder:Work note:a note:b',
  );
});

await test('a move that names an item that is gone changes nothing', () => {
  for (const change of [
    { type: 'move', item: note('x'), before: null },
    { type: 'move', item: note('a'), before: note('x') },
    { type: 'move', item: note('a'), before: note('a') },
  ] as const)
    assert.equal(after(change), keys(list));
});

await test('a search gets another name in its place, and its query names it', () => {
  const search = (name: string): Favorite => ({
    kind: 'search',
    query: 'tag:idea is:todo',
    name,
  });
  const held = applyFavoriteChanges(list, [
    { type: 'add', item: search('Ideas') },
    { type: 'add', item: search('Twice') },
    { type: 'move', item: search('Ideas'), before: note('b') },
  ]);
  assert.equal(keys(held), 'note:a folder:Work search:tag:idea is:todo note:b');
  assert.deepEqual(held[2], search('Ideas'));
  const renamed = applyFavoriteChanges(held, [
    { type: 'replace', item: search('Ideas'), with: search('Open ideas') },
  ]);
  assert.deepEqual(renamed, held.with(2, search('Open ideas')));
});

await test('changes that run twice give the same list', () => {
  const changes: readonly FavoriteChange[] = [
    { type: 'add', item: note('c') },
    { type: 'move', item: note('c'), before: folder('Work') },
    { type: 'replace', item: folder('Work'), with: folder('Job') },
    { type: 'remove', item: note('a') },
  ];
  const once = applyFavoriteChanges(list, changes);
  assert.equal(keys(once), 'note:c folder:Job note:b');
  assert.equal(keys(applyFavoriteChanges(once, changes)), keys(once));
});

await test('the list holds the largest number and no more', () => {
  const full = Array.from({ length: maxFavorites }, (_, index) =>
    note(String(index)),
  );
  assert.equal(
    applyFavoriteChanges(full, [{ type: 'add', item: note('x') }]),
    full,
  );
});

await test('a favourite folder follows its folder and the folder above it', () => {
  const folders = [folder('Work'), folder('Work/Plans'), folder('Workshop')];
  const moved = (from: string, to: string): string =>
    keys(applyFavoriteChanges(folders, followMovedFolder(folders, from, to)));
  assert.equal(
    moved('Work', 'Old/Work'),
    'folder:Old/Work folder:Old/Work/Plans folder:Workshop',
  );
  assert.equal(
    moved('Work/Plans', 'Plans'),
    'folder:Work folder:Plans folder:Workshop',
  );
  assert.equal(
    moved('Work', 'Workshop'),
    'folder:Workshop/Plans folder:Workshop',
  );
});
