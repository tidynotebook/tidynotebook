import assert from 'node:assert/strict';
import test from 'node:test';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { contentDigest } from '@tidynotebook/core';
import { startDocument } from '@tidynotebook/note-document';
import { openLocalStore } from '../index.ts';

await test('one read gives the files, the held paths and the state of the sync', async (t) => {
  const store = await openLocalStore('https://notes.example.test', {
    indexedDB: new IDBFactory(),
    IDBKeyRange,
  });
  t.after(() => store.close());
  for (const fileId of ['kept', 'moved', 'trashed'])
    await store.cacheServerNote('me', 'area', {
      fileId,
      path: `${fileId}.md`,
      kind: 'note',
      revisionId: `head-${fileId}`,
      digest: await contentDigest(fileId),
      text: fileId,
      document: startDocument(fileId),
      epoch: 1,
    });
  await store.moveFiles('me', 'area', [
    { fileId: 'moved', toPath: 'Work/moved.md' },
  ]);
  await store.trashFiles('me', 'area', ['trashed']);

  const read = await store.readWorkspaceFiles('me', 'area');
  assert.deepEqual(read.files, await store.listLocalFiles('me', 'area'));
  assert.deepEqual(read.heldPaths, await store.listHeldPaths('me', 'area'));
  assert.deepEqual(read.heldPaths.map(({ path }) => path).toSorted(), [
    'Work/moved.md',
    'kept.md',
    'moved.md',
    'trashed.md',
  ]);

  for (const fileId of ['kept', 'moved', 'trashed', 'unknown']) {
    const one = await store.readWorkspaceFiles('me', 'area', fileId);
    const isOwn = (entry: { readonly fileId: string }) =>
      entry.fileId === fileId;
    assert.deepEqual(one.files, read.files.filter(isOwn));
    assert.deepEqual(one.heldPaths, read.heldPaths.filter(isOwn));
  }

  assert.equal(read.synced, false);
  await store.applyRemoteChanges('me', 'area', [], '1', null);
  assert.equal((await store.readWorkspaceFiles('me', 'area')).synced, true);
  await store.applyRemoteChanges('me', 'old', [], '1', null, 1);
  assert.equal((await store.readWorkspaceFiles('me', 'old')).synced, false);
});
