import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  folderAppAccess,
  folderWithCopiedMark,
  movedEmptyFolders,
  movesAccepted,
  newFoldersOf,
} from './read-only-folders.ts';

const mark = (path: string, movedFrom: string | null = null) => ({
  path,
  movedFrom,
});

await test('a folder has its own mark, the mark of a folder above, or none', () => {
  const marks = [mark('Journal'), mark('Work/Contracts')];
  assert.deepEqual(folderAppAccess(marks, 'Journal'), { kind: 'marked' });
  assert.deepEqual(folderAppAccess(marks, 'Journal/2026/May'), {
    kind: 'marked-above',
    folder: 'Journal',
  });
  assert.deepEqual(folderAppAccess(marks, 'Journal 2'), { kind: 'write' });
  assert.deepEqual(folderAppAccess(marks, 'Work'), { kind: 'write' });
});

await test('a mark above comes before the mark of the folder', () => {
  // The switch cannot give apps access while the folder above has a mark.
  assert.deepEqual(folderAppAccess([mark('A/B'), mark('A')], 'A/B'), {
    kind: 'marked-above',
    folder: 'A',
  });
});

await test('a folder is new when no note was in it or below it', () => {
  const paths = ['Journal/One.md', 'Work/Plans/Two.md', 'Three.md'];
  const to = (toPath: string) => newFoldersOf(paths, [{ fileId: 'a', toPath }]);
  assert.deepEqual(to('Ideas/One.md'), ['Ideas']);
  assert.deepEqual(to('Ideas/Old/One.md'), ['Ideas', 'Ideas/Old']);
  assert.deepEqual(to('Work/Ideas/One.md'), ['Work/Ideas']);
  assert.deepEqual(to('Work/One.md'), []);
  assert.deepEqual(to('Journal/New name.md'), []);
  assert.deepEqual(to('One.md'), []);
});

await test('two notes in one new folder name it one time', () => {
  assert.deepEqual(
    newFoldersOf(
      [],
      [
        { fileId: 'a', toPath: 'Ideas/One.md' },
        { fileId: 'b', toPath: 'Ideas/Two.md' },
      ],
    ),
    ['Ideas'],
  );
});

await test('a move is accepted when the server has each note at its new path', () => {
  const moves = [
    { fileId: 'a', toPath: 'Ideas/One.md' },
    { fileId: 'b', toPath: 'Ideas/Two.md' },
  ];
  const one = { fileId: 'a', path: 'Ideas/One.md', unsent: false };
  const two = { fileId: 'b', path: 'Ideas/Two.md', unsent: false };
  assert.equal(movesAccepted([one, two], moves), true);
  assert.equal(movesAccepted([one, { ...two, unsent: true }], moves), false);
  assert.equal(movesAccepted([one, { ...two, path: 'Two.md' }], moves), false);
  assert.equal(movesAccepted([one], moves), false);
});

await test('only a copied mark of a folder that is still marked needs a message', () => {
  const copied = [mark('Ideas', 'Journal'), mark('Journal')];
  assert.equal(folderWithCopiedMark(copied, ['Ideas']), 'Ideas');
  assert.equal(folderWithCopiedMark(copied, ['Other']), null);
  // A renamed folder has the only mark.
  assert.equal(
    folderWithCopiedMark([mark('Ideas', 'Journal')], ['Ideas']),
    null,
  );
  // A person set this mark before the folder held a note.
  assert.equal(
    folderWithCopiedMark([mark('Ideas'), mark('Journal')], ['Ideas']),
    null,
  );
});

await test('only a folder without a note needs its mark moved by the app', () => {
  const moved = (emptyFolders: string[], paths: string[]) =>
    movedEmptyFolders(emptyFolders, paths, { from: 'P', to: 'Q' }).map(
      ({ from, to }) => `${from} > ${to}`,
    );
  assert.deepEqual(moved(['P'], []), ['P > Q']);
  assert.deepEqual(moved(['P/a/b', 'Pa', 'Other'], []), [
    'P > Q',
    'P/a > Q/a',
    'P/a/b > Q/a/b',
  ]);
  // The list can show the notes at the old or at the new place.
  assert.deepEqual(moved(['P/a'], ['P/One.md']), ['P/a > Q/a']);
  assert.deepEqual(moved(['P', 'P/a'], ['Q/One.md']), ['P/a > Q/a']);
});
