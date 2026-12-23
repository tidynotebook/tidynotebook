import assert from 'node:assert/strict';
import test from 'node:test';
import { listHistory } from '../history/service.ts';
import { previewPurge } from '../history/purge.ts';
import { verifyActor, type Actor } from '../identity/actor.ts';
import { listWorkspaceChanges } from './change-summary.ts';
import { stableRead } from './permit.ts';
import type { TransactOptions, WorkspaceStore } from './ports.ts';
import {
  listFiles,
  readFile,
  readHeadForWrite,
  readMutationReceipt,
  readRevision,
} from './read.ts';
import { getChanges, getSnapshotPage, startSnapshot } from './snapshot.ts';

const workspaceId = '7a4b2a70-0c3f-4b7e-9d53-0f6f5f2f9a11';
const fileId = '0d5a1c9e-6a0e-4a55-8a52-1b0a7f0e3c22';

function reader(): Actor {
  const built = verifyActor('3c0c1f1e-52d5-4d0f-b0ad-5a3f3a1f7b33', [
    { workspaceId, actions: ['read', 'write'] },
  ]);
  return built.ok ? built.value : assert.fail('The actor was not created.');
}

/** The options of the one transaction that a use case opens. */
async function optionsOf(
  read: (store: WorkspaceStore, actor: Actor) => Promise<unknown>,
): Promise<TransactOptions | undefined> {
  const seen: (TransactOptions | undefined)[] = [];
  const opened = new Error('The transaction opened.');
  const store: WorkspaceStore = {
    get documents() {
      return assert.fail('No use case of this test needs a document.');
    },
    transact: <T>(
      _actor: Actor,
      _workspaceId: string,
      _run: unknown,
      options?: TransactOptions,
    ): Promise<T> => {
      seen.push(options);
      return Promise.reject(opened);
    },
  };
  await assert.rejects(read(store, reader()), opened);
  assert.equal(seen.length, 1);
  return seen[0];
}

await test('a read of several statements holds one view and no workspace lock', async () => {
  const reads: Record<string, Parameters<typeof optionsOf>[0]> = {
    listFiles: (store, actor) =>
      listFiles(store, actor, workspaceId, {
        cursor: null,
        limit: 10,
        sort: 'path',
      }),
    readFile: (store, actor) => readFile(store, actor, workspaceId, fileId),
    readRevision: (store, actor) =>
      readRevision(store, actor, workspaceId, fileId),
    listHistory: (store, actor) =>
      listHistory(store, actor, workspaceId, fileId),
    previewPurge: (store, actor) =>
      previewPurge(store, actor, workspaceId, [fileId]),
    getSnapshotPage: (store, actor) =>
      getSnapshotPage(store, actor, workspaceId, { token: 'token' }),
    getChanges: (store, actor) =>
      getChanges(store, actor, workspaceId, { cursor: '0' }),
    listWorkspaceChanges: (store, actor) =>
      listWorkspaceChanges(store, actor, workspaceId, {
        after: null,
        since: null,
        areas: { notes: true, tasks: true },
        limit: 10,
      }),
  };
  for (const [name, read] of Object.entries(reads)) {
    const options = await optionsOf(read);
    assert.equal(options?.readOnly, stableRead.readOnly, name);
    assert.equal(options.isolation, stableRead.isolation, name);
  }
});

await test('the reads of a write and the start of a snapshot keep the lock', async () => {
  const locked: Record<string, Parameters<typeof optionsOf>[0]> = {
    readHeadForWrite: (store, actor) =>
      readHeadForWrite(store, actor, workspaceId, fileId),
    readMutationReceipt: (store, actor) =>
      readMutationReceipt(store, actor, workspaceId, fileId),
    startSnapshot: (store, actor) =>
      startSnapshot(store, actor, workspaceId, { syncVersion: 2 }),
  };
  for (const [name, read] of Object.entries(locked))
    assert.notEqual((await optionsOf(read))?.readOnly, true, name);
});
