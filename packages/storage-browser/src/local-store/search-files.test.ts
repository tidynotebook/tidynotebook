import assert from 'node:assert/strict';
import test from 'node:test';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { contentDigest } from '@tidynotebook/core';
import { startDocument } from '@tidynotebook/note-document';
import { openLocalStore } from '../index.ts';

const ids = Array.from(
  { length: 230 },
  (_, index) => `note-${String(index).padStart(3, '0')}`,
);
// The files of a part end at each hundredth accepted file, so these drafts
// stand at both sides of an end, and before and after every accepted file.
const draftIds = ['a-first', 'note-099', 'note-099-new', 'note-100', 'z-last'];

async function storeOfManyNotes() {
  const store = await openLocalStore('https://notes.example.test', {
    indexedDB: new IDBFactory(),
    IDBKeyRange,
  });
  const keep = async (workspaceId: string, fileId: string) =>
    store.cacheServerNote('me', workspaceId, {
      fileId,
      path: `${fileId}.md`,
      kind: 'note',
      revisionId: `head-${fileId}`,
      digest: await contentDigest(fileId),
      text: fileId,
      document: startDocument(fileId),
      epoch: 1,
    });
  for (const fileId of ids) await keep('area', fileId);
  await keep('other', 'note-elsewhere');
  const write = (fileId: string, sequence: number) =>
    store.saveDraft({
      accountId: 'me',
      workspaceId: 'area',
      workingCopyId: `copy-${fileId}`,
      fileId,
      baseRevisionId: ids.includes(fileId) ? `head-${fileId}` : null,
      text: `typed ${String(sequence)}`,
      path: `${fileId}.md`,
      deleted: false,
      sequence,
    });
  for (const fileId of draftIds) {
    await write(fileId, 1);
    await write(fileId, 2);
  }
  await store.trashFiles('me', 'area', ['note-150']);
  return store;
}

await test('a read of every note gives each note one time with its last draft', async (t) => {
  const store = await storeOfManyNotes();
  t.after(() => store.close());
  const files = await store.listSearchFiles('me', 'area');
  const expected = [...new Set([...ids, ...draftIds])]
    .filter((fileId) => fileId !== 'note-150')
    .map((fileId) => ({
      path: `${fileId}.md`,
      text: draftIds.includes(fileId) ? 'typed 2' : fileId,
    }))
    .sort((left, right) => (left.path < right.path ? -1 : 1));
  assert.deepEqual(
    files.map(({ path, text }) => ({ path, text })),
    expected,
  );
  assert.deepEqual(
    files,
    await store.listSearchFiles('me', 'area', false, [...ids, ...draftIds]),
  );
});

await test('a stopped read of every note gives no part of them', async (t) => {
  const store = await storeOfManyNotes();
  t.after(() => store.close());
  const stop = new AbortController();
  const read = store.listSearchFiles(
    'me',
    'area',
    false,
    undefined,
    stop.signal,
  );
  stop.abort();
  await assert.rejects(read);
});
