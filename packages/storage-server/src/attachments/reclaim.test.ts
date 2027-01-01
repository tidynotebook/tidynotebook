import assert from 'node:assert/strict';
import test from 'node:test';
import { IncompleteListError } from '../object-store/index.ts';
import { reportedDeletions, type ObjectDeletionFailure } from './reclaim.ts';

await test('a run tells the first failed deletion of each target, and still fails', async () => {
  const told: ObjectDeletionFailure[] = [];
  const deleteObjects = reportedDeletions((failure) => told.push(failure));
  await deleteObjects('images', () => Promise.resolve());
  assert.deepEqual(told, []);
  for (const [target, error] of [
    ['images', new Error('SlowDown')],
    ['images', new Error('SlowDown')],
    ['workspace', new IncompleteListError()],
  ] as const)
    await assert.rejects(
      deleteObjects(target, () => Promise.reject(error)),
      error,
    );
  assert.deepEqual(told, [
    { target: 'images', reason: 'unavailable' },
    { target: 'workspace', reason: 'incomplete_list' },
  ]);
});
