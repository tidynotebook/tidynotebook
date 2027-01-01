/** A move and a deletion of many notes, as one write of this device. */
import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import {
  IDBCursor,
  IDBDatabase,
  IDBFactory,
  IDBIndex,
  IDBKeyRange,
  IDBObjectStore,
} from 'fake-indexeddb';
import { contentDigest } from '@tidynotebook/core';
import { startDocument } from '@tidynotebook/note-document';
import { isLocalStorageError } from '@tidynotebook/sync';
import { openLocalStore } from './index.ts';

const place = ['me', 'area'] as const;
const ids = Array.from({ length: 30 }, (_, index) => `note-${String(index)}`);
const moves = ids.map((fileId) => ({ fileId, toPath: `Huge/${fileId}.md` }));

/** A folder of thirty notes that the server holds. */
async function folder(t: TestContext) {
  const store = await openLocalStore('https://notes.example.test', {
    indexedDB: new IDBFactory(),
    IDBKeyRange,
  });
  t.after(() => store.close());
  for (const fileId of ids) {
    const text = `Text of ${fileId}`;
    await store.cacheServerNote(...place, {
      fileId,
      path: `Large/${fileId}.md`,
      kind: 'note',
      revisionId: `head-${fileId}`,
      digest: await contentDigest(text),
      text,
      document: startDocument(text),
      epoch: 1,
    });
  }
  const paths = async (): Promise<string[]> =>
    (await store.listHeldPaths(...place)).map(({ path }) => path).sort();
  return { store, paths };
}

await test('the saves of a moved folder wait in the order of the moves', async (t) => {
  const { store } = await folder(t);
  const reversed = [...moves].reverse();
  await store.moveFiles(...place, reversed);
  await store.moveFiles(...place, [{ fileId: 'note-3', toPath: 'Last.md' }]);
  const waiting = await store.pending(...place);
  assert.deepEqual(
    waiting.map(({ input }) => input.revisions[0]?.path),
    [...reversed.map(({ toPath }) => toPath), 'Last.md'],
  );
  assert.deepEqual(waiting[0]?.input.expectedHeads, {
    'note-29': 'head-note-29',
  });
  const versions = await Promise.all(
    ids.map(async (fileId) => {
      const [version] = await store.listCheckpoints(...place, fileId);
      assert.ok(version);
      return store.readRevisionText(...place, version.revisionId);
    }),
  );
  assert.deepEqual(
    versions,
    ids.map((fileId) => `Text of ${fileId}`),
  );
});

await test('a move of many notes is one read and one write of the device', async (t) => {
  const transactions = t.mock.method(IDBDatabase.prototype, 'transaction');
  const { store } = await folder(t);
  transactions.mock.resetCalls();
  const lastRows = t.mock.method(IDBIndex.prototype, 'openCursor');
  const steps = t.mock.method(IDBCursor.prototype, 'continue');
  await store.moveFiles(...place, moves);
  assert.equal(transactions.mock.callCount(), 2);
  assert.ok(lastRows.mock.callCount() + steps.mock.callCount() <= 3);
});

await test('one note that cannot move keeps the whole folder', async (t) => {
  const { store, paths } = await folder(t);
  const before = await paths();
  await assert.rejects(
    store.moveFiles(...place, [
      ...moves,
      { fileId: 'absent', toPath: 'Huge/absent.md' },
    ]),
    (failure) => isLocalStorageError(failure) && failure.kind === 'stale',
  );
  assert.deepEqual(await paths(), before);
  assert.deepEqual(await store.pending(...place), []);
});

for (const action of ['move', 'deletion'])
  await test(`a ${action} of a folder that fills the device changes nothing and says so`, async (t) => {
    const { store, paths } = await folder(t);
    const before = await paths();
    const full = t.mock.method(IDBObjectStore.prototype, 'add');
    full.mock.mockImplementationOnce(() => {
      throw new DOMException('No space is left.', 'QuotaExceededError');
    }, ids.length + 5);
    await assert.rejects(
      action === 'move'
        ? store.moveFiles(...place, moves)
        : store.trashFiles(...place, ids),
      (failure) => isLocalStorageError(failure) && failure.kind === 'quota',
    );
    t.mock.restoreAll();
    assert.deepEqual(await paths(), before);
    assert.deepEqual(await store.pending(...place), []);
    for (const fileId of ids)
      assert.deepEqual(await store.listCheckpoints(...place, fileId), []);
  });

/** How many rows each table of a device holds, without the empty tables. */
async function rowsOf(indexedDB: IDBFactory): Promise<Record<string, number>> {
  const [{ name } = {}] = await indexedDB.databases();
  assert.ok(name);
  const answer = <T>(request: IDBRequest<T>): Promise<T> =>
    new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error ?? new Error(name));
    });
  const db = await answer(indexedDB.open(name));
  const tables = [...db.objectStoreNames];
  const read = db.transaction(tables);
  const counts = await Promise.all(
    tables.map((table) => answer(read.objectStore(table).count())),
  );
  db.close();
  return Object.fromEntries(
    tables.flatMap((table, index) => {
      const count = counts[index] ?? 0;
      return count === 0 ? [] : [[table, count]];
    }),
  );
}

for (const action of ['move', 'deletion'])
  await test(`a ${action} writes no note that a sign-out in another tab removed`, async (t) => {
    const indexedDB = new IDBFactory();
    const open = async () => {
      const store = await openLocalStore('https://notes.example.test', {
        indexedDB,
        IDBKeyRange,
      });
      t.after(() => store.close());
      return store;
    };
    const store = await open();
    const other = await open();
    for (const fileId of ids)
      await store.saveDraft({
        accountId: 'me',
        workspaceId: 'area',
        workingCopyId: `copy-${fileId}`,
        fileId,
        baseRevisionId: null,
        text: `Private text of ${fileId}`,
        path: `Large/${fileId}.md`,
        deleted: false,
        sequence: 1,
      });
    // The action computes its digests between its read and its write.
    const digest = crypto.subtle.digest.bind(crypto.subtle);
    let signedOut: Promise<void> | undefined;
    t.mock.method(
      crypto.subtle,
      'digest',
      async (...input: Parameters<typeof digest>) => {
        await (signedOut ??= other.clearPrivateData('me'));
        return digest(...input);
      },
    );
    await assert.rejects(
      action === 'move'
        ? store.moveFiles(...place, moves)
        : store.trashFiles(...place, ids),
      (failure) => isLocalStorageError(failure) && failure.kind === 'stale',
    );
    assert.ok(signedOut);
    const { contents, drafts, checkpoints, acceptedFiles, queue } =
      await rowsOf(indexedDB);
    assert.deepEqual(
      [contents, drafts, checkpoints, acceptedFiles, queue],
      Array(5).fill(undefined),
    );
  });

await test('no file of a move changes when one file left the path that its move starts from', async (t) => {
  const stated = moves.map((move) => ({
    ...move,
    from: [`Large/${move.fileId}.md`],
  }));
  const other = [{ fileId: 'note-3', toPath: 'Last.md' }];
  for (const order of ['before', 'during'] as const) {
    const { store, paths } = await folder(t);
    const first = store.moveFiles(...place, other);
    if (order === 'before') await first;
    const [, moved] = await Promise.all([
      first,
      store.moveFiles(...place, stated),
    ]);
    assert.deepEqual(moved, [], order);
    assert.ok(!(await paths()).some((path) => path.startsWith('Huge/')), order);
  }
});
