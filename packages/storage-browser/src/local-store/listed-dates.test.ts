import assert from 'node:assert/strict';
import test from 'node:test';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { openLocalStore } from '../index.ts';

await test('the dates of a list stay on the device until the account leaves it', async (t) => {
  const store = await openLocalStore('https://notes.example.test', {
    indexedDB: new IDBFactory(),
    IDBKeyRange,
  });
  t.after(() => store.close());
  const dates = [
    {
      fileId: 'one',
      headRevisionId: 'r1',
      createdAt: '2025-01-01T00:00:00Z',
      updatedAt: '2025-02-01T00:00:00Z',
    },
    {
      fileId: 'two',
      headRevisionId: null,
      createdAt: '2025-01-02T00:00:00Z',
      updatedAt: '2025-01-02T00:00:00Z',
    },
  ];
  assert.equal(await store.readListedDates('me', 'area'), null);
  await store.keepListedDates('me', 'area', dates);
  assert.deepEqual(await store.readListedDates('me', 'area'), dates);
  assert.equal(await store.readListedDates('me', 'other'), null);
  await store.keepListedDates('me', 'area', dates.slice(1));
  assert.deepEqual(await store.readListedDates('me', 'area'), dates.slice(1));

  await store.clearIdleAccounts('someone');
  assert.equal(await store.readListedDates('me', 'area'), null);
});
