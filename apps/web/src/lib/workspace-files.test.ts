import assert from 'node:assert/strict';
import test from 'node:test';
import type { LocalWorkspaceFiles } from '@tidynotebook/sync';
import { withChange, withFiles, type ChangedFiles } from './workspace-files.ts';

const file = (fileId: string, path: string, updatedAt = 'before') => ({
  fileId,
  path,
  kind: 'note' as const,
  deleted: false,
  updatedAt,
  acceptedHeadRevisionId: null,
  localHeadRevisionId: null,
  localOnly: true,
});
const of = (
  ...files: readonly ReturnType<typeof file>[]
): LocalWorkspaceFiles => ({
  files,
  heldPaths: files.map(({ fileId, path }) => ({ fileId, path })),
  synced: true,
});
const pathsOf = (all: LocalWorkspaceFiles) => all.files.map(({ path }) => path);

await test('a read of some files replaces, moves, adds or removes only these files', () => {
  const all = of(file('a', 'a.md'), file('b', 'b.md'), file('c', 'c.md'));

  const saved = withFiles(all, new Set(['b']), of(file('b', 'b.md', 'after')));
  assert.deepEqual(pathsOf(saved), ['a.md', 'b.md', 'c.md']);
  assert.equal(saved.files[1]?.updatedAt, 'after');
  assert.equal(saved.files[0], all.files[0]);

  const moved = withFiles(all, new Set(['a']), of(file('a', 'z.md')));
  assert.deepEqual(pathsOf(moved), ['b.md', 'c.md', 'z.md']);
  assert.deepEqual(moved.heldPaths.map(({ path }) => path).toSorted(), [
    'b.md',
    'c.md',
    'z.md',
  ]);

  const added = withFiles(all, new Set(['n']), of(file('n', 'b2.md')));
  assert.deepEqual(pathsOf(added), ['a.md', 'b.md', 'b2.md', 'c.md']);

  const purged = withFiles(all, new Set(['c']), of());
  assert.deepEqual(pathsOf(purged), ['a.md', 'b.md']);
  assert.equal(purged.heldPaths.length, 2);

  const several = withFiles(
    all,
    new Set(['a', 'b', 'c']),
    of(file('a', 'd.md'), file('b', 'b.md', 'after')),
  );
  assert.deepEqual(pathsOf(several), ['b.md', 'd.md']);
  assert.equal(several.files[0]?.updatedAt, 'after');
});

await test('a change with no file, or many files, reads the whole workspace', () => {
  const none: ChangedFiles = new Set();
  const one = withChange(none, { fileId: 'a' });
  assert.deepEqual(one, new Set(['a']));
  assert.equal(withChange(one, { fileId: 'a' }), one);
  assert.equal(withChange(one, { fileId: null }), 'all');
  assert.equal(withChange('all', { fileId: 'a' }), 'all');
  let many: ChangedFiles = none;
  for (let index = 0; index < 9; index += 1)
    many = withChange(many, { fileId: `f${String(index)}` });
  assert.equal(many, 'all');
});
