import assert from 'node:assert/strict';
import test from 'node:test';
import { clearOtherAccounts } from './store-loader.ts';

await test('a late removal leaves the data of an account that another tab opened', async () => {
  const cleared: (string | null)[] = [];
  const store = {
    clearIdleAccounts: (accountId: string | null) => {
      cleared.push(accountId);
      return Promise.resolve([]);
    },
  };
  await clearOtherAccounts(store, 'a', 'b');
  assert.deepEqual(cleared, []);
  await clearOtherAccounts(store, 'a', 'a');
  await clearOtherAccounts(store, 'a', null);
  assert.deepEqual(cleared, ['a', 'a']);
});
