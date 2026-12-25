import assert from 'node:assert/strict';
import { test } from 'node:test';
import { filledFolders } from './filled-folders.ts';

const listed = (paths: Readonly<Record<string, string>>) =>
  Object.entries(paths).map(([fileId, path]) => ({ fileId, path }));

await test('a folder is filled when each of its notes is new there', () => {
  const before = new Map([
    ['a', 'Trip/a.md'],
    ['b', 'Work/Day/b.md'],
  ]);
  const filled = (paths: Readonly<Record<string, string>>) =>
    filledFolders(before, listed(paths));
  assert.deepEqual(filled({ a: 'Trip/a.md', b: 'Work/Day/b.md' }), []);
  assert.deepEqual(filled({ b: 'Work/Day/b.md' }), []);
  assert.deepEqual(filled({ a: 'Trip/new name.md', c: 'Trip/c.md' }), []);
  assert.deepEqual(filled({ b: 'Work/Day/b.md', c: 'Work/c.md' }), []);
  assert.deepEqual(filled({ c: 'Trip/c.md' }), ['Trip']);
  assert.deepEqual(filled({ a: 'All/a.md', b: 'Trip/b.md' }), ['All', 'Trip']);
  assert.deepEqual(filled({ b: 'Work/Day/b.md', c: 'Work/New/c.md' }), [
    'Work/New',
  ]);
  assert.deepEqual(filled({ a: 'a.md' }), []);
});
