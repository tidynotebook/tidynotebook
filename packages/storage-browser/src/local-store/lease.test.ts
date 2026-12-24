import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { openLocalStore } from './index.ts';

async function openStore(t: TestContext) {
  const store = await openLocalStore('https://notes.example.test', {
    indexedDB: new IDBFactory(),
    IDBKeyRange,
  });
  t.after(() => store.close());
  return store;
}

const end = Date.now() + 3_600_000;

await test('of two workers that found a lease with no owner, one takes it', async (t) => {
  const store = await openStore(t);
  await store.acquireLease('gone', end, { provable: true });
  const from = { ownerId: 'gone', expiresAt: end, provable: true };
  assert.deepEqual(await store.readLeaseState(), from);
  assert.equal(await store.acquireLease('one', end + 1), false);
  assert.deepEqual(
    await Promise.all([
      store.acquireLease('one', end + 1, { from }),
      store.acquireLease('two', end + 2, { from }),
    ]),
    [true, false],
  );
  assert.deepEqual(await store.readLeaseState(), {
    ownerId: 'one',
    expiresAt: end + 1,
    provable: false,
  });
});

await test('an owner that renewed its lease keeps it', async (t) => {
  const store = await openStore(t);
  await store.acquireLease('back', end, { provable: true });
  const from = { ownerId: 'back', expiresAt: end, provable: true };
  await store.acquireLease('back', end + 1, { provable: true });
  assert.equal(await store.acquireLease('one', end + 2, { from }), false);
  const other = { ownerId: 'other', expiresAt: end + 1, provable: true };
  const taken = await store.acquireLease('one', end + 2, { from: other });
  assert.equal(taken, false);
});
