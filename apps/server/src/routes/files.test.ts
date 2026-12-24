import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import {
  verifyActor,
  type ChangesetInput,
  type PreconditionMode,
  type WorkspaceStore,
} from '@tidynotebook/core';
import { createDocumentService } from '@tidynotebook/storage-server';
import { commitBatch, readCheckpointMessage } from './files.ts';

const workspaceId = randomUUID();
const fileId = randomUUID();
const actor = verifyActor(randomUUID(), [{ workspaceId, actions: ['write'] }]);
const changeset: ChangesetInput = {
  workspaceId,
  mutationId: randomUUID(),
  deviceId: 'test',
  expectedHeads: { [fileId]: null },
  revisions: [
    {
      id: randomUUID(),
      fileId,
      parents: [],
      path: 'Plan.md',
      deleted: false,
      content: {
        kind: 'markdown',
        document: { work: { kind: 'none' }, epoch: 1, observed: null },
      },
      clientTime: '2026-12-24T00:00:00.000Z',
      message: null,
      restoredFrom: null,
    },
  ],
};

/** A store that states its name when a commit opens its transaction. */
const named = (name: string): WorkspaceStore => ({
  documents: createDocumentService(),
  transact: () => Promise.reject(new Error(`commit in ${name}`)),
});

await test('a changeset commits in the store with its prepared notes', async () => {
  assert.ok(actor.ok);
  const prepared: unknown[] = [];
  const store = {
    ...named('the plain store'),
    withPreparedNotes: <T>(
      _actor: unknown,
      input: ChangesetInput,
      commit: (store: WorkspaceStore) => Promise<T>,
      mode?: PreconditionMode,
    ) => {
      prepared.push([input, mode]);
      return commit(named('the prepared store'));
    },
  };
  await assert.rejects(
    commitBatch(store, actor.value, changeset, 'digest', 'strict'),
    /commit in the prepared store/,
  );
  assert.deepEqual(prepared, [[changeset, 'strict']]);
});

await test('a changeset commits in a store that prepares no notes', async () => {
  assert.ok(actor.ok);
  await assert.rejects(
    commitBatch(
      named('the plain store'),
      actor.value,
      changeset,
      'digest',
      'rebase',
    ),
    /commit in the plain store/,
  );
});

await test('a checkpoint keeps its name when one character cannot be stored', () => {
  assert.equal(
    readCheckpointMessage({ message: 'Plan 🥛 \ud83d and\0more' }),
    'Plan 🥛 \ufffd and\ufffdmore',
  );
  assert.equal(readCheckpointMessage({ message: null }), null);
  assert.equal(readCheckpointMessage({}), null);
});
