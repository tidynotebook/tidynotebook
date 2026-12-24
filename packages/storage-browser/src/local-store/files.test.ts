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

  for (const fileIds of [['kept'], ['moved', 'trashed'], ['unknown'], []]) {
    const some = await store.readWorkspaceFiles('me', 'area', fileIds);
    const isNamed = (entry: { readonly fileId: string }) =>
      fileIds.includes(entry.fileId);
    assert.deepEqual(some.files, read.files.filter(isNamed));
    assert.deepEqual(some.heldPaths, read.heldPaths.filter(isNamed));
  }

  assert.equal(read.synced, false);
  await store.applyRemoteChanges('me', 'area', [], '1', null);
  assert.equal((await store.readWorkspaceFiles('me', 'area')).synced, true);
  await store.applyRemoteChanges('me', 'old', [], '1', null, 1);
  assert.equal((await store.readWorkspaceFiles('me', 'old')).synced, false);
});

const answerOf = <T>(request: IDBRequest<T>): Promise<T> =>
  new Promise((resolve, reject) => {
    request.onsuccess = () => {
      resolve(request.result);
    };
    request.onerror = () => {
      reject(request.error ?? new Error('The request failed.'));
    };
  });

await test('a damaged row of the recovery area does not hide the notes', async (t) => {
  const indexedDB = new IDBFactory();
  const store = await openLocalStore('https://notes.example.test', {
    indexedDB,
    IDBKeyRange,
  });
  t.after(() => store.close());
  await store.cacheServerNote('me', 'area', {
    fileId: 'kept',
    path: 'kept.md',
    kind: 'note',
    revisionId: 'head',
    digest: await contentDigest('kept'),
    text: 'kept',
    document: startDocument('kept'),
    epoch: 1,
  });
  for (const fileId of ['damaged', 'whole'])
    await store.addRecovery('me', 'area', {
      fileId,
      path: `${fileId}.md`,
      text: 'words',
      reason: 'save_refused',
    });

  const [known] = await indexedDB.databases();
  const database = await answerOf(indexedDB.open(known?.name ?? ''));
  const recovery = database
    .transaction('recovery', 'readwrite')
    .objectStore('recovery');
  const rows = await answerOf<{ fileId: string }[]>(recovery.getAll());
  const damaged = rows.find((row) => row.fileId === 'damaged');
  await answerOf(recovery.put({ ...damaged, path: 7 }));
  database.close();

  const read = await store.readWorkspaceFiles('me', 'area');
  assert.deepEqual(
    read.files.map(({ path }) => path),
    ['kept.md'],
  );
  assert.deepEqual(
    read.heldPaths.map(({ path }) => path),
    ['kept.md', 'whole.md'],
  );
  await assert.rejects(store.listHeldPaths('me', 'area'));
});
