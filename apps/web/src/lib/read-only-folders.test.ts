import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  folderAppAccess,
  folderWithCopiedMark,
  markMoves,
  movesAccepted,
  newNamesToMark,
  newFoldersOf,
  notesUploaded,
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
  // The person removed the mark of the old folder.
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

await test('the moves of folders wait for each note in their old and new names', () => {
  const moves = [{ from: 'P', to: 'Q' }];
  const note = (path: string, unsent = false) => ({ path, unsent });
  assert.equal(notesUploaded([], moves), true);
  assert.equal(
    notesUploaded([note('Q/a.md'), note('b.md', true)], moves),
    true,
  );
  assert.equal(notesUploaded([note('Q/x/a.md', true)], moves), false);
  assert.equal(notesUploaded([note('P/a.md', true)], moves), false);
});

/** Moves in the form `A > B`, one after the other. */
const movesOf = (...moves: string[]) =>
  moves.map((move) => {
    const [from = '', to = ''] = move.split(' > ');
    return { from, to };
  });
const moved = (marks: ReturnType<typeof mark>[], ...moves: string[]) =>
  markMoves(marks, movesOf(...moves)).map(({ from, to }) => `${from} > ${to}`);

await test('the marks of a moved folder go to its new name', () => {
  assert.deepEqual(moved([mark('P'), mark('P/a'), mark('Pa')], 'P > Q'), [
    'P > Q',
    'P/a > Q/a',
  ]);
  // The server copied the mark with a note, and the old mark goes too.
  assert.deepEqual(moved([mark('P'), mark('Q', 'P')], 'P > Q'), ['P > Q']);
  // The old name keeps a copied mark for a note in Trash.
  assert.deepEqual(
    moved([mark('A'), mark('P', 'A'), mark('Q', 'A')], 'P > Q'),
    [],
  );
  // A folder can go into a folder of the same name.
  assert.deepEqual(moved([mark('P/a')], 'P > P/P'), ['P/a > P/P/a']);
});

await test('a mark follows all the moves of its folder', () => {
  assert.deepEqual(moved([mark('A')], 'A > B', 'B > C'), ['A > C']);
  assert.deepEqual(moved([mark('A')], 'A > B', 'B > A'), []);
  assert.deepEqual(moved([mark('A/e')], 'A > B', 'B > A', 'A > C'), [
    'A/e > C/e',
  ]);
  assert.deepEqual(moved([mark('A/e')], 'A/e > A/f', 'A > B'), [
    'A/e > B/f',
    'B/e > B/e',
  ]);
});

await test('a second folder that had a marked name and left it gets a mark', () => {
  assert.deepEqual(moved([mark('A')], 'A > B', 'A > C'), ['A > B', 'C > C']);
  assert.deepEqual(moved([mark('A')], 'A > B', 'A > C', 'B > A'), ['C > C']);
  assert.deepEqual(moved([mark('A')], 'A > B', 'B > A', 'A > C'), ['A > C']);
});

await test('a name with a folder that must leave first gets no early mark', () => {
  const early = (marks: ReturnType<typeof mark>[], ...moves: string[]) =>
    newNamesToMark(marks, movesOf(...moves));
  assert.deepEqual(early([mark('A')], 'A > B'), ['B']);
  assert.deepEqual(early([mark('A'), mark('B')], 'A > B', 'B > C'), ['C']);
  assert.deepEqual(early([mark('A')], 'B > C', 'A > B'), []);
});

await test('a name is free before the next mark takes it', () => {
  const marks = [mark('A'), mark('B')];
  assert.deepEqual(moved(marks, 'B > C', 'A > B'), ['B > C', 'A > B']);
  // Two read-only folders that exchange their names stay read-only.
  assert.deepEqual(moved(marks, 'A > T', 'B > A', 'T > B'), []);
});
