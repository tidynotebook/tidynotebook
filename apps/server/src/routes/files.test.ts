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
import {
  DomainProblemError,
  RequestContractError,
} from '../plugins/problem.ts';
import {
  commitBatch,
  readCheckpointMessage,
  seenDocument,
  submittedNote,
  unlessReplayed,
} from './files.ts';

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

const save = { update: 'AQI=', epoch: 3, observed: 'AwQ=' };

await test('a write states the text of a note or the work of a device', () => {
  assert.deepEqual(submittedNote({ text: '# Plan\n' }, fileId, 2), {
    kind: 'markdown',
    document: {
      work: { kind: 'text', text: '# Plan\n' },
      epoch: 2,
      observed: null,
    },
  });
  assert.deepEqual(submittedNote({ document: save }, fileId, 2), {
    kind: 'markdown',
    document: {
      work: { kind: 'update', update: new Uint8Array([1, 2]) },
      epoch: 3,
      observed: new Uint8Array([3, 4]),
    },
  });
  assert.throws(
    () => submittedNote({ text: '', document: save }, fileId, 2),
    RequestContractError,
  );
});

await test('an empty text is new content, and no text is none', () => {
  assert.notEqual(submittedNote({ text: '' }, fileId, 1), null);
  assert.equal(submittedNote({ path: 'Plan.md' }, fileId, 1), null);
});

await test('a deletion with no document saw the version of its entity tag', () => {
  assert.deepEqual(seenDocument({}, fileId, 2), {
    work: { kind: 'none' },
    epoch: 2,
    observed: null,
  });
  assert.deepEqual(
    seenDocument({ document: save }, fileId, 2).observed,
    new Uint8Array([3, 4]),
  );
});

await test('a request that is saved while its retry runs is never refused', async () => {
  const stale = new DomainProblemError({ code: 'stale_head', fileIds: [] });
  const ask = async (receipts: (string | null)[], failure: Error | null) => {
    const reads: string[] = [];
    const found = await unlessReplayed(
      () => {
        reads.push('receipt');
        return Promise.resolve(receipts.shift() ?? null);
      },
      () => {
        reads.push('head');
        return failure === null
          ? Promise.resolve('head')
          : Promise.reject(failure);
      },
    );
    return { found, reads };
  };
  assert.deepEqual(await ask(['saved'], stale), {
    found: { replayed: 'saved' },
    reads: ['receipt'],
  });
  assert.deepEqual(await ask([null, 'saved'], stale), {
    found: { replayed: 'saved' },
    reads: ['receipt', 'head', 'receipt'],
  });
  assert.deepEqual(await ask([null], null), {
    found: { value: 'head' },
    reads: ['receipt', 'head'],
  });
  await assert.rejects(ask([null, null], stale), stale);
  const broken = new Error('no connection');
  await assert.rejects(ask([null, 'saved'], broken), broken);
});
