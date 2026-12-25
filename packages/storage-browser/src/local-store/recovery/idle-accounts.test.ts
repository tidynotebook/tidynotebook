import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { accountWide } from '@tidynotebook/sync';
import { openLocalStore } from '../../index.ts';

const origin = 'https://notes.example.test';
const accounts = ['a', 'me', 'me2', 'z'];

/** A device with one synced area of each account, on two origins. */
async function sharedDevice(t: TestContext) {
  const indexedDB = new IDBFactory();
  const open = async (serverOrigin: string) => {
    const store = await openLocalStore(serverOrigin, {
      indexedDB,
      IDBKeyRange,
    });
    t.after(() => store.close());
    for (const account of accounts)
      await store.applyRemoteChanges(account, 'area', [], '1', null);
    return store;
  };
  const store = await open(origin);
  const neighbour = await open('https://other.example.test');
  const left = async (from = store) => {
    const cursors = await Promise.all(
      accounts.map((account) => from.readCursor(account, 'area')),
    );
    return accounts.filter((_, index) => cursors[index] !== null);
  };
  return { indexedDB, store, neighbour, left };
}

for (const signedIn of accounts)
  await test(`a sign-in of ${signedIn} clears the idle data of the others`, async (t) => {
    const { store, neighbour, left } = await sharedDevice(t);
    assert.deepEqual(await store.clearIdleAccounts(signedIn), []);
    assert.deepEqual(await left(), [signedIn]);
    assert.deepEqual(await left(neighbour), accounts);
  });

await test('a removal stops when another tab changed the account', async (t) => {
  const { store, left } = await sharedDevice(t);
  assert.deepEqual(await store.clearIdleAccounts('me', () => false), []);
  assert.deepEqual(await left(), accounts);
  await store.clearIdleAccounts('me', () => true);
  assert.deepEqual(await left(), ['me']);
});

await test('a sign-out clears every account and keeps the words that wait', async (t) => {
  const { store, neighbour, left } = await sharedDevice(t);
  await store.addRecovery('z', 'area', {
    fileId: 'note',
    path: 'note.md',
    text: 'Words that wait',
    reason: 'save_refused',
  });
  assert.deepEqual(await store.clearIdleAccounts(null), ['z']);
  assert.deepEqual(await left(), ['z']);
  assert.deepEqual(await left(neighbour), accounts);
});

await test('an account that left only its settings loses them', async (t) => {
  const { indexedDB, store } = await sharedDevice(t);
  const database = await new Promise<IDBDatabase>((resolve, reject) => {
    const opened = indexedDB.open('notesapp');
    opened.onsuccess = () => resolve(opened.result);
    opened.onerror = () => reject(opened.error);
  });
  t.after(() => database.close());
  const answer = <T>(request: IDBRequest<T>) =>
    new Promise<T>((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  const settings = () =>
    database.transaction('preferences', 'readwrite').objectStore('preferences');
  await answer(
    settings().put({
      serverOrigin: origin,
      accountId: 'gone',
      workspaceId: accountWide,
      name: 'setting',
      value: 'on',
      updatedAt: '2026-01-01T00:00:00.000Z',
    }),
  );
  await store.clearIdleAccounts('me');
  assert.equal(await answer(settings().count()), 0);
});
