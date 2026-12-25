import assert from 'node:assert/strict';
import test from 'node:test';
import { createSyncCleanup } from './sync-cleanup.ts';

await test('the hourly job removes old records and then settles the words', async () => {
  const calls: string[] = [];
  const removed = { expiredSnapshots: 1, oldChanges: 2 };
  const run = createSyncCleanup({
    cleanupSync: () => {
      calls.push('records');
      return Promise.resolve(removed);
    },
    settleSearchWords: () => {
      calls.push('words');
      return Promise.resolve();
    },
  });
  assert.deepEqual(await run(), removed);
  assert.deepEqual(calls, ['records', 'words']);
});
