import assert from 'node:assert/strict';
import test from 'node:test';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { openLocalStore } from '../../index.ts';

const accounts = ['a', 'm', 'me', 'me2', 'z'];

await test('a sign-in clears the idle data of every other account of its origin', async (t) => {
  const indexedDB = new IDBFactory();
  const store = await openLocalStore('https://notes.example.test', {
    indexedDB,
    IDBKeyRange,
  });
  t.after(() => store.close());
  const neighbour = await openLocalStore('https://other.example.test', {
    indexedDB,
    IDBKeyRange,
  });
  t.after(() => neighbour.close());
  for (const account of accounts)
    await store.applyRemoteChanges(account, 'area', [], '1', null);
  await neighbour.applyRemoteChanges('a', 'area', [], '1', null);
  await store.addRecovery('z', 'area', {
    fileId: 'note',
    path: 'note.md',
    text: 'Words that wait',
    reason: 'save_refused',
  });

  assert.deepEqual(await store.clearIdleAccounts('me'), ['z']);

  const cursors = await Promise.all(
    accounts.map((account) => store.readCursor(account, 'area')),
  );
  assert.deepEqual(cursors, [null, null, '1', null, '1']);
  assert.equal(await neighbour.readCursor('a', 'area'), '1');
});
