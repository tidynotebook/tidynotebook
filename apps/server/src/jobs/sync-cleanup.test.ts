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

await test('the settling of the words learns that the server stops', async () => {
  let stopped = false;
  const seen: (boolean | undefined)[] = [];
  const run = createSyncCleanup(
    {
      cleanupSync: () =>
        Promise.resolve({ expiredSnapshots: 0, oldChanges: 0 }),
      settleSearchWords: (ends) => {
        seen.push(ends?.());
        stopped = true;
        seen.push(ends?.());
        return Promise.resolve();
      },
    },
    () => stopped,
  );
  await run();
  assert.deepEqual(seen, [false, true]);
});
