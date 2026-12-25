import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  noNoteMoves,
  noteMoveNotices,
  noteMovesOf,
  withNoteMoves,
  withoutNotes,
  type NoteMoves,
} from './note-moves.ts';

const mark = (path: string, movedFrom: string | null = null) => ({
  path,
  movedFrom,
});

/** Moves notes in the form `from > to`, one after the other. */
function movesOf(paths: readonly string[], ...steps: string[]): NoteMoves {
  const notes = paths.map((path) => ({ fileId: path, path }));
  let kept = noNoteMoves;
  for (const step of steps) {
    const [from = '', to = ''] = step.split(' > ');
    const note = notes.find(({ path }) => path === from);
    assert.ok(note, from);
    const next = noteMovesOf(
      notes,
      notes.map(({ path }) => path),
      [{ fileId: note.fileId, toPath: to }],
    );
    kept = withNoteMoves(kept, next);
    note.path = to;
  }
  return kept;
}

const withFolder = (kept: NoteMoves, from: string, to: string): NoteMoves =>
  withNoteMoves(kept, { ...noNoteMoves, folders: [{ from, to }] });

/** The messages as `opened a.md, b.md` and `copied Folder`. */
const said = (marks: readonly ReturnType<typeof mark>[], moves: NoteMoves) =>
  noteMoveNotices(marks, moves).map((notice) =>
    notice.kind === 'copied'
      ? `copied ${notice.folder}`
      : `opened ${notice.notes.map(({ to }) => to).join(', ')}`,
  );

await test('only a note that leaves a folder can need a message', () => {
  const paths = ['Work/a.md', 'b.md'];
  assert.deepEqual(movesOf(paths, 'Work/a.md > Work/c.md'), noNoteMoves);
  assert.deepEqual(movesOf(paths, 'b.md > Work/b.md'), noNoteMoves);
  assert.deepEqual(movesOf(paths, 'Work/a.md > a.md').notes, [
    { fileId: 'Work/a.md', from: 'Work/a.md', to: 'a.md' },
  ]);
});

await test('a note that apps can change now needs a message', () => {
  const marks = [mark('Work')];
  const paths = ['Work/a.md', 'Work/deep/b.md', 'Old/c.md'];
  const moved = (...steps: string[]) => said(marks, movesOf(paths, ...steps));
  assert.deepEqual(moved('Work/a.md > Old/a.md'), ['opened Old/a.md']);
  assert.deepEqual(moved('Work/a.md > a.md'), ['opened a.md']);
  assert.deepEqual(moved('Work/deep/b.md > Old/x.md'), ['opened Old/x.md']);
  assert.deepEqual(moved('Work/a.md > Old/a.md', 'Work/deep/b.md > b.md'), [
    'opened Old/a.md, b.md',
  ]);
  assert.deepEqual(moved('Work/a.md > Work/deep/a.md'), []);
  assert.deepEqual(moved('Old/c.md > c.md'), []);
  assert.deepEqual(said([], movesOf(paths, 'Work/a.md > a.md')), []);
});

await test('a new folder that took the mark needs one message', () => {
  const paths = ['Work/a.md', 'Work/b.md', 'Old/c.md'];
  const moves = movesOf(
    paths,
    'Work/a.md > New/Job/a.md',
    'Work/b.md > New/Job/b.md',
  );
  assert.deepEqual(said([mark('Work'), mark('New/Job', 'Work')], moves), [
    'copied New/Job',
  ]);
  // The person removed the mark of the old folder.
  assert.deepEqual(said([mark('New/Job', 'Work')], moves), []);
  // A person marked the new folder before it held a note.
  assert.deepEqual(said([mark('Work'), mark('New/Job')], moves), []);
  assert.deepEqual(
    said([mark('Work'), mark('New', 'Work'), mark('New/Job', 'Work')], moves),
    ['copied New'],
  );
});

await test('moves that wait for a connection count from the first folder', () => {
  const paths = ['Work/a.md', 'Old/c.md'];
  const marks = [mark('Work'), mark('Job', 'Work')];
  const twice = movesOf(paths, 'Work/a.md > Job/a.md', 'Job/a.md > Old/a.md');
  assert.deepEqual(said(marks, twice), ['opened Old/a.md']);
  const back = movesOf(paths, 'Work/a.md > Job/a.md', 'Job/a.md > Work/a.md');
  assert.deepEqual(said([mark('Work')], back), []);
});

await test('a renamed read-only folder needs no message', () => {
  const renamed = withFolder(
    movesOf(['Work/a.md'], 'Work/a.md > Job/a.md'),
    'Work',
    'Job',
  );
  assert.deepEqual(said([mark('Work'), mark('Job', 'Work')], renamed), []);
  assert.deepEqual(said([mark('Job')], renamed), []);
  // The new name had a note of another device, and its mark is on its way.
  assert.deepEqual(said([mark('Work')], renamed), []);
});

await test('a note that leaves after the rename of its folder needs a message', () => {
  const renamed = withFolder(
    movesOf(['Work/a.md', 'Old/c.md'], 'Work/a.md > Job/a.md'),
    'Work',
    'Job',
  );
  const left = withNoteMoves(
    renamed,
    noteMovesOf(
      [{ fileId: 'Work/a.md', path: 'Job/a.md' }],
      ['Job/a.md', 'Old/c.md'],
      [{ fileId: 'Work/a.md', toPath: 'Old/a.md' }],
    ),
  );
  assert.deepEqual(said([mark('Job')], left), ['opened Old/a.md']);
});

await test('a sub-folder that leaves a read-only folder needs a message', () => {
  const out = withFolder(
    movesOf(['Work/deep/a.md'], 'Work/deep/a.md > deep/a.md'),
    'Work/deep',
    'deep',
  );
  assert.deepEqual(said([mark('Work'), mark('deep', 'Work')], out), [
    'copied deep',
  ]);
  assert.deepEqual(said([mark('Work')], out), ['opened deep/a.md']);
});

await test('the last note that got its message takes the rest along', () => {
  const moves = movesOf(
    ['Work/a.md', 'Work/b.md'],
    'Work/a.md > New/a.md',
    'Work/b.md > b.md',
  );
  const left = withoutNotes(moves, new Set(['Work/a.md']));
  assert.deepEqual(left.newFolders, ['New']);
  assert.deepEqual(withoutNotes(left, new Set(['Work/b.md'])), noNoteMoves);
});
