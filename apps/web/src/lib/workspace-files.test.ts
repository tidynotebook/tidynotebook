import assert from 'node:assert/strict';
import test from 'node:test';
import type { LocalWorkspaceFiles } from '@tidynotebook/sync';
import { withChange, withFile, type ChangedFiles } from './workspace-files.ts';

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

await test('a read of one file replaces, moves, adds or removes only that file', () => {
  const all = of(file('a', 'a.md'), file('b', 'b.md'), file('c', 'c.md'));

  const saved = withFile(all, 'b', of(file('b', 'b.md', 'after')));
  assert.deepEqual(pathsOf(saved), ['a.md', 'b.md', 'c.md']);
  assert.equal(saved.files[1]?.updatedAt, 'after');
  assert.equal(saved.files[0], all.files[0]);

  const moved = withFile(all, 'a', of(file('a', 'z.md')));
  assert.deepEqual(pathsOf(moved), ['b.md', 'c.md', 'z.md']);
  assert.deepEqual(moved.heldPaths.map(({ path }) => path).toSorted(), [
    'b.md',
    'c.md',
    'z.md',
  ]);

  const added = withFile(all, 'n', of(file('n', 'b2.md')));
  assert.deepEqual(pathsOf(added), ['a.md', 'b.md', 'b2.md', 'c.md']);

  const purged = withFile(all, 'c', of());
  assert.deepEqual(pathsOf(purged), ['a.md', 'b.md']);
  assert.equal(purged.heldPaths.length, 2);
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
