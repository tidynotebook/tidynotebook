import assert from 'node:assert/strict';
import test from 'node:test';
import type { LocalSearchFile } from '@notesapp/sync';
import { searchFileChanges } from './device-search-protocol.ts';

const file = (
  fileId: string,
  text = 'text',
  revisionId = 'one',
): LocalSearchFile => ({ fileId, path: `${fileId}.md`, revisionId, text });

const byId = (files: readonly LocalSearchFile[]) =>
  new Map(files.map((entry) => [entry.fileId, entry]));

await test('an unchanged device posts no note to the worker', () => {
  const files = [file('a'), file('b')];
  assert.deepEqual(
    searchFileChanges(byId(files), byId(files.map((f) => ({ ...f })))),
    {
      upserts: [],
      removes: [],
    },
  );
});

await test('only new, changed and removed notes cross to the worker', () => {
  const before = byId([file('a'), file('b'), file('c')]);
  const after = byId([
    file('a'),
    file('b', 'draft text'),
    file('d'),
    { ...file('c'), revisionId: 'two' },
  ]);
  const changes = searchFileChanges(before, after);
  assert.deepEqual(
    changes.upserts.map((entry) => entry.fileId),
    ['b', 'd', 'c'],
  );
  assert.deepEqual(searchFileChanges(before, byId([file('a')])).removes, [
    'b',
    'c',
  ]);
});
