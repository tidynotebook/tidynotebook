import assert from 'node:assert/strict';
import test from 'node:test';
import { LocalStorageError } from '@tidynotebook/sync';
import type { ParkedSave } from '../../lib/parked-saves.ts';
import { retryParked, type ParkedPlace } from './parked-actions.ts';

const save: ParkedSave = {
  recoveryId: 'recovery-one',
  fileId: 'note-one',
  mutationId: null,
  name: 'Plan',
  path: 'Plan.md',
  reason: 'The server refused this save.',
  managedQuota: false,
  text: 'kept text',
  createdAt: '2026-12-23T18:00:00.000Z',
};

await test('a retry that stops at its version keeps the text and writes no draft', async () => {
  const calls: string[] = [];
  const done = (call: string) => () => {
    calls.push(call);
    return Promise.resolve();
  };
  const place: ParkedPlace = {
    accountId: 'me',
    workspaceId: 'area',
    store: {
      checkpoint: () => {
        calls.push('checkpoint');
        return Promise.reject(new LocalStorageError('quota', 'full'));
      },
      discardQueueEntry: done('discard'),
      dropDraft: done('drop draft'),
      listAcceptedFiles: () => Promise.resolve([]),
      listHeldPaths: () => Promise.resolve([]),
      parkedWorkHeld: () => Promise.resolve(null),
      removeRecovery: done('remove kept text'),
    },
  };
  await assert.rejects(
    retryParked(place, save),
    (failure: unknown) =>
      failure instanceof LocalStorageError && failure.kind === 'quota',
  );
  assert.deepEqual(calls, ['checkpoint']);
});
