import assert from 'node:assert/strict';
import test from 'node:test';
import type { LocalAcceptedFile, RecoveryRecord } from '@tidynotebook/sync';
import { retryDayNotes } from './retry-day-notes.ts';

const kept = (
  mutationId: string | null,
  path: string,
  code: string,
): RecoveryRecord => ({
  recoveryId: `kept-${mutationId}`,
  serverOrigin: 'https://notes.example.test',
  accountId: 'me',
  workspaceId: 'area',
  fileId: `note-${mutationId}`,
  path,
  text: 'Words',
  reason: 'save_refused',
  code,
  noteRefusal: null,
  mutationId,
  createdAt: '2026-12-25T10:00:00.000Z',
});

const records = [
  kept('day', 'Daily notes/2026-12-31.md', 'path_conflict'),
  kept('rename', 'Daily notes/2026-12-28.md', 'path_conflict'),
  kept('other', 'Plan.md', 'path_conflict'),
  kept('large', 'Daily notes/2026-12-30.md', 'too_large'),
  kept(null, 'Daily notes/2026-12-29.md', 'path_conflict'),
];

const file = (
  fileId: string,
  acceptedHeadRevisionId: string | null,
): LocalAcceptedFile => ({
  serverOrigin: 'https://notes.example.test',
  accountId: 'me',
  workspaceId: 'area',
  fileId,
  path: 'Note.md',
  kind: 'note',
  acceptedHeadRevisionId,
  acceptedHeadDigest: null,
  acceptedPath: null,
  localHeadRevisionId: null,
  deleted: false,
  updatedAt: '2026-12-25T10:00:00.000Z',
});

async function run(mayWrite: boolean): Promise<readonly string[]> {
  const taken: string[] = [];
  const unused = () => Promise.reject(new Error('Not in this test.'));
  await retryDayNotes(
    {
      accountId: 'me',
      workspaceId: 'area',
      store: {
        checkpoint: unused,
        discardQueueEntry: unused,
        dropDraft: unused,
        listAcceptedFiles: async () => [
          file('note-day', null),
          file('note-rename', 'head'),
        ],
        listHeldPaths: unused,
        readCachedNote: unused,
        removeRecovery: unused,
        restoreFile: unused,
        trashFiles: unused,
        recover: async () => records,
        takeParked: async (_account, _workspace, { mutationId }) => {
          taken.push(mutationId);
          return { kind: 'gone' };
        },
      },
    },
    async () => mayWrite,
  );
  return taken;
}

await test('only a parked note of a day that the server never had goes again by itself', async () => {
  Object.defineProperty(globalThis, 'window', {
    value: { localStorage: { getItem: () => null } },
    configurable: true,
  });
  assert.deepEqual(await run(true), ['day']);
  assert.deepEqual(await run(false), []);
});
