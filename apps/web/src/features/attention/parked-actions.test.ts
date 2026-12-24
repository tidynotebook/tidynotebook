import assert from 'node:assert/strict';
import test from 'node:test';
import { LocalStorageError, type LocalAcceptedFile } from '@tidynotebook/sync';
import type { ParkedSave } from '../../lib/parked-saves.ts';
import {
  discardParked,
  keepParkedAsNote,
  noteStays,
  retryParked,
  type ParkedPlace,
} from './parked-actions.ts';

const save: ParkedSave = {
  recoveryId: 'recovery-one',
  fileId: 'note-one',
  mutationId: null,
  name: 'Plan',
  path: 'Plan.md',
  reason: 'The server refused this save.',
  managedQuota: false,
  noteIsGone: false,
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

await test('only a retry keeps the refused name of the note', async () => {
  const names: unknown[] = [];
  const nothing = () => Promise.resolve();
  const place: ParkedPlace = {
    accountId: 'me',
    workspaceId: 'area',
    store: {
      checkpoint: () => Promise.resolve(null),
      discardQueueEntry: (_accountId, _mutationId, name) => {
        names.push(name);
        return Promise.resolve();
      },
      dropDraft: nothing,
      listAcceptedFiles: () => Promise.resolve([]),
      listHeldPaths: () => Promise.resolve([]),
      parkedWorkHeld: () => Promise.resolve(null),
      removeRecovery: nothing,
    },
  };
  const parked = { ...save, mutationId: 'mutation-one' };
  await retryParked(place, parked);
  await discardParked(place, parked);
  await keepParkedAsNote(place, parked);
  assert.deepEqual(names, ['keep', 'drop', 'drop']);
});

const live: LocalAcceptedFile = {
  serverOrigin: 'https://notes.example.test',
  accountId: 'me',
  workspaceId: 'area',
  fileId: 'note-one',
  path: 'Plan.md',
  kind: 'note',
  acceptedHeadRevisionId: 'head',
  acceptedHeadDigest: null,
  acceptedPath: 'Plan.md',
  localHeadRevisionId: 'head',
  deleted: false,
  updatedAt: '2026-12-23T18:00:00.000Z',
};
const refused = { ...save, mutationId: 'mutation-one' };
const kept = 'The refused save of Plan is discarded. The note keeps its text.';
const gone = 'The kept text of Plan is discarded.';

for (const [name, files, parked, words] of [
  ['of a live note', [live], refused, kept],
  [
    'of a note that this device moved to Trash',
    [{ ...live, deleted: true }],
    refused,
    gone,
  ],
  [
    'of a note that another device moved to Trash',
    [{ ...live, acceptedPath: null }],
    refused,
    gone,
  ],
  ['of a note with no file row', [], refused, gone],
  ['with no refused save', [live], save, gone],
] as const)
  await test(`Discard says that the note keeps its text only when it does: ${name}`, async () => {
    const nothing = () => Promise.resolve();
    const place: ParkedPlace = {
      accountId: 'me',
      workspaceId: 'area',
      store: {
        checkpoint: () => Promise.resolve(null),
        discardQueueEntry: nothing,
        dropDraft: nothing,
        listAcceptedFiles: () => Promise.resolve(files),
        listHeldPaths: () => Promise.resolve([]),
        parkedWorkHeld: () => Promise.resolve(null),
        removeRecovery: nothing,
      },
    };
    assert.equal(await noteStays(place, parked), words === kept);
    assert.equal(await discardParked(place, parked), words);
  });
