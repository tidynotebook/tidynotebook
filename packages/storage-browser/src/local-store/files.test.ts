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

/** Changes the one stored row of a file as damage does. */
async function damageRow(
  indexedDB: IDBFactory,
  table: 'queue' | 'recovery',
  isDamaged: (row: object) => boolean,
  damage: object,
): Promise<void> {
  const [known] = await indexedDB.databases();
  const database = await answerOf(indexedDB.open(known?.name ?? ''));
  const rows = database.transaction(table, 'readwrite').objectStore(table);
  const found = (await answerOf<object[]>(rows.getAll())).filter(isDamaged);
  assert.equal(found.length, 1);
  await answerOf(rows.put({ ...found[0], ...damage }));
  database.close();
}

for (const table of ['recovery', 'queue'] as const)
  await test(`a damaged row of the ${table} does not hide the notes`, async (t) => {
    const indexedDB = new IDBFactory();
    const store = await openLocalStore('https://notes.example.test', {
      indexedDB,
      IDBKeyRange,
    });
    t.after(() => store.close());
    for (const fileId of ['damaged', 'whole'])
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
    for (const fileId of ['damaged', 'whole'])
      if (table === 'queue')
        await store.moveFiles('me', 'area', [
          { fileId, toPath: `held-${fileId}.md` },
        ]);
      else
        await store.addRecovery('me', 'area', {
          fileId,
          path: `held-${fileId}.md`,
          text: 'words',
          reason: 'save_refused',
        });
    const whole = await store.readWorkspaceFiles('me', 'area');

    await damageRow(
      indexedDB,
      table,
      (row) => JSON.stringify(row).includes('held-damaged.md'),
      table === 'queue' ? { input: 7 } : { path: 7 },
    );
    const read = await store.readWorkspaceFiles('me', 'area');
    assert.deepEqual(read.files, whole.files);
    const paths = read.heldPaths.map(({ path }) => path);
    assert.ok(paths.includes('held-whole.md'));
    await assert.rejects(store.listHeldPaths('me', 'area'));
  });
