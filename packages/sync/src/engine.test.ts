/**
 * Sync engine unit tests.
 *
 * Every test injects a fake `LocalStore` and stubbed network operations, so
 * nothing here touches the network and the generated client is never
 * imported. No test runs the engine against the real client and a server.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  syncProtocolVersion,
  type AcceptedChangeset,
  type ChangesetInput,
  type SupersededHead,
} from '@tidynotebook/core';
import {
  LocalStorageError,
  type QueueEntry,
  type RemoteChange,
} from './local-port.ts';
import { FakeStore } from '../test-data/fake-store.ts';
import { startPass } from './engine-pass.ts';
import { createLeaseKeeper } from './lease-keeper.ts';
import { acquireWorkerLease, releaseWorkerLease } from './lease.ts';
import {
  pushQueue,
  SyncFailedError,
  type CommitResult,
  type Problem,
  type PushOutcome,
  type QueueNetwork,
  type SyncContext,
  type SyncNotice,
} from './queue.ts';
import { pushChanges } from './push.ts';
import { backoffDelay } from './send.ts';
import { downloadLimitCode } from './failure-codes.ts';
import {
  applyBatches,
  nextReadSize,
  pullNew,
  pullPages,
  snapshotFetchConcurrency,
  type SnapshotNetwork,
} from './snapshot.ts';
import { createSyncEngine, type EngineOperations } from './engine.ts';

const accountId = 'account-1';
const workspaceId = 'workspace-1';

/** A refusal of a failed precondition, as the server answers it. */
const staleHead = (fileId: string): CommitResult => ({
  ok: false as const,
  problem: { status: 412, code: 'stale_head', fileIds: [fileId] },
});

/** One queued mutation of one file, pending by default. */
function queuedEntry(
  fileId: string,
  revisionId: string,
  text: string,
  expectedHead: string | null,
  mutationId: string,
  parents: readonly string[] = [],
): QueueEntry {
  const input: ChangesetInput = {
    workspaceId,
    mutationId,
    deviceId: 'device-test',
    expectedHeads: { [fileId]: expectedHead },
    revisions: [
      {
        id: revisionId,
        fileId,
        parents,
        path: `notes/${fileId}.md`,
        deleted: false,
        content: {
          kind: 'markdown',
          document: {
            work: { kind: 'update', update: new TextEncoder().encode(text) },
            epoch: 1,
            observed: new Uint8Array(),
          },
        },
        clientTime: '2026-09-06T10:00:00.000Z',
        message: null,
        restoredFrom: null,
      },
    ],
  };
  return {
    accountId,
    input,
    state: 'pending',
    digest: null,
    errorCode: null,
  };
}

/** A stubbed network with recorded calls. */
type Stubs = EngineOperations & {
  readonly commitCalls: ChangesetInput[];
};

function stubOperations(behavior: {
  readonly commit?: (input: ChangesetInput) => Promise<CommitResult>;
  readonly start?: SnapshotNetwork['start'];
  readonly page?: SnapshotNetwork['page'];
  readonly revision?: SnapshotNetwork['revision'];
  readonly changes?: SnapshotNetwork['changes'];
  readonly verifySession?: EngineOperations['verifySession'];
  readonly syncProtocol?: EngineOperations['syncProtocol'];
  readonly mutationReceipt?: QueueNetwork['mutationReceipt'];
}): Stubs {
  const commitCalls: ChangesetInput[] = [];
  const queue: QueueNetwork = {
    prepareCommit: (input) => Promise.resolve(`digest-for-${input.mutationId}`),
    commit: (input, _signal) => {
      commitCalls.push(input);
      if (behavior.commit === undefined)
        return Promise.reject(new Error('unexpected commit call'));
      return behavior.commit(input);
    },
    mutationReceipt: (mutationId, digest, signal) => {
      if (behavior.mutationReceipt === undefined)
        return Promise.reject(new Error('unexpected receipt call'));
      return behavior.mutationReceipt(mutationId, digest, signal);
    },
  };
  const snapshot: SnapshotNetwork = {
    start: (_signal) => {
      if (behavior.start === undefined)
        return Promise.reject(new Error('unexpected start call'));
      return behavior.start(_signal);
    },
    page: (token, position, _signal, limit) => {
      if (behavior.page === undefined)
        return Promise.reject(new Error('unexpected page call'));
      return behavior.page(token, position, _signal, limit);
    },
    revision: (revisionId, _signal) => {
      if (behavior.revision === undefined)
        return Promise.reject(new Error('unexpected revision call'));
      return behavior.revision(revisionId, _signal);
    },
    changes: (cursor, _signal, limit) => {
      if (behavior.changes === undefined)
        return Promise.reject(new Error('unexpected changes call'));
      return behavior.changes(cursor, _signal, limit);
    },
  };
  return {
    ...queue,
    ...snapshot,
    verifySession: (_signal) => {
      if (behavior.verifySession === undefined)
        return Promise.resolve({
          ok: true as const,
          value: { accountId },
        });
      return behavior.verifySession(_signal);
    },
    syncProtocol: (_signal) => {
      if (behavior.syncProtocol === undefined)
        return Promise.resolve({
          ok: true as const,
          value: { versions: [syncProtocolVersion] },
        });
      return behavior.syncProtocol(_signal);
    },
    commitCalls,
  };
}

/** A context that records announcements and never waits. */
function testContext(
  notices: SyncNotice[],
  delays: number[],
  signal?: AbortSignal,
): SyncContext {
  let nextId = 0;
  return {
    signal: signal ?? new AbortController().signal,
    sleep: (ms: number) => {
      delays.push(ms);
      return Promise.resolve();
    },
    random: () => 0,
    id: () => {
      nextId += 1;
      return `id-${String(nextId)}`;
    },
    announce: (notice: SyncNotice) => {
      notices.push(notice);
    },
  };
}

/** Waits until a condition holds, failing loudly on timeout. */
async function waitFor(
  condition: () => boolean,
  timeoutMs = 5000,
): Promise<void> {
  const started = Date.now();
  while (!condition()) {
    if (Date.now() - started > timeoutMs)
      throw new Error('waitFor timed out before the condition held');
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

function accepted(
  mutationId: string,
  revisionIds: readonly string[],
  cursor: string,
  superseded: readonly SupersededHead[] = [],
): AcceptedChangeset {
  return {
    mutationId,
    revisionIds: [...revisionIds],
    revisions: [],
    cursor,
    superseded: [...superseded],
  };
}

/** A pull that reports nothing new, for a push that needs no refresh. */
const noPull = (): Promise<PushOutcome> => Promise.resolve('done');

await test('a single entry submits and acknowledges its exact result', async () => {
  const store = new FakeStore();
  store.enqueue(queuedEntry('file-a', 'rev-a', '# A\n', null, 'mutation-1'));
  const notices: SyncNotice[] = [];
  const delays: number[] = [];
  const ops = stubOperations({
    commit: (input) => {
      assert.equal(input.mutationId, 'mutation-1');
      return Promise.resolve({
        ok: true as const,
        value: accepted('mutation-1', ['rev-a'], '7'),
      });
    },
  });
  const outcome = await pushQueue(
    store,
    accountId,
    workspaceId,
    ops,
    testContext(notices, delays),
    noPull,
  );
  assert.equal(outcome, 'done');
  assert.equal(ops.commitCalls.length, 1);
  assert.deepEqual(store.acks, [accepted('mutation-1', ['rev-a'], '7')]);
  assert.deepEqual((await store.pending(accountId, workspaceId)).length, 0);
  assert.deepEqual(notices, [
    { kind: 'pushed', mutationIds: ['mutation-1'], fileIds: ['file-a'] },
  ]);
});

await test('the digest freezes on first send and the retry repeats the body', async () => {
  const store = new FakeStore();
  const entry = queuedEntry('file-a', 'rev-a', '# A\n', null, 'mutation-1');
  store.enqueue({ ...entry, state: 'sending', digest: 'frozen-1' });
  const notices: SyncNotice[] = [];
  const delays: number[] = [];
  let attempts = 0;
  const bodies: ChangesetInput[] = [];
  const ops = stubOperations({
    commit: (input) => {
      attempts += 1;
      bodies.push(input);
      if (attempts === 1)
        return Promise.reject(new Error('the response was lost'));
      return Promise.resolve({
        ok: true as const,
        value: accepted('mutation-1', ['rev-a'], '8'),
      });
    },
  });
  const outcome = await pushQueue(
    store,
    accountId,
    workspaceId,
    ops,
    testContext(notices, delays),
    noPull,
  );
  assert.equal(outcome, 'done');
  assert.equal(attempts, 2);
  assert.deepEqual(bodies[0], bodies[1]);
  assert.deepEqual(store.acks, [accepted('mutation-1', ['rev-a'], '8')]);
  assert.deepEqual(notices, [
    { kind: 'retry', attempt: 1, delayMs: 500 },
    { kind: 'pushed', mutationIds: ['mutation-1'], fileIds: ['file-a'] },
  ]);
});

await test('two offline edits of one file commit as one atomic changeset', async () => {
  const store = new FakeStore();
  store.enqueue(queuedEntry('file-a', 'rev-a', '# A\n', null, 'mutation-1'));
  // The second checkpoint of a working copy names the first as its parent.
  store.enqueue(
    queuedEntry('file-a', 'rev-b', '# A edited\n', null, 'mutation-2', [
      'rev-a',
    ]),
  );
  const notices: SyncNotice[] = [];
  const delays: number[] = [];
  const ops = stubOperations({
    commit: (input) =>
      Promise.resolve({
        ok: true as const,
        value: accepted(input.mutationId, ['rev-a', 'rev-b'], '9'),
      }),
  });
  const outcome = await pushQueue(
    store,
    accountId,
    workspaceId,
    ops,
    testContext(notices, delays),
    noPull,
  );
  assert.equal(outcome, 'done');
  assert.equal(ops.commitCalls.length, 1);
  const sent = ops.commitCalls[0];
  assert.ok(sent !== undefined);
  assert.deepEqual(
    sent.revisions.map((revision) => revision.id),
    ['rev-a', 'rev-b'],
  );
  assert.deepEqual(sent.expectedHeads, { 'file-a': null });
  assert.deepEqual(
    store.acks.map((ack) => ack.mutationId),
    ['mutation-1', 'mutation-2'],
  );
  assert.deepEqual((await store.pending(accountId, workspaceId)).length, 0);
});

await test('a batch whose answer was lost goes out again with the same saves', async () => {
  const store = new FakeStore();
  store.enqueue(queuedEntry('file-a', 'rev-a', '# A\n', null, 'mutation-1'));
  store.enqueue(queuedEntry('file-b', 'rev-b', '# B\n', null, 'mutation-2'));
  let answers = false;
  const ops: Stubs = {
    ...stubOperations({
      commit: (input) =>
        answers
          ? Promise.resolve({
              ok: true as const,
              value: accepted(input.mutationId, ['rev-a', 'rev-b'], '9'),
            })
          : Promise.reject(new Error('the answer was lost')),
    }),
    prepareCommit: (input) =>
      Promise.resolve(input.revisions.map(({ id }) => id).join()),
  };
  const push = (): Promise<PushOutcome> =>
    pushQueue(store, accountId, workspaceId, ops, testContext([], []), noPull);
  assert.equal(await push(), 'deferred');
  // A save that came after the first send is no part of the sent batch.
  store.enqueue(queuedEntry('file-c', 'rev-c', '# C\n', null, 'mutation-3'));
  answers = true;
  assert.equal(await push(), 'done');
  assert.deepEqual(ops.commitCalls.at(-1), ops.commitCalls[0]);
  assert.deepEqual([...store.entries.keys()], ['mutation-3']);
});

await test('an edit to a remotely deleted note is kept as a recovered note', async () => {
  const store = new FakeStore();
  store.enqueue(queuedEntry('file-a', 'rev-b', '# B\n', 'rev-a', 'mutation-2'));
  const notices: SyncNotice[] = [];
  const delays: number[] = [];
  let pulls = 0;
  const ops = stubOperations({
    commit: () => Promise.resolve(staleHead('file-a')),
  });
  const outcome = await pushQueue(
    store,
    accountId,
    workspaceId,
    ops,
    testContext(notices, delays),
    () => {
      pulls += 1;
      return Promise.resolve('done');
    },
  );
  assert.equal(outcome, 'done');
  // The workspace rebases every other stale update, so a refused update of a
  // file that already had a head means the head is now a tombstone.
  assert.equal(pulls, 1);
  assert.equal(store.acks.length, 0);
  // The refused edit is kept as a new note, not parked in a second inbox. The
  // original entry is dropped, and a fresh save carries the text under a
  // "(recovered)" name beside the note it came from.
  assert.equal(store.discarded.includes('mutation-2'), true);
  const kept = store.queued();
  assert.ok(kept !== null);
  const revision = kept.input.revisions[0];
  assert.equal(revision?.deleted, false);
  // The recovered note carries the frozen text of the refused save, which
  // the checkpoint of that save holds.
  assert.equal(
    revision?.content.kind === 'markdown'
      ? (store.revisionTexts.get(revision.id) ?? null)
      : null,
    '# B\n',
  );
  assert.equal(revision?.path, 'notes/file-a (recovered).md');
  // Nothing is parked in the recovery area for this case any more.
  assert.equal(store.recovery.length, 0);
  assert.deepEqual(notices, [
    {
      kind: 'preserved',
      mutationId: 'mutation-2',
      code: 'deleted_remotely',
      fileIds: ['file-a'],
    },
  ]);
});

await test('a preserved save writes its text into the recovery area', async () => {
  const store = new FakeStore();
  store.enqueue(queuedEntry('file-a', 'rev-b', '# B\n', 'rev-a', 'mutation-2'));
  const notices: SyncNotice[] = [];
  const ops = stubOperations({
    commit: () =>
      Promise.resolve({
        ok: false as const,
        problem: { status: 409, code: 'path_conflict', fileIds: ['file-a'] },
      }),
  });
  await pushQueue(
    store,
    accountId,
    workspaceId,
    ops,
    testContext(notices, []),
    noPull,
  );

  // Parking alone would leave the text in a queue row that no screen reads.
  assert.equal(store.recovery.length, 1);
  const kept = store.recovery[0];
  assert.ok(kept !== undefined);
  assert.equal(kept.text, '# B\n');
  assert.equal(kept.path, 'notes/file-a.md');
  assert.equal(kept.fileId, 'file-a');
  assert.equal(kept.reason, 'save_refused');
  assert.equal(kept.code, 'path_conflict');
  assert.equal(kept.mutationId, 'mutation-2');
  assert.equal(kept.workspaceId, workspaceId);
});

await test('a note refused by a limit of the grammar is parked with its cause', async () => {
  // The record kept the one code of every limit, so Needs attention could not
  // name the cause.
  const store = new FakeStore();
  store.enqueue(queuedEntry('file-a', 'rev-b', '# B\n', 'rev-a', 'mutation-2'));
  const ops = stubOperations({
    commit: () =>
      Promise.resolve({
        ok: false as const,
        problem: {
          status: 422,
          code: 'unrenderable_note',
          fileIds: ['file-a'],
          noteRefusal: 'note_too_deep' as const,
        },
      }),
  });
  await pushQueue(
    store,
    accountId,
    workspaceId,
    ops,
    testContext([], []),
    noPull,
  );
  assert.equal(store.recovery.length, 1);
  assert.equal(store.recovery[0]?.code, 'unrenderable_note');
  assert.equal(store.recovery[0]?.noteRefusal, 'note_too_deep');
});

await test('a refusal code this release does not know is parked too', async () => {
  const store = new FakeStore();
  store.enqueue(queuedEntry('file-a', 'rev-b', '# B\n', 'rev-a', 'mutation-2'));
  const ops = stubOperations({
    commit: () =>
      Promise.resolve({
        ok: false as const,
        problem: {
          status: 409,
          code: 'a_reason_from_a_newer_server',
          fileIds: ['file-a'],
        },
      }),
  });
  await pushQueue(
    store,
    accountId,
    workspaceId,
    ops,
    testContext([], []),
    noPull,
  );
  // Parking never depends on knowing the code. The code travels with the
  // record and the interface explains it in general words.
  assert.equal(store.recovery.length, 1);
  assert.equal(store.recovery[0]?.code, 'a_reason_from_a_newer_server');
  assert.equal(store.recovery[0]?.text, '# B\n');
});

await test('permanent file failures are preserved', async () => {
  const problems: readonly Problem[] = [
    { status: 409, code: 'path_conflict', fileIds: ['file-a'] },
  ];
  for (const problem of problems) {
    const store = new FakeStore();
    store.enqueue(
      queuedEntry('file-a', 'rev-b', '# B\n', 'rev-a', 'mutation-2'),
    );
    const notices: SyncNotice[] = [];
    const delays: number[] = [];
    const ops = stubOperations({
      commit: () => Promise.resolve({ ok: false as const, problem }),
    });
    const outcome = await pushQueue(
      store,
      accountId,
      workspaceId,
      ops,
      testContext(notices, delays),
      noPull,
    );
    assert.equal(outcome, 'done');
    const kept = store.queued();
    assert.ok(kept !== null);
    assert.equal(kept.state, 'conflict');
    assert.equal(kept.input.mutationId, 'mutation-2');
    assert.deepEqual(notices, [
      {
        kind: 'preserved',
        mutationId: 'mutation-2',
        code: problem.code,
        fileIds: ['file-a'],
      },
    ]);
  }
});

await test('a managed quota refusal keeps the text for recovery', async () => {
  for (const managed of [false, true]) {
    const store = new FakeStore();
    store.enqueue(
      queuedEntry('file-a', 'rev-b', '# Text to keep\n', 'rev-a', 'mutation-2'),
    );
    const problem = {
      status: 413,
      code: managed ? 'managed_quota_exceeded' : 'quota_exceeded',
      fileIds: ['file-a'],
    };
    const notices: SyncNotice[] = [];
    const outcome = await pushQueue(
      store,
      accountId,
      workspaceId,
      stubOperations({
        commit: () => Promise.resolve({ ok: false as const, problem }),
      }),
      testContext(notices, []),
      noPull,
    );
    assert.equal(outcome, 'done');
    assert.equal(store.queued()?.state, managed ? 'conflict' : 'sending');
    assert.equal(
      store.recovery[0]?.text,
      managed ? '# Text to keep\n' : undefined,
    );
  }
});

await test('a purged file goes to the store, which keeps the words of it', async () => {
  // The queued save of a deleted file can never apply, so it is not parked.
  const store = new FakeStore();
  store.enqueue(queuedEntry('file-a', 'rev-b', '# B\n', 'rev-a', 'mutation-2'));
  const notices: SyncNotice[] = [];
  const delays: number[] = [];
  const ops = stubOperations({
    commit: () =>
      Promise.resolve({
        ok: false as const,
        problem: { status: 410, code: 'purged', fileIds: ['file-a'] },
      }),
  });
  const outcome = await pushQueue(
    store,
    accountId,
    workspaceId,
    ops,
    testContext(notices, delays),
    noPull,
  );
  assert.equal(outcome, 'done');
  assert.equal(store.queued(), null);
  assert.deepEqual(store.forgotten, ['file-a']);
  assert.equal(store.recovery.length, 0);
  assert.deepEqual(notices, []);
});

await test('an invalid graph is preserved after exactly one attempt', async () => {
  const store = new FakeStore();
  store.enqueue(queuedEntry('file-a', 'rev-b', '# B\n', 'rev-a', 'mutation-2'));
  const notices: SyncNotice[] = [];
  const delays: number[] = [];
  const ops = stubOperations({
    commit: () =>
      Promise.resolve({
        ok: false as const,
        problem: { status: 422, code: 'invalid_graph', fileIds: ['file-a'] },
      }),
  });
  const outcome = await pushQueue(
    store,
    accountId,
    workspaceId,
    ops,
    testContext(notices, delays),
    noPull,
  );
  assert.equal(outcome, 'done');
  assert.equal(ops.commitCalls.length, 1);
  assert.equal(store.queued()?.state, 'conflict');
  assert.deepEqual(notices, [
    {
      kind: 'preserved',
      mutationId: 'mutation-2',
      code: 'invalid_graph',
      fileIds: ['file-a'],
    },
  ]);
});

await test('an expired session pauses and a lost workspace stops the push', async () => {
  const problems: readonly Problem[] = [
    { status: 401, code: 'unauthorized', fileIds: [] },
    { status: 403, code: 'forbidden', fileIds: [] },
  ];
  for (const problem of problems) {
    const store = new FakeStore();
    store.enqueue(queuedEntry('file-a', 'rev-a', '# A\n', null, 'mutation-1'));
    const ops = stubOperations({
      commit: () => Promise.resolve({ ok: false as const, problem }),
    });
    const outcome = await pushQueue(
      store,
      accountId,
      workspaceId,
      ops,
      testContext([], []),
      noPull,
    );
    assert.equal(outcome, problem.status === 401 ? 'paused' : 'access-lost');
    assert.equal(store.acks.length, 0);
    // The digest froze on first send even though the answer refused the
    // write, so a retry repeats the same operation.
    assert.equal(store.queued()?.state, 'sending');
    assert.equal(store.queued()?.digest, 'digest-for-mutation-1');
  }
});

await test('a rebased save announces the head that it superseded', async () => {
  const store = new FakeStore();
  store.enqueue(queuedEntry('file-a', 'rev-a', '# A\n', 'rev-old', 'm-1'));
  const notices: SyncNotice[] = [];
  const delays: number[] = [];
  const ops = stubOperations({
    commit: () =>
      Promise.resolve({
        ok: true as const,
        value: accepted('m-1', ['rev-a'], '9', [
          {
            fileId: 'file-a',
            previousHeadRevisionId: 'rev-other-device',
            acceptedRevisionId: 'rev-a',
          },
        ]),
      }),
  });
  const outcome = await pushQueue(
    store,
    accountId,
    workspaceId,
    ops,
    testContext(notices, delays),
    noPull,
  );
  assert.equal(outcome, 'done');
  assert.deepEqual(notices, [
    { kind: 'superseded', fileId: 'file-a', path: 'notes/file-a.md' },
    { kind: 'pushed', mutationIds: ['m-1'], fileIds: ['file-a'] },
  ]);
  assert.deepEqual(store.acks[0]?.superseded, [
    {
      fileId: 'file-a',
      previousHeadRevisionId: 'rev-other-device',
      acceptedRevisionId: 'rev-a',
    },
  ]);
});

await test('a refused deletion is dropped after the changes are pulled', async () => {
  const store = new FakeStore();
  const entry = queuedEntry('file-a', 'rev-a', '', 'rev-old', 'm-1');
  store.enqueue({
    ...entry,
    input: {
      ...entry.input,
      revisions: entry.input.revisions.map((revision) => ({
        ...revision,
        deleted: true,
      })),
    },
  });
  const notices: SyncNotice[] = [];
  const delays: number[] = [];
  let pulls = 0;
  const ops = stubOperations({
    commit: () => Promise.resolve(staleHead('file-a')),
  });
  const outcome = await pushQueue(
    store,
    accountId,
    workspaceId,
    ops,
    testContext(notices, delays),
    () => {
      pulls += 1;
      return Promise.resolve('done');
    },
  );
  assert.equal(outcome, 'done');
  // The accepted state is read before the entry is judged.
  assert.equal(pulls, 1);
  assert.deepEqual(store.discarded, ['m-1']);
  assert.equal((await store.pending(accountId, workspaceId)).length, 0);
  assert.equal(ops.commitCalls.length, 1);
  assert.deepEqual(notices, [
    { kind: 'delete-refused', fileId: 'file-a', path: 'notes/file-a.md' },
  ]);
});

await test('a refused create is reparented on the accepted head and resent once', async () => {
  const store = new FakeStore();
  store.enqueue(queuedEntry('file-a', 'rev-a', '# A\n', null, 'm-1'));
  store.acceptedHeads.set('file-a', 'rev-from-other-device');
  const notices: SyncNotice[] = [];
  const delays: number[] = [];
  let attempts = 0;
  const ops = stubOperations({
    commit: (input) => {
      attempts += 1;
      if (attempts === 1) return Promise.resolve(staleHead('file-a'));
      assert.deepEqual(input.expectedHeads, {
        'file-a': 'rev-from-other-device',
      });
      return Promise.resolve({
        ok: true as const,
        value: accepted('m-1', ['rev-a'], '12'),
      });
    },
  });
  const outcome = await pushQueue(
    store,
    accountId,
    workspaceId,
    ops,
    testContext(notices, delays),
    () => Promise.resolve('done'),
  );
  assert.equal(outcome, 'done');
  assert.equal(ops.commitCalls.length, 2);
  assert.equal((await store.pending(accountId, workspaceId)).length, 0);
  assert.deepEqual(
    store.acks.map((ack) => ack.mutationId),
    ['m-1'],
  );
  assert.deepEqual(notices, [
    { kind: 'pushed', mutationIds: ['m-1'], fileIds: ['file-a'] },
  ]);
});

await test('a resent mutation that is refused again is parked, not resent forever', async () => {
  const store = new FakeStore();
  store.enqueue(queuedEntry('file-a', 'rev-a', '# A\n', null, 'm-1'));
  store.acceptedHeads.set('file-a', 'rev-from-other-device');
  const notices: SyncNotice[] = [];
  const delays: number[] = [];
  const ops = stubOperations({
    commit: () => Promise.resolve(staleHead('file-a')),
  });
  const outcome = await pushQueue(
    store,
    accountId,
    workspaceId,
    ops,
    testContext(notices, delays),
    () => Promise.resolve('done'),
  );
  assert.equal(outcome, 'done');
  assert.equal(ops.commitCalls.length, 2);
  assert.equal(store.queued()?.state, 'conflict');
});

await test('a refused precondition with an unreachable server defers the recovery', async () => {
  const store = new FakeStore();
  store.enqueue(queuedEntry('file-a', 'rev-a', '# A\n', null, 'm-1'));
  const notices: SyncNotice[] = [];
  const delays: number[] = [];
  const ops = stubOperations({
    commit: () => Promise.resolve(staleHead('file-a')),
  });
  const outcome = await pushQueue(
    store,
    accountId,
    workspaceId,
    ops,
    testContext(notices, delays),
    () => Promise.resolve('deferred'),
  );
  assert.equal(outcome, 'deferred');
  // The entry keeps its work: nothing is dropped and nothing is parked.
  assert.equal(store.queued()?.state, 'sending');
  assert.equal(store.discarded.length, 0);
  assert.deepEqual(notices, []);
});

await test('transport failures back off with bounded delays and then defer', async () => {
  const store = new FakeStore();
  store.enqueue(queuedEntry('file-a', 'rev-a', '# A\n', null, 'mutation-1'));
  const notices: SyncNotice[] = [];
  const delays: number[] = [];
  const ops = stubOperations({
    commit: () => Promise.reject(new Error('the network is down')),
  });
  const outcome = await pushQueue(
    store,
    accountId,
    workspaceId,
    ops,
    testContext(notices, delays),
    noPull,
  );
  assert.equal(outcome, 'deferred');
  assert.equal(ops.commitCalls.length, 4);
  assert.deepEqual(delays, [500, 1000, 2000]);
  for (const delay of delays) assert.ok(delay <= 8500);
  assert.equal(store.queued()?.state, 'sending');
});

await test('a generated transport failure stays queued and retries the frozen save', async () => {
  const store = new FakeStore();
  store.enqueue(queuedEntry('file-a', 'rev-a', '# A\n', null, 'mutation-1'));
  const notices: SyncNotice[] = [];
  const delays: number[] = [];
  let connected = false;
  const ops = stubOperations({
    commit: (input) =>
      Promise.resolve(
        connected
          ? {
              ok: true as const,
              value: accepted(input.mutationId, ['rev-a'], '11'),
            }
          : {
              ok: false as const,
              problem: { status: 0, code: 'transport_failed', fileIds: [] },
            },
      ),
  });
  const ctx = testContext(notices, delays);
  assert.equal(
    await pushQueue(store, accountId, workspaceId, ops, ctx, noPull),
    'deferred',
  );
  assert.equal(ops.commitCalls.length, 4);
  assert.deepEqual(delays, [500, 1000, 2000]);
  assert.equal(store.queued()?.state, 'sending');
  assert.equal(store.recovery.length, 0);
  const frozen = ops.commitCalls[0];
  connected = true;
  assert.equal(
    await pushQueue(store, accountId, workspaceId, ops, ctx, noPull),
    'done',
  );
  assert.equal(store.queued(), null);
  assert.ok(ops.commitCalls.every((input) => input === frozen));
});

await test('backoff delays grow exponentially within the cap', async () => {
  assert.equal(
    backoffDelay(0, () => 0),
    500,
  );
  assert.equal(
    backoffDelay(1, () => 0),
    1000,
  );
  assert.equal(
    backoffDelay(2, () => 0),
    2000,
  );
  assert.equal(
    backoffDelay(10, () => 0),
    8000,
  );
  assert.equal(
    backoffDelay(0, () => 0.999),
    999,
  );
  assert.ok(backoffDelay(3, () => 0.5) <= 8500);
});

await test('a snapshot past the download limit of the month fails at once with its code', async () => {
  // The limit holds until the next month, so a try again in the same run only
  // waits, and the interface names the cause.
  const store = new FakeStore();
  const notices: SyncNotice[] = [];
  const delays: number[] = [];
  let starts = 0;
  const ops = stubOperations({
    start: () => {
      starts += 1;
      return Promise.resolve({
        ok: false as const,
        problem: { status: 429, code: downloadLimitCode, fileIds: [] },
      });
    },
  });
  await assert.rejects(
    pullNew(store, accountId, workspaceId, ops, testContext(notices, delays)),
    (error: unknown) =>
      error instanceof SyncFailedError && error.code === downloadLimitCode,
  );
  assert.equal(starts, 1);
  assert.deepEqual(delays, []);
});

await test('the first pull stages, fetches, and activates a snapshot', async () => {
  const store = new FakeStore();
  const notices: SyncNotice[] = [];
  const delays: number[] = [];
  const ops = stubOperations({
    start: () =>
      Promise.resolve({
        ok: true as const,
        value: { token: 'token-1', cursor: '100', itemCount: 1 },
      }),
    page: (token, position) => {
      assert.equal(token, 'token-1');
      assert.equal(position, 0);
      return Promise.resolve({
        ok: true as const,
        value: {
          token: 'token-1',
          cursor: '100',
          items: [
            {
              fileId: 'file-a',
              revisionId: 'rev-a',
              path: 'notes/a.md',
              fileKind: 'note' as const,
              deleted: false,
            },
          ],
          nextPosition: null,
        },
      });
    },
    revision: (revisionId) => {
      assert.equal(revisionId, 'rev-a');
      return Promise.resolve({
        ok: true as const,
        value: {
          fileId: 'file-a',
          revisionId: 'rev-a',
          path: 'notes/a.md',
          fileKind: 'note' as const,
          deleted: false,
          digest: 'digest-a',
          text: '# A\n',
          // The snapshot carries the whole document of the note, which the
          // device stores as it is.
          document: 'AAEC',
          epoch: 1,
          serverTime: '2026-09-06T10:00:00.000Z',
        },
      });
    },
    changes: (cursor) => {
      assert.equal(cursor, '100');
      return Promise.resolve({
        ok: true as const,
        value: { changes: [], nextCursor: '100' },
      });
    },
  });
  const outcome = await pullNew(
    store,
    accountId,
    workspaceId,
    ops,
    testContext(notices, delays),
  );
  assert.equal(outcome, 'done');
  assert.equal(await store.readCursor(accountId, workspaceId), '100');
  assert.equal(store.staged.get('token-1')?.state, 'active');
  assert.deepEqual(notices, [{ kind: 'snapshot-activated', count: 1 }]);
});

await test('an expired cursor restarts from a fresh snapshot and keeps the queue', async () => {
  const store = new FakeStore();
  store.cursors.set(`${accountId}/${workspaceId}`, '0');
  store.enqueue(queuedEntry('file-a', 'rev-a', '# A\n', null, 'mutation-1'));
  const notices: SyncNotice[] = [];
  const delays: number[] = [];
  let starts = 0;
  const ops = stubOperations({
    changes: (cursor) => {
      if (cursor === '0')
        return Promise.resolve({
          ok: false as const,
          problem: { status: 410, code: 'snapshot_required', fileIds: [] },
        });
      return Promise.resolve({
        ok: true as const,
        value: { changes: [], nextCursor: cursor },
      });
    },
    start: () => {
      starts += 1;
      return Promise.resolve({
        ok: true as const,
        value: { token: `token-${String(starts)}`, cursor: '50', itemCount: 0 },
      });
    },
    page: (token) =>
      Promise.resolve({
        ok: true as const,
        value: { token, cursor: '50', items: [], nextPosition: null },
      }),
  });
  const outcome = await pullNew(
    store,
    accountId,
    workspaceId,
    ops,
    testContext(notices, delays),
  );
  assert.equal(outcome, 'done');
  assert.equal(starts, 1);
  assert.equal(await store.readCursor(accountId, workspaceId), '50');
  assert.deepEqual(
    notices.filter((notice) => notice.kind === 'snapshot-restart').length,
    1,
  );
  assert.equal(store.queued()?.input.mutationId, 'mutation-1');
});

await test('accepted work that does not fit the document reads a snapshot', async () => {
  // The feed states only the work. A device whose document cannot take it
  // must read a snapshot, which carries the whole document, rather than fail
  // on every cycle while the note shows stale text.
  const store = new FakeStore();
  store.cursors.set(`${accountId}/${workspaceId}`, '3');
  store.applyFailure = new LocalStorageError(
    'stale',
    'the accepted work does not fit this document: missing-dependency',
  );
  const notices: SyncNotice[] = [];
  const delays: number[] = [];
  let starts = 0;
  const ops = stubOperations({
    changes: (cursor) =>
      Promise.resolve({
        ok: true as const,
        value: { changes: [], nextCursor: cursor === '3' ? '4' : cursor },
      }),
    start: () => {
      starts += 1;
      return Promise.resolve({
        ok: true as const,
        value: { token: 'token-gap', cursor: '9', itemCount: 0 },
      });
    },
    page: (token) =>
      Promise.resolve({
        ok: true as const,
        value: { token, cursor: '9', items: [], nextPosition: null },
      }),
  });
  const outcome = await pullNew(
    store,
    accountId,
    workspaceId,
    ops,
    testContext(notices, delays),
  );
  assert.equal(outcome, 'done');
  assert.equal(starts, 1);
  assert.deepEqual(
    notices.filter((notice) => notice.kind === 'snapshot-restart'),
    [{ kind: 'snapshot-restart', reason: 'document-gap' }],
  );
});

for (const [name, fits] of [
  ['the page applies without the states', true],
  ['work that does not fit names the limit', false],
] as const)
  await test(`a gap past the download limit of the month: ${name}`, async () => {
    const store = new FakeStore();
    store.cursors.set(`${accountId}/${workspaceId}`, '3');
    const apply = store.applyRemoteChanges.bind(store);
    store.applyRemoteChanges = (account, workspace, changes, ...rest) =>
      !fits || changes.some(({ file }) => file?.document?.stateVector != null)
        ? Promise.reject(new LocalStorageError('stale', 'a gap'))
        : apply(account, workspace, changes, ...rest);
    const change = (fileId: string) => ({
      file: {
        fileId,
        revisionId: `rev-${fileId}`,
        path: `${fileId}.md`,
        fileKind: 'note' as const,
        deleted: false,
        digest: 'digest',
        text: null,
        document: {
          kind: 'update' as const,
          bytes: new Uint8Array([1]),
          epoch: 1,
          stateVector: new Uint8Array([2]),
        },
      },
      purgedFileId: null,
    });
    let starts = 0;
    const ops = stubOperations({
      changes: (cursor) =>
        Promise.resolve({
          ok: true as const,
          value:
            cursor === '3'
              ? { changes: [change('gap'), change('other')], nextCursor: '4' }
              : { changes: [], nextCursor: cursor },
        }),
      start: () => {
        starts += 1;
        return Promise.resolve({
          ok: false as const,
          problem: { status: 429, code: downloadLimitCode, fileIds: [] },
        });
      },
    });
    const pull = pullNew(
      store,
      accountId,
      workspaceId,
      ops,
      testContext([], []),
    );
    if (fits) assert.equal(await pull, 'done');
    else
      await assert.rejects(
        pull,
        (error: unknown) =>
          error instanceof SyncFailedError && error.code === downloadLimitCode,
      );
    assert.equal(starts, 1);
    assert.equal(
      await store.readCursor(accountId, workspaceId),
      fits ? '4' : '3',
    );
    assert.deepEqual(
      store.applied.flatMap(({ changes }) =>
        changes.map(({ file }) => file?.fileId),
      ),
      fits ? ['gap', 'other'] : [],
    );
  });

await test('a second gap in one pass rests and does not end the run', async () => {
  const store = new FakeStore();
  store.cursors.set(`${accountId}/${workspaceId}`, '3');
  store.applyRemoteChanges = () =>
    Promise.reject(new LocalStorageError('stale', 'missing-dependency'));
  const ops = stubOperations({
    changes: (cursor) =>
      Promise.resolve({
        ok: true as const,
        value: { changes: [], nextCursor: cursor },
      }),
    start: () =>
      Promise.resolve({
        ok: true as const,
        value: { token: 'token-gap', cursor: '9', itemCount: 0 },
      }),
    page: (token) =>
      Promise.resolve({
        ok: true as const,
        value: { token, cursor: '9', items: [], nextPosition: null },
      }),
  });
  const outcome = await pullNew(
    store,
    accountId,
    workspaceId,
    ops,
    testContext([], []),
  );
  assert.equal(outcome, 'deferred');
  assert.equal(await store.readCursor(accountId, workspaceId), '9');
});

/** The requests of a snapshot of one note at cursor 9. */
function oneNoteSnapshot(starts: string[]) {
  return stubOperations({
    changes: (cursor) =>
      Promise.resolve({
        ok: true as const,
        value: { changes: [], nextCursor: cursor },
      }),
    start: () => {
      starts.push('start');
      return Promise.resolve({
        ok: true as const,
        value: {
          token: `token-${String(starts.length)}`,
          cursor: '9',
          itemCount: 1,
        },
      });
    },
    page: (token) =>
      Promise.resolve({
        ok: true as const,
        value: {
          token,
          cursor: '9',
          items: [
            {
              fileId: 'file-a',
              revisionId: 'rev-a',
              path: 'a.md',
              fileKind: 'note' as const,
              deleted: false,
            },
          ],
          nextPosition: null,
        },
      }),
    revision: () =>
      Promise.resolve({
        ok: true as const,
        value: {
          fileId: 'file-a',
          revisionId: 'rev-a',
          path: 'a.md',
          fileKind: 'note' as const,
          deleted: false,
          digest: 'digest-a',
          text: '# A\n',
          document: 'AAEC',
          epoch: 1,
          serverTime: '2026-09-06T10:00:00.000Z',
        },
      }),
  });
}

await test('a snapshot that the store refuses is read again in full', async () => {
  const store = new FakeStore();
  const activate = store.activateSnapshot.bind(store);
  store.activateSnapshot = (token) =>
    store.servedCounts.length === 1
      ? Promise.reject(new LocalStorageError('aborted', 'incomplete'))
      : activate(token);
  const starts: string[] = [];
  const outcome = await pullNew(
    store,
    accountId,
    workspaceId,
    oneNoteSnapshot(starts),
    testContext([], []),
  );
  assert.equal(outcome, 'done');
  assert.deepEqual(store.servedCounts, [1, 0]);
});

await test('a refused snapshot goes on from the cursor that another engine stored', async () => {
  const store = new FakeStore();
  store.activateSnapshot = () => {
    store.cursors.set(`${accountId}/${workspaceId}`, '20');
    return Promise.reject(new LocalStorageError('aborted', 'a later state'));
  };
  const starts: string[] = [];
  const outcome = await pullNew(
    store,
    accountId,
    workspaceId,
    oneNoteSnapshot(starts),
    testContext([], []),
  );
  assert.equal(outcome, 'done');
  assert.equal(starts.length, 1);
  assert.equal(await store.readCursor(accountId, workspaceId), '20');
});

await test('a snapshot that started before a later cursor is refused at its staging', async () => {
  const store = new FakeStore();
  const key = `${accountId}/${workspaceId}`;
  const starts: string[] = [];
  const asked: string[] = [];
  const ops = oneNoteSnapshot(starts);
  const outcome = await pullNew(
    store,
    accountId,
    workspaceId,
    {
      ...ops,
      page: (...args) => {
        store.cursors.set(key, '20');
        return ops.page(...args);
      },
      changes: (cursor, signal, limit) => {
        asked.push(cursor);
        return ops.changes(cursor, signal, limit);
      },
    },
    testContext([], []),
  );
  assert.equal(outcome, 'done');
  assert.equal(starts.length, 1);
  assert.equal(store.staged.size, 0);
  assert.deepEqual(asked, ['20']);
  assert.equal(store.cursors.get(key), '20');
});

await test('a restored server with a lower cursor gives its snapshot to the device', async () => {
  const store = new FakeStore();
  const key = `${accountId}/${workspaceId}`;
  store.cursors.set(key, '900');
  const starts: string[] = [];
  const ops = oneNoteSnapshot(starts);
  const outcome = await pullNew(
    store,
    accountId,
    workspaceId,
    {
      ...ops,
      changes: (cursor, signal, limit) =>
        cursor === '900'
          ? Promise.resolve({
              ok: false as const,
              problem: { status: 410, code: 'cursor_expired', fileIds: [] },
            })
          : ops.changes(cursor, signal, limit),
    },
    testContext([], []),
  );
  assert.equal(outcome, 'done');
  assert.equal(starts.length, 1);
  assert.equal(store.cursors.get(key), '9');
});

await test('an old page stops where another engine moved the cursor', async () => {
  const store = new FakeStore();
  const key = `${accountId}/${workspaceId}`;
  store.cursors.set(key, '3');
  const apply = store.applyRemoteChanges.bind(store);
  store.applyRemoteChanges = async (...args) => {
    const written = await apply(...args);
    if (store.cursors.get(key) === '103') store.cursors.set(key, '400');
    return written;
  };
  const asked: string[] = [];
  const notices: SyncNotice[] = [];
  const read = await pullPages(
    store,
    accountId,
    workspaceId,
    stubOperations({
      changes: (cursor) => {
        asked.push(cursor);
        return Promise.resolve({
          ok: true as const,
          value:
            cursor === '3'
              ? {
                  changes: Array.from({ length: 250 }, (_, index) => ({
                    file: null,
                    purgedFileId: `file-${String(index)}`,
                    cursor: String(index + 4),
                  })),
                  nextCursor: '253',
                }
              : { changes: [], nextCursor: cursor },
        });
      },
    }),
    testContext(notices, []),
  );
  assert.deepEqual(read, { outcome: 'done', more: false });
  assert.deepEqual(asked, ['3', '400']);
  assert.deepEqual(
    store.applied.map((part) => part.nextCursor),
    ['103', '400'],
  );
  assert.deepEqual(notices, [{ kind: 'changes-applied', count: 100 }]);
});

await test('a moved save that the server accepted settles without a send', async () => {
  // Release 0.4 froze the digest and sent the save, then lost the answer
  // before the upgrade. Accepted work is never sent again.
  const store = new FakeStore();
  store.cursors.set(`${accountId}/${workspaceId}`, '3');
  store.legacy = [
    { mutationId: 'mutation-sent', state: 'sending', digest: 'digest-0-4' },
    { mutationId: 'mutation-lost', state: 'sending', digest: 'digest-lost' },
  ];
  const asked: string[] = [];
  const ops = stubOperations({
    mutationReceipt: (mutationId, digest) => {
      asked.push(`${mutationId}:${digest}`);
      return Promise.resolve({
        ok: true as const,
        value:
          mutationId === 'mutation-sent'
            ? {
                status: 'accepted' as const,
                accepted: accepted('mutation-sent', ['rev-sent'], '12'),
              }
            : { status: 'absent' as const, accepted: null },
      });
    },
  });
  const outcome = await pushQueue(
    store,
    accountId,
    workspaceId,
    ops,
    testContext([], []),
    noPull,
  );
  assert.equal(outcome, 'done');
  assert.deepEqual(asked, [
    'mutation-sent:digest-0-4',
    'mutation-lost:digest-lost',
  ]);
  assert.deepEqual(store.settled, [
    {
      mutationId: 'mutation-sent',
      receipt: {
        kind: 'accepted',
        result: accepted('mutation-sent', ['rev-sent'], '12'),
      },
    },
    { mutationId: 'mutation-lost', receipt: { kind: 'absent' } },
  ]);
  assert.equal(ops.commitCalls.length, 0);
});

await test('nothing is sent while earlier work waits for placement', async () => {
  // A save made after the upgrade can build on a moved save, so the queue
  // holds every send until the moved work is placed.
  const store = new FakeStore();
  store.cursors.set(`${accountId}/${workspaceId}`, '3');
  store.legacy = [
    { mutationId: 'mutation-old', state: 'pending', digest: null },
  ];
  store.waitingWork = 1;
  store.enqueue(queuedEntry('file-a', 'rev-a', '# A\n', null, 'mutation-new'));
  const ops = stubOperations({});
  const outcome = await pushQueue(
    store,
    accountId,
    workspaceId,
    ops,
    testContext([], []),
    noPull,
  );
  assert.equal(outcome, 'done');
  assert.equal(ops.commitCalls.length, 0);
  assert.equal(store.queued()?.input.mutationId, 'mutation-new');
});

await test('moved work reads the server before it is placed', async () => {
  // The upgrade removed every cursor, so the documents that placement needs
  // arrive only with the next snapshot.
  const store = new FakeStore();
  store.legacy = [
    { mutationId: 'mutation-old', state: 'pending', digest: null },
  ];
  store.waitingWork = 1;
  let pulls = 0;
  const outcome = await pushQueue(
    store,
    accountId,
    workspaceId,
    stubOperations({}),
    testContext([], []),
    () => {
      pulls += 1;
      return Promise.resolve('deferred');
    },
  );
  assert.equal(outcome, 'deferred');
  assert.equal(pulls, 1);
});

await test('moved work that needs no document is placed without the server', async () => {
  // A note that only this device holds needs nothing from the server, so it
  // is placed even when the pull cannot run.
  const store = new FakeStore();
  store.legacy = [
    { mutationId: 'mutation-new-note', state: 'pending', digest: null },
  ];
  let pulls = 0;
  const outcome = await pushQueue(
    store,
    accountId,
    workspaceId,
    stubOperations({}),
    testContext([], []),
    () => {
      pulls += 1;
      return Promise.resolve('deferred');
    },
  );
  assert.equal(outcome, 'done');
  assert.equal(pulls, 0);
});

await test('a purge in one change page supersedes its missing deletion revision', async () => {
  const store = new FakeStore();
  store.cursors.set(`${accountId}/${workspaceId}`, '3');
  const notices: SyncNotice[] = [];
  const delays: number[] = [];
  let revisionReads = 0;
  const ops = stubOperations({
    changes: (cursor) => {
      assert.equal(cursor, '3');
      return Promise.resolve({
        ok: true as const,
        value: {
          changes: [
            {
              file: {
                fileId: 'file-a',
                revisionId: 'rev-deleted',
                path: 'notes/file-a.md',
                fileKind: 'note' as const,
                deleted: true,
                digest: 'digest-deleted',
                document: null,
                text: null,
              },
              purgedFileId: null,
            },
            { file: null, purgedFileId: 'file-a' },
          ],
          nextCursor: '5',
        },
      });
    },
    revision: () => {
      revisionReads += 1;
      return Promise.resolve({
        ok: false as const,
        problem: { status: 410, code: 'purged', fileIds: ['file-a'] },
      });
    },
  });

  const outcome = await pullNew(
    store,
    accountId,
    workspaceId,
    ops,
    testContext(notices, delays),
  );

  assert.equal(outcome, 'done');
  assert.equal(revisionReads, 0);
  assert.deepEqual(store.applied, [
    {
      changes: [{ file: null, purgedFileId: 'file-a' }],
      nextCursor: '5',
    },
  ]);
  assert.deepEqual(notices, [{ kind: 'changes-applied', count: 1 }]);
});

await test('a purged revision mid-download restarts the snapshot once', async () => {
  const store = new FakeStore();
  const notices: SyncNotice[] = [];
  const delays: number[] = [];
  let starts = 0;
  const ops = stubOperations({
    start: () => {
      starts += 1;
      return Promise.resolve({
        ok: true as const,
        value: { token: `token-${String(starts)}`, cursor: '60', itemCount: 1 },
      });
    },
    page: (token) =>
      Promise.resolve({
        ok: true as const,
        value: {
          token,
          cursor: '60',
          items: [
            {
              fileId: 'file-a',
              revisionId: token === 'token-1' ? 'rev-gone' : 'rev-a',
              path: 'notes/a.md',
              fileKind: 'note' as const,
              deleted: false,
            },
          ],
          nextPosition: null,
        },
      }),
    revision: (revisionId) => {
      if (revisionId === 'rev-gone')
        return Promise.resolve({
          ok: false as const,
          problem: { status: 410, code: 'purged', fileIds: ['file-a'] },
        });
      return Promise.resolve({
        ok: true as const,
        value: {
          fileId: 'file-a',
          revisionId: 'rev-a',
          path: 'notes/a.md',
          fileKind: 'note' as const,
          deleted: false,
          digest: 'digest-a',
          text: '# A\n',
          document: 'AAEC',
          epoch: 1,
          serverTime: '2026-09-06T10:00:00.000Z',
        },
      });
    },
    changes: (cursor) =>
      Promise.resolve({
        ok: true as const,
        value: { changes: [], nextCursor: cursor },
      }),
  });
  const outcome = await pullNew(
    store,
    accountId,
    workspaceId,
    ops,
    testContext(notices, delays),
  );
  assert.equal(outcome, 'done');
  assert.equal(starts, 2);
  assert.equal(await store.readCursor(accountId, workspaceId), '60');
  assert.equal(store.staged.get('token-2')?.state, 'active');
});

await test('a follower takes over and syncs after the leader closes', async () => {
  const store = new FakeStore();
  store.cursors.set(`${accountId}/${workspaceId}`, '10');
  const first: SyncNotice[] = [];
  const second: SyncNotice[] = [];
  const firstOps = stubOperations({
    changes: (cursor) =>
      Promise.resolve({
        ok: true as const,
        value: { changes: [], nextCursor: cursor },
      }),
  });
  const firstEngine = createSyncEngine(store, accountId, workspaceId, {
    ownerId: 'owner-first',
    operations: firstOps,
    announce: (notice) => {
      first.push(notice);
    },
    pollIntervalMs: 5,
    leaseTtlMs: 60_000,
    random: () => 0,
    sleep: (ms, signal) =>
      new Promise<void>((resolve, reject) => {
        if (signal.aborted) {
          reject(new DOMException('stopped', 'AbortError'));
          return;
        }
        setTimeout(resolve, ms);
      }),
  });
  const firstController = new AbortController();
  const firstRunning = firstEngine.run(firstController.signal);
  await waitFor(() => store.lease?.ownerId === 'owner-first');
  const followerOps = stubOperations({
    commit: (input) =>
      Promise.resolve({
        ok: true as const,
        value: accepted(input.mutationId, ['rev-a'], '11'),
      }),
    changes: (cursor) =>
      Promise.resolve({
        ok: true as const,
        value: { changes: [], nextCursor: cursor },
      }),
  });
  const secondEngine = createSyncEngine(store, accountId, workspaceId, {
    ownerId: 'owner-second',
    operations: followerOps,
    announce: (notice) => {
      second.push(notice);
    },
    pollIntervalMs: 5,
    leaseTtlMs: 60_000,
    random: () => 0,
  });
  const secondController = new AbortController();
  const secondRunning = secondEngine.run(secondController.signal);
  await waitFor(() => second.some((notice) => notice.kind === 'lease-held'));
  firstController.abort();
  await firstRunning;
  await waitFor(() => store.lease?.ownerId === 'owner-second');
  store.enqueue(queuedEntry('file-a', 'rev-a', '# A\n', null, 'mutation-1'));
  secondEngine.requestSync();
  await waitFor(() => store.acks.length === 1);
  secondController.abort();
  await secondRunning;
  assert.equal(store.lease, null);
  assert.equal(followerOps.commitCalls.length, 1);
});

await test('an explicit request wakes the engine before its safety interval', async () => {
  const store = new FakeStore();
  store.cursors.set(`${accountId}/${workspaceId}`, '20');
  let pulls = 0;
  const ops = stubOperations({
    changes: (cursor) => {
      pulls += 1;
      return Promise.resolve({
        ok: true as const,
        value: { changes: [], nextCursor: cursor },
      });
    },
  });
  const engine = createSyncEngine(store, accountId, workspaceId, {
    ownerId: 'owner-wake',
    operations: ops,
    pollIntervalMs: 60_000,
    leaseTtlMs: 120_000,
    sleep: () => new Promise<void>(() => {}),
  });
  const controller = new AbortController();
  const running = engine.run(controller.signal);
  await waitFor(() => pulls === 1);
  engine.requestSync();
  await waitFor(() => pulls === 2);
  controller.abort();
  engine.stop();
  await running;
  assert.equal(pulls, 2);
});

await test('many requests in one cycle ask for one more pass', async () => {
  const store = new FakeStore();
  store.cursors.set(`${accountId}/${workspaceId}`, '20');
  let pulls = 0;
  let resume: (() => void) | null = null;
  const ops = stubOperations({
    changes: async (cursor) => {
      pulls += 1;
      await new Promise<void>((resolve) => {
        resume = resolve;
      });
      return { ok: true as const, value: { changes: [], nextCursor: cursor } };
    },
  });
  /** Lets the pass that waits on the server finish. */
  async function finishPass(): Promise<void> {
    await waitFor(() => resume !== null);
    const go = resume;
    resume = null;
    if (go === null) throw new Error('The pass held no resume function.');
    go();
  }
  const engine = createSyncEngine(store, accountId, workspaceId, {
    ownerId: 'owner-coalesce',
    operations: ops,
    pollIntervalMs: 60_000,
    leaseTtlMs: 120_000,
    // A safety interval that never ends, so only a request starts a pass.
    // It still stops with the run, which lets the engine close at the end.
    sleep: (_ms, signal) =>
      new Promise<void>((_resolve, reject) => {
        const stop = (): void => {
          reject(new DOMException('The sync run stopped.', 'AbortError'));
        };
        if (signal.aborted) stop();
        else signal.addEventListener('abort', stop, { once: true });
      }),
  });
  const controller = new AbortController();
  const running = engine.run(controller.signal);

  // The first pass is in flight. Three requests arrive while it runs, which
  // is what a person who moves between windows quickly produces.
  await waitFor(() => pulls === 1);
  engine.requestSync();
  engine.requestSync();
  engine.requestSync();
  await finishPass();

  // The three requests name one more pass between them, not one pass each.
  await waitFor(() => pulls === 2);
  await finishPass();

  // The safety interval never ends in this test, so only a request can start
  // another pass. One does, which proves the engine rests after the second
  // pass and that the count above is the whole answer.
  engine.requestSync();
  await waitFor(() => pulls === 3);
  await finishPass();
  assert.equal(pulls, 3);

  controller.abort();
  engine.stop();
  await running;
});

await test('an expired session pauses the run without sending anything', async () => {
  const store = new FakeStore();
  store.enqueue(queuedEntry('file-a', 'rev-a', '# A\n', null, 'mutation-1'));
  const notices: SyncNotice[] = [];
  const ops = stubOperations({
    verifySession: () =>
      Promise.resolve({
        ok: false as const,
        problem: { status: 401, code: 'unauthorized', fileIds: [] },
      }),
    commit: () => Promise.reject(new Error('nothing may be sent paused')),
  });
  const engine = createSyncEngine(store, accountId, workspaceId, {
    ownerId: 'owner-1',
    operations: ops,
    announce: (notice) => {
      notices.push(notice);
    },
    pollIntervalMs: 5,
    leaseTtlMs: 60_000,
    random: () => 0,
  });
  const controller = new AbortController();
  const running = engine.run(controller.signal);
  await waitFor(() => notices.some((notice) => notice.kind === 'paused'));
  assert.equal(ops.commitCalls.length, 0);
  assert.equal(store.queued()?.state, 'pending');
  controller.abort();
  await running;
  assert.equal(store.lease, null);
});

await test('a session of another account pauses the run and keeps the queue', async () => {
  const store = new FakeStore();
  store.enqueue(queuedEntry('file-a', 'rev-a', '# A\n', null, 'mutation-1'));
  const notices: SyncNotice[] = [];
  let checks = 0;
  const ops = stubOperations({
    // The cookie of the browser names the other account for three checks,
    // then the first account signs in again.
    verifySession: () => {
      checks += 1;
      return Promise.resolve({
        ok: true as const,
        value: { accountId: checks <= 3 ? 'account-2' : accountId },
      });
    },
    commit: (input) =>
      Promise.resolve(
        checks <= 3
          ? {
              ok: false as const,
              problem: { status: 403, code: 'forbidden', fileIds: [] },
            }
          : {
              ok: true as const,
              value: accepted(input.mutationId, ['rev-a'], 'cursor-1'),
            },
      ),
  });
  const engine = createSyncEngine(store, accountId, workspaceId, {
    ownerId: 'owner-1',
    operations: ops,
    announce: (notice) => {
      notices.push(notice);
    },
    pollIntervalMs: 5,
    leaseTtlMs: 60_000,
    random: () => 0,
  });
  const controller = new AbortController();
  const running = engine.run(controller.signal);
  await waitFor(() => notices.some((notice) => notice.kind === 'pushed'));
  controller.abort();
  await running;
  // Nothing went up with the cookie of the other account, the work stayed in
  // the queue and out of recovery, and the person read one cause.
  assert.equal(ops.commitCalls.length, 1);
  assert.equal(store.recovery.length, 0);
  assert.deepEqual(
    notices.filter(
      (notice) => notice.kind === 'paused' || notice.kind === 'access-lost',
    ),
    [{ kind: 'paused', reason: 'other-account' }],
  );
  assert.ok(notices.some((notice) => notice.kind === 'resumed'));
  assert.equal(store.acks.length, 1);
});

await test('a session that returns after a pause resumes and loses no access', async () => {
  const store = new FakeStore();
  const notices: SyncNotice[] = [];
  let checks = 0;
  const ops = stubOperations({
    verifySession: () => {
      checks += 1;
      return Promise.resolve(
        checks === 1
          ? {
              ok: false as const,
              problem: { status: 401, code: 'unauthorized', fileIds: [] },
            }
          : { ok: true as const, value: { accountId } },
      );
    },
    start: () =>
      Promise.resolve({
        ok: true as const,
        value: { token: 'token-1', cursor: 'cursor-1', itemCount: 0 },
      }),
    page: () =>
      Promise.resolve({
        ok: true as const,
        value: {
          token: 'token-1',
          cursor: 'cursor-1',
          items: [],
          nextPosition: null,
        },
      }),
    changes: () =>
      Promise.resolve({
        ok: true as const,
        value: { changes: [], nextCursor: 'cursor-1' },
      }),
  });
  const engine = createSyncEngine(store, accountId, workspaceId, {
    ownerId: 'owner-1',
    operations: ops,
    announce: (notice) => {
      notices.push(notice);
    },
    pollIntervalMs: 5,
    leaseTtlMs: 60_000,
    random: () => 0,
  });
  const controller = new AbortController();
  const running = engine.run(controller.signal);
  await waitFor(() => checks >= 3);
  controller.abort();
  await running;
  assert.deepEqual(
    notices
      .filter(
        (notice) =>
          notice.kind === 'paused' ||
          notice.kind === 'access-lost' ||
          notice.kind === 'resumed',
      )
      .map((notice) => notice.kind),
    ['paused', 'resumed'],
  );
});

await test('a missing consent pauses the run until the person accepts', async () => {
  const store = new FakeStore();
  store.enqueue(queuedEntry('file-a', 'rev-a', '# A\n', null, 'mutation-1'));
  const notices: SyncNotice[] = [];
  let checks = 0;
  let commitsBeforeConsent = 0;
  const ops = stubOperations({
    verifySession: () => {
      checks += 1;
      return Promise.resolve({
        ok: true as const,
        value: { accountId, consentRequired: checks <= 3 },
      });
    },
    commit: (input) => {
      if (checks <= 3) commitsBeforeConsent += 1;
      return Promise.resolve({
        ok: true as const,
        value: accepted(input.mutationId, ['rev-a'], 'cursor-1'),
      });
    },
  });
  const engine = createSyncEngine(store, accountId, workspaceId, {
    ownerId: 'owner-1',
    operations: ops,
    announce: (notice) => {
      notices.push(notice);
    },
    pollIntervalMs: 5,
    // A healthy stream makes the rest long, and a pause does not wait for it.
    interval: () => 60_000,
    leaseTtlMs: 60_000,
    random: () => 0,
  });
  const controller = new AbortController();
  const running = engine.run(controller.signal);
  await waitFor(() => notices.some((notice) => notice.kind === 'pushed'));
  controller.abort();
  await running;
  assert.equal(commitsBeforeConsent, 0);
  assert.equal(store.recovery.length, 0);
  assert.equal(store.acks.length, 1);
  // Each pass says it again, so a screen that read no account asks again.
  assert.deepEqual(
    notices.filter(
      (notice) =>
        notice.kind === 'paused' ||
        notice.kind === 'access-lost' ||
        notice.kind === 'resumed',
    ),
    [
      { kind: 'paused', reason: 'consent' },
      { kind: 'paused', reason: 'consent' },
      { kind: 'paused', reason: 'consent' },
      { kind: 'resumed' },
    ],
  );
});

await test('a refusal after new legal documents names the consent and keeps the save', async () => {
  const store = new FakeStore();
  store.enqueue(queuedEntry('file-a', 'rev-a', '# A\n', null, 'mutation-1'));
  const notices: SyncNotice[] = [];
  let checks = 0;
  const ops = stubOperations({
    // The documents change between the check and the send.
    verifySession: () => {
      checks += 1;
      return Promise.resolve({
        ok: true as const,
        value: { accountId, consentRequired: checks > 1 },
      });
    },
    commit: () =>
      Promise.resolve({
        ok: false as const,
        problem: { status: 403, code: 'consent_required', fileIds: [] },
      }),
  });
  const engine = createSyncEngine(store, accountId, workspaceId, {
    ownerId: 'owner-1',
    operations: ops,
    announce: (notice) => {
      notices.push(notice);
    },
    pollIntervalMs: 5,
    // A live notice stream gives a long rest, and the consent does not wait
    // for it.
    interval: () => 60_000,
    leaseTtlMs: 60_000,
    random: () => 0,
  });
  const controller = new AbortController();
  const running = engine.run(controller.signal);
  await waitFor(() => checks >= 4);
  controller.abort();
  await running;
  assert.equal(ops.commitCalls.length, 1);
  assert.equal(store.queued()?.state, 'sending');
  assert.equal(store.recovery.length, 0);
  assert.equal(
    notices.some((notice) => notice.kind === 'access-lost'),
    false,
  );
  assert.ok(
    notices.some(
      (notice) => notice.kind === 'paused' && notice.reason === 'consent',
    ),
  );
});

await test('a refused pull after new legal documents asks for the consent again soon', async () => {
  const notices: SyncNotice[] = [];
  let checks = 0;
  const ops = stubOperations({
    verifySession: () => {
      checks += 1;
      return Promise.resolve({
        ok: true as const,
        value: { accountId, consentRequired: checks > 1 },
      });
    },
    start: () =>
      Promise.resolve({
        ok: false as const,
        problem: { status: 403, code: 'consent_required', fileIds: [] },
      }),
  });
  const engine = createSyncEngine(new FakeStore(), accountId, workspaceId, {
    ownerId: 'owner-1',
    operations: ops,
    announce: (notice) => {
      notices.push(notice);
    },
    pollIntervalMs: 5,
    interval: () => 60_000,
    leaseTtlMs: 60_000,
    random: () => 0,
  });
  const controller = new AbortController();
  const running = engine.run(controller.signal);
  await waitFor(() => checks >= 4);
  controller.abort();
  await running;
  assert.ok(
    notices.some(
      (notice) => notice.kind === 'paused' && notice.reason === 'consent',
    ),
  );
});

await test('a refusal after another account signs in names that account', async () => {
  const store = new FakeStore();
  store.enqueue(queuedEntry('file-a', 'rev-a', '# A\n', null, 'mutation-1'));
  const notices: SyncNotice[] = [];
  let checks = 0;
  const ops = stubOperations({
    // The run checks before its first send, and that check passes. The other
    // account signs in before the send, so the send is refused and every
    // later check names the other account.
    verifySession: () => {
      checks += 1;
      return Promise.resolve({
        ok: true as const,
        value: { accountId: checks <= 1 ? accountId : 'account-2' },
      });
    },
    commit: () =>
      Promise.resolve({
        ok: false as const,
        problem: { status: 403, code: 'forbidden', fileIds: [] },
      }),
  });
  const engine = createSyncEngine(store, accountId, workspaceId, {
    ownerId: 'owner-1',
    operations: ops,
    announce: (notice) => {
      notices.push(notice);
    },
    pollIntervalMs: 5,
    leaseTtlMs: 60_000,
    random: () => 0,
  });
  const controller = new AbortController();
  const running = engine.run(controller.signal);
  await waitFor(() => checks >= 4);
  controller.abort();
  await running;
  assert.equal(ops.commitCalls.length, 1);
  assert.equal(store.queued()?.state, 'sending');
  assert.equal(store.recovery.length, 0);
  assert.deepEqual(
    notices.filter(
      (notice) => notice.kind === 'paused' || notice.kind === 'access-lost',
    ),
    [{ kind: 'paused', reason: 'other-account' }],
  );
});

await test('a server with a later protocol gets no push and no pull', async () => {
  // A cached client must not send a format that the server no longer reads, and
  // it must not read a feed it cannot apply.
  const store = new FakeStore();
  store.enqueue(queuedEntry('file-a', 'rev-a', '# A\n', null, 'mutation-1'));
  const notices: SyncNotice[] = [];
  let reads = 0;
  const ops = stubOperations({
    syncProtocol: () => {
      reads += 1;
      return Promise.resolve({
        ok: true as const,
        value: { versions: [syncProtocolVersion + 1] },
      });
    },
    commit: () => Promise.reject(new Error('nothing may be sent')),
    start: () => Promise.reject(new Error('nothing may be pulled')),
  });
  const engine = createSyncEngine(store, accountId, workspaceId, {
    ownerId: 'owner-1',
    operations: ops,
    announce: (notice) => {
      notices.push(notice);
    },
    pollIntervalMs: 5,
    leaseTtlMs: 60_000,
    random: () => 0,
  });
  const controller = new AbortController();
  const running = engine.run(controller.signal);
  // Three reads prove that the check repeats each cycle, and the notice list
  // below proves that the misfit is said once and not on every cycle.
  await waitFor(() => reads >= 3);
  controller.abort();
  await running;
  assert.equal(ops.commitCalls.length, 0);
  // The save waits with its frozen body, so the next send repeats it.
  assert.notEqual(store.queued(), null);
  assert.notEqual(store.queued()?.state, 'conflict');
  assert.equal(store.recovery.length, 0);
  assert.deepEqual(
    notices.filter((notice) => notice.kind === 'protocol'),
    [{ kind: 'protocol', fit: 'client-behind' }],
  );
  assert.equal(store.lease, null);
});

await test('a version 2 client keeps queued work on a server without the protocol operation', async () => {
  const store = new FakeStore();
  store.enqueue(queuedEntry('file-a', 'rev-a', '# A\n', null, 'mutation-1'));
  store.cursors.set(`${accountId}/${workspaceId}`, '0');
  const notices: SyncNotice[] = [];
  const queued = structuredClone(store.queued());
  let pulls = 0;
  const ops = stubOperations({
    syncProtocol: () =>
      Promise.resolve({
        ok: false as const,
        problem: { status: 404, code: 'route_not_found', fileIds: [] },
      }),
    commit: (input) =>
      Promise.resolve({
        ok: true as const,
        value: accepted(input.mutationId, ['rev-a'], '1'),
      }),
    changes: (cursor) => {
      pulls += 1;
      return Promise.resolve({
        ok: true as const,
        value: { changes: [], nextCursor: cursor },
      });
    },
  });
  const engine = createSyncEngine(store, accountId, workspaceId, {
    ownerId: 'owner-1',
    operations: ops,
    announce: (notice) => {
      notices.push(notice);
    },
    pollIntervalMs: 5,
    leaseTtlMs: 60_000,
    random: () => 0,
  });
  const controller = new AbortController();
  const running = engine.run(controller.signal);
  try {
    await waitFor(() => notices.some((notice) => notice.kind === 'protocol'));
  } finally {
    controller.abort();
    await running;
  }
  assert.equal(ops.commitCalls.length, 0);
  assert.equal(pulls, 0);
  assert.deepEqual(store.queued(), queued);
  assert.deepEqual(
    notices.filter((notice) => notice.kind === 'protocol'),
    [{ kind: 'protocol', fit: 'server-behind' }],
  );
});

await test('a server that rolled back makes the client wait, then resume', async () => {
  const store = new FakeStore();
  store.enqueue(queuedEntry('file-a', 'rev-a', '# A\n', null, 'mutation-1'));
  store.cursors.set(`${accountId}/${workspaceId}`, '0');
  const notices: SyncNotice[] = [];
  let served: readonly number[] = [syncProtocolVersion - 1];
  let reads = 0;
  const ops = stubOperations({
    syncProtocol: () => {
      reads += 1;
      return Promise.resolve({
        ok: true as const,
        value: { versions: served },
      });
    },
    commit: (input) =>
      Promise.resolve({
        ok: true as const,
        value: accepted(input.mutationId, ['rev-a'], '1'),
      }),
    changes: (cursor) =>
      Promise.resolve({
        ok: true as const,
        value: { changes: [], nextCursor: cursor },
      }),
  });
  const engine = createSyncEngine(store, accountId, workspaceId, {
    ownerId: 'owner-1',
    operations: ops,
    announce: (notice) => {
      notices.push(notice);
    },
    pollIntervalMs: 5,
    leaseTtlMs: 60_000,
    random: () => 0,
  });
  const controller = new AbortController();
  const running = engine.run(controller.signal);
  await waitFor(() => reads >= 2);
  assert.equal(ops.commitCalls.length, 0);
  served = [syncProtocolVersion];
  await waitFor(() => ops.commitCalls.length === 1);
  controller.abort();
  await running;
  assert.deepEqual(
    notices.filter((notice) => notice.kind === 'protocol'),
    [
      { kind: 'protocol', fit: 'server-behind' },
      { kind: 'protocol', fit: 'compatible' },
    ],
  );
});

// The retry path keeps edits even when an older client does not know the code.
for (const code of ['sync_protocol_unsupported', 'storage_unavailable'])
  await test(`a 503 for ${code} keeps a queued save queued`, async () => {
    const store = new FakeStore();
    store.enqueue(
      queuedEntry('file-a', 'rev-b', '# B\n', 'rev-a', 'mutation-2'),
    );
    const delays: number[] = [];
    const ops = stubOperations({
      commit: () =>
        Promise.resolve({
          ok: false as const,
          problem: {
            status: 503,
            code,
            fileIds: [],
          },
        }),
    });
    const outcome = await pushQueue(
      store,
      accountId,
      workspaceId,
      ops,
      testContext([], delays),
      noPull,
    );
    assert.equal(outcome, 'held');
    assert.equal(ops.commitCalls.length, 4);
    assert.equal(delays.length, 3);
    assert.notEqual(store.queued(), null);
    assert.notEqual(store.queued()?.state, 'conflict');
    assert.equal(store.recovery.length, 0);
    assert.equal(store.discarded.length, 0);
  });

await test('a save refused for a locked account stays queued and goes once it is active', async () => {
  // A locked account keeps a refused save in its queue, as a full account does,
  // because the account can become active again.
  const store = new FakeStore();
  store.enqueue(queuedEntry('file-a', 'rev-b', '# B\n', 'rev-a', 'mutation-2'));
  let locked = true;
  const ops = stubOperations({
    commit: () =>
      locked
        ? Promise.resolve({
            ok: false as const,
            problem: { status: 423, code: 'account_locked', fileIds: [] },
          })
        : Promise.resolve({
            ok: true as const,
            value: accepted('mutation-2', ['rev-b'], '8'),
          }),
  });
  const notices: SyncNotice[] = [];
  const refused = await pushQueue(
    store,
    accountId,
    workspaceId,
    ops,
    testContext(notices, []),
    noPull,
  );
  assert.equal(refused, 'done');
  assert.equal(ops.commitCalls.length, 1);
  // The save waits with its frozen body, so the next send repeats it.
  assert.notEqual(store.queued(), null);
  assert.notEqual(store.queued()?.state, 'conflict');
  assert.equal(store.recovery.length, 0);
  assert.equal(store.discarded.length, 0);
  assert.deepEqual(
    notices.filter((notice) => notice.kind === 'preserved'),
    [],
  );
  // The screen hears it, and reads the account again.
  assert.deepEqual(
    notices.filter((notice) => notice.kind === 'account-locked'),
    [{ kind: 'account-locked' }],
  );
  // The account is active again, and the next cycle sends the same save.
  locked = false;
  await pushQueue(
    store,
    accountId,
    workspaceId,
    ops,
    testContext([], []),
    noPull,
  );
  assert.equal(ops.commitCalls.length, 2);
  assert.deepEqual(store.acks, [accepted('mutation-2', ['rev-b'], '8')]);
  assert.equal((await store.pending(accountId, workspaceId)).length, 0);
});

await test('the worker lease is exclusive, renewable, and taken over on expiry', async () => {
  const store = new FakeStore();
  store.nowMs = 1_000_000;
  assert.equal(
    await acquireWorkerLease(store, {
      ownerId: 'owner-a',
      ttlMs: 1000,
      clock: () => store.nowMs,
    }),
    true,
  );
  assert.equal(
    await acquireWorkerLease(store, {
      ownerId: 'owner-b',
      ttlMs: 1000,
      clock: () => store.nowMs,
    }),
    false,
  );
  assert.equal(
    await acquireWorkerLease(store, {
      ownerId: 'owner-a',
      ttlMs: 1000,
      clock: () => store.nowMs,
    }),
    true,
  );
  store.nowMs += 2000;
  assert.equal(
    await acquireWorkerLease(store, {
      ownerId: 'owner-b',
      ttlMs: 1000,
      clock: () => store.nowMs,
    }),
    true,
  );
  await releaseWorkerLease(store, 'owner-a');
  assert.notEqual(store.lease, null);
  await releaseWorkerLease(store, 'owner-b');
  assert.equal(store.lease, null);
});

await test('an early wake stops the sleep that it raced', async () => {
  // The defect this covers: the engine raced its sleep against the wake and
  // kept whichever lost. The web application asks for a pass on every change
  // of the queue, so a long writing session held one live timer and one live
  // abort listener for each early wake.
  const store = new FakeStore();
  store.cursors.set(`${accountId}/${workspaceId}`, '20');
  let pulls = 0;
  const ops = stubOperations({
    changes: (cursor) => {
      pulls += 1;
      return Promise.resolve({
        ok: true as const,
        value: { changes: [], nextCursor: cursor },
      });
    },
  });
  /** One sleep of the engine, and whether it was stopped. */
  const sleeps: { stopped: boolean; listeners: number }[] = [];
  const engine = createSyncEngine(store, accountId, workspaceId, {
    ownerId: 'owner-early-wake',
    operations: ops,
    pollIntervalMs: 600_000,
    leaseTtlMs: 1_200_000,
    sleep: (_ms, signal) =>
      new Promise<void>((_resolve, reject) => {
        const record = { stopped: false, listeners: 1 };
        sleeps.push(record);
        const stop = (): void => {
          record.stopped = true;
          record.listeners -= 1;
          reject(new DOMException('The sync run stopped.', 'AbortError'));
        };
        if (signal.aborted) stop();
        else signal.addEventListener('abort', stop, { once: true });
      }),
  });
  const controller = new AbortController();
  const running = engine.run(controller.signal);
  await waitFor(() => pulls === 1);

  // Three early wakes, which is what a person who writes produces.
  for (let round = 2; round <= 4; round += 1) {
    engine.requestSync();
    await waitFor(() => pulls === round);
  }
  await waitFor(() => sleeps.length >= 3);

  // Every sleep that a wake beat is stopped, so no timer and no listener
  // outlives its own cycle. The last one is still resting.
  const finished = sleeps.slice(0, -1);
  assert.ok(finished.length >= 2);
  for (const record of finished) {
    assert.equal(record.stopped, true);
    assert.equal(record.listeners, 0);
  }

  controller.abort();
  engine.stop();
  await running;
  for (const record of sleeps) assert.equal(record.stopped, true);
});

/** A sleep that never ends by itself and stops with the run. */
function endlessSleep(_ms: number, signal: AbortSignal): Promise<void> {
  return new Promise<void>((_resolve, reject) => {
    const stop = (): void => {
      reject(new DOMException('The sync run stopped.', 'AbortError'));
    };
    if (signal.aborted) stop();
    else signal.addEventListener('abort', stop, { once: true });
  });
}

for (const failedRead of ['session', 'protocol', 'changes'] as const) {
  await test(`a failed ${failedRead} read keeps retrying and clears a quiet connection status`, async () => {
    const store = new FakeStore();
    store.cursors.set(`${accountId}/${workspaceId}`, '20');
    const notices: SyncNotice[] = [];
    const rests: { ms: number; resume: () => void }[] = [];
    let connected = false;
    const failed = {
      ok: false as const,
      problem: { status: 0, code: 'transport_failed', fileIds: [] },
    };
    const engine = createSyncEngine(store, accountId, workspaceId, {
      ownerId: `recover-${failedRead}`,
      operations: stubOperations({
        verifySession: () =>
          Promise.resolve(
            !connected && failedRead === 'session'
              ? failed
              : { ok: true as const, value: { accountId } },
          ),
        syncProtocol: () =>
          Promise.resolve(
            !connected && failedRead === 'protocol'
              ? failed
              : {
                  ok: true as const,
                  value: { versions: [syncProtocolVersion] },
                },
          ),
        changes: (cursor) =>
          Promise.resolve(
            !connected && failedRead === 'changes'
              ? failed
              : {
                  ok: true as const,
                  value: { changes: [], nextCursor: cursor },
                },
          ),
      }),
      interval: () => 300_000,
      lease: {
        hold: () => Promise.resolve(true),
        release: () => Promise.resolve(),
      },
      random: () => 0,
      sleep: (ms, signal) =>
        ms < 15_000
          ? Promise.resolve()
          : new Promise<void>((resolve, reject) => {
              rests.push({ ms, resume: resolve });
              signal.addEventListener('abort', () => reject(signal.reason), {
                once: true,
              });
            }),
      announce: (notice) => {
        notices.push(notice);
      },
    });
    const controller = new AbortController();
    const running = engine.run(controller.signal);
    try {
      await waitFor(() => rests.length === 1);
      assert.equal(
        rests[0]?.ms,
        15_000,
        'a live socket cannot delay retries to its safety interval',
      );
      assert.ok(notices.some((notice) => notice.kind === 'retry'));
      assert.ok(!notices.some((notice) => notice.kind === 'access-lost'));
      // The first cycle ends with no connection. The next also fails, so
      // the bounded attempts do not stop the engine. No browser event wakes it.
      rests[0]?.resume();
      await waitFor(() => rests.length === 2);
      connected = true;
      rests[1]?.resume();
      await waitFor(() =>
        notices.some((notice) => notice.kind === 'connected'),
      );
      assert.equal(store.cursors.get(`${accountId}/${workspaceId}`), '20');
    } finally {
      controller.abort();
      engine.stop();
      await running;
    }
  });
}

/** A feed of membership pages from `from` to `to`, one record each. */
function membershipFeed(
  to: number,
  reads: string[],
): SnapshotNetwork['changes'] {
  return (cursor) => {
    reads.push(cursor);
    const at = Number(cursor);
    if (at >= to)
      return Promise.resolve({
        ok: true as const,
        value: { changes: [], nextCursor: cursor },
      });
    // A membership record only moves the cursor, and it still ends a page
    // that can have a successor.
    return Promise.resolve({
      ok: true as const,
      value: {
        changes: [{ file: null, purgedFileId: null }],
        nextCursor: String(at + 1),
      },
    });
  };
}

await test('one wake drains a backlog of several pages with no later notice', async () => {
  const store = new FakeStore();
  store.cursors.set(`${accountId}/${workspaceId}`, '20');
  const reads: string[] = [];
  const engine = createSyncEngine(store, accountId, workspaceId, {
    ownerId: 'owner-drain',
    operations: stubOperations({ changes: membershipFeed(23, reads) }),
    pollIntervalMs: 60_000,
    leaseTtlMs: 120_000,
    sleep: endlessSleep,
  });
  const controller = new AbortController();
  const running = engine.run(controller.signal);
  await waitFor(() => reads.length === 4);
  assert.deepEqual(reads, ['20', '21', '22', '23']);
  assert.equal(store.cursors.get(`${accountId}/${workspaceId}`), '23');
  controller.abort();
  engine.stop();
  await running;
});

await test('a new note finds a free name behind several pages of changes', async () => {
  const store = new FakeStore();
  const area = `${accountId}/${workspaceId}`;
  store.cursors.set(area, '0');
  store.enqueue(queuedEntry('mine', 'first', 'Text', null, 'save'));
  // Each page brings one more note: `mine.md`, `mine 2.md` to `mine 7.md`.
  const names = Array.from(
    { length: 7 },
    (_, index) => `notes/mine${index === 0 ? '' : ` ${String(index + 1)}`}.md`,
  );
  store.listHeldPaths = () =>
    Promise.resolve(
      names
        .slice(0, Number(store.cursors.get(area)))
        .map((path) => ({ fileId: `other ${path}`, path })),
    );
  const sent: string[] = [];
  const engine = createSyncEngine(store, accountId, workspaceId, {
    ownerId: 'owner-names',
    operations: stubOperations({
      changes: membershipFeed(names.length, []),
      commit: ({ mutationId, revisions }) => {
        const path = revisions[0]?.path ?? '';
        sent.push(path);
        return Promise.resolve(
          names.includes(path)
            ? {
                ok: false,
                problem: {
                  status: 409,
                  code: 'path_conflict',
                  fileIds: ['mine'],
                },
              }
            : { ok: true, value: accepted(mutationId, ['first'], '8') },
        );
      },
    }),
    pollIntervalMs: 60_000,
    leaseTtlMs: 120_000,
    sleep: endlessSleep,
  });
  const controller = new AbortController();
  const running = engine.run(controller.signal);
  try {
    await waitFor(() => store.acks.length + store.recovery.length === 1);
    assert.deepEqual(sent, ['notes/mine.md', 'notes/mine 8.md']);
  } finally {
    controller.abort();
    engine.stop();
    await running;
  }
});

await test('a long backlog drains in bounded turns without a request', async () => {
  const store = new FakeStore();
  store.cursors.set(`${accountId}/${workspaceId}`, '0');
  const reads: string[] = [];
  const engine = createSyncEngine(store, accountId, workspaceId, {
    ownerId: 'owner-turns',
    operations: stubOperations({ changes: membershipFeed(25, reads) }),
    pollIntervalMs: 60_000,
    leaseTtlMs: 120_000,
    sleep: endlessSleep,
  });
  const controller = new AbortController();
  const running = engine.run(controller.signal);
  await waitFor(() => reads.at(-1) === '25');
  assert.equal(reads.length, 26);
  assert.equal(store.cursors.get(`${accountId}/${workspaceId}`), '25');
  controller.abort();
  engine.stop();
  await running;
});

await test('the engine says that the device is current only after an empty page', async () => {
  const store = new FakeStore();
  store.cursors.set(`${accountId}/${workspaceId}`, '0');
  const reads: string[] = [];
  const notices: SyncNotice[] = [];
  const before = new Date().toISOString();
  const engine = createSyncEngine(store, accountId, workspaceId, {
    ownerId: 'owner-current',
    operations: stubOperations({ changes: membershipFeed(15, reads) }),
    pollIntervalMs: 60_000,
    leaseTtlMs: 120_000,
    sleep: endlessSleep,
    announce: (notice) => {
      // A turn of ten pages ends before the feed does, and says nothing.
      if (notice.kind === 'current') assert.equal(reads.at(-1), '15');
      notices.push(notice);
    },
  });
  const controller = new AbortController();
  const running = engine.run(controller.signal);
  await waitFor(() => notices.some((notice) => notice.kind === 'current'));
  assert.equal(notices.filter((notice) => notice.kind === 'current').length, 1);
  // The proof names when the empty read started, not when it was applied.
  const proof = store.readStarts.at(-1) ?? '';
  assert.ok(proof >= before && proof <= new Date().toISOString());
  controller.abort();
  engine.stop();
  await running;
});

await test('an engine on a lease gate never takes or gives back the lease', async () => {
  const store = new FakeStore();
  store.cursors.set(`${accountId}/${workspaceId}`, '20');
  const reads: string[] = [];
  let holds = 0;
  let releases = 0;
  const engine = createSyncEngine(store, accountId, workspaceId, {
    ownerId: 'owner-gate',
    operations: stubOperations({ changes: membershipFeed(20, reads) }),
    pollIntervalMs: 60_000,
    sleep: endlessSleep,
    lease: {
      hold: () => {
        holds += 1;
        return Promise.resolve(true);
      },
      release: () => {
        releases += 1;
        return Promise.resolve();
      },
    },
  });
  const controller = new AbortController();
  const running = engine.run(controller.signal);
  await waitFor(() => reads.length === 1);
  controller.abort();
  engine.stop();
  await running;
  assert.ok(holds >= 1);
  assert.equal(releases, 1);
  assert.equal(store.lease, null, 'the engine wrote no lease row');
});

await test('an engine sends again as soon as the keeper has its lease back', async () => {
  const store = new FakeStore();
  store.cursors.set(`${accountId}/${workspaceId}`, '20');
  const reads: string[] = [];
  const sentAt: number[] = [];
  const start = store.nowMs;
  let timers: { at: number; run: () => void }[] = [];
  const keeper = createLeaseKeeper(store, {
    ownerId: 'owner-again',
    ttlMs: 30_000,
    clock: () => store.nowMs,
    schedule: (ms, run) => {
      const timer = { at: store.nowMs + ms, run };
      timers.push(timer);
      return () => {
        timers = timers.filter((other) => other !== timer);
      };
    },
    isOpen: undefined,
  });
  const notices: SyncNotice[] = [];
  const engine = createSyncEngine(store, accountId, workspaceId, {
    ownerId: 'owner-again',
    operations: stubOperations({
      changes: membershipFeed(20, reads),
      commit: (input) => {
        sentAt.push(store.nowMs - start);
        return Promise.resolve({
          ok: true as const,
          value: accepted(input.mutationId, ['rev-a'], '21'),
        });
      },
    }),
    interval: () => 300_000,
    sleep: endlessSleep,
    lease: keeper.gate,
    announce: (notice) => {
      notices.push(notice);
    },
  });
  const stopHearing = keeper.onChange(() => engine.requestSync());
  keeper.start();
  const controller = new AbortController();
  const running = engine.run(controller.signal);
  await waitFor(() => reads.length === 1);
  const readLeaseState = store.readLeaseState.bind(store);
  store.readLeaseState = () => new Promise(() => {});
  store.enqueue(queuedEntry('file-a', 'rev-a', '# A\n', null, 'mutation-1'));
  engine.requestSync();
  while (sentAt.length === 0 && store.nowMs - start < 60_000) {
    await new Promise((resolve) => setImmediate(resolve));
    store.nowMs += 100;
    if (notices.some(({ kind }) => kind === 'lease-lost'))
      store.readLeaseState = readLeaseState;
    for (const { at, run } of timers.filter(
      ({ at: due }) => due <= store.nowMs,
    )) {
      timers = timers.filter((other) => other.at !== at || other.run !== run);
      run();
    }
  }
  // Two reads with a limit of 5 s, and the next check one second after them.
  assert.ok(sentAt[0] !== undefined && sentAt[0] <= 11_500, String(sentAt[0]));
  controller.abort();
  engine.stop();
  stopHearing();
  await running;
  await keeper.stop();
});

await test('a pass ends with its run', () => {
  const run = new AbortController();
  const lease = {
    hold: () => Promise.resolve(true),
    release: () => Promise.resolve(),
  };
  const pass = startPass(run.signal, lease, stubOperations({}), 0);
  assert.equal(pass.signal.aborted, false);
  run.abort();
  assert.equal(pass.signal.aborted, true);
  assert.equal(pass.isLeaseLost(), false);
});

await test('an engine whose gate is closed sends and reads nothing', async () => {
  const store = new FakeStore();
  store.cursors.set(`${accountId}/${workspaceId}`, '20');
  const reads: string[] = [];
  let holds = 0;
  const engine = createSyncEngine(store, accountId, workspaceId, {
    ownerId: 'owner-closed',
    operations: stubOperations({ changes: membershipFeed(21, reads) }),
    pollIntervalMs: 60_000,
    leaseTtlMs: 120_000,
    sleep: endlessSleep,
    lease: {
      hold: () => {
        holds += 1;
        return Promise.resolve(holds > 2);
      },
      release: () => Promise.resolve(),
    },
  });
  const controller = new AbortController();
  const running = engine.run(controller.signal);
  // Each wake asks the gate again. The gate opens on its third answer.
  await waitFor(() => holds === 1);
  engine.requestSync();
  await waitFor(() => holds === 2);
  assert.deepEqual(reads, []);
  engine.requestSync();
  await waitFor(() => reads.length === 2);
  controller.abort();
  engine.stop();
  await running;
});

for (const when of ['before the second save', 'before a retry'] as const)
  await test(`an engine sends nothing after another tab took the lease ${when}`, async () => {
    const store = new FakeStore();
    store.cursors.set(`${accountId}/${workspaceId}`, '20');
    store.enqueue(queuedEntry('file-1', 'rev-1', 'one', null, 'mut-1'));
    store.enqueue(queuedEntry('file-2', 'rev-2', 'two', null, 'mut-2'));
    const notices: SyncNotice[] = [];
    let open = true;
    const operations = stubOperations({
      commit: () => {
        // The page stops after this request, and another tab takes over.
        open = false;
        return Promise.resolve({
          ok: false as const,
          problem: {
            // A combined save that is refused goes out again one by one.
            status: when === 'before a retry' ? 503 : 422,
            code: 'invalid_content',
            fileIds: [],
          },
        });
      },
      changes: () => Promise.reject(new Error('unexpected read')),
    });
    const engine = createSyncEngine(store, accountId, workspaceId, {
      ownerId: 'owner-replaced',
      operations,
      announce: (notice) => notices.push(notice),
      pollIntervalMs: 60_000,
      leaseTtlMs: 120_000,
      sleep: (ms, signal) =>
        ms < 10_000 ? Promise.resolve() : endlessSleep(ms, signal),
      lease: {
        hold: () => Promise.resolve(open),
        release: () => Promise.resolve(),
      },
    });
    const running = engine.run(new AbortController().signal);
    await waitFor(() => notices.some(({ kind }) => kind === 'lease-lost'));
    assert.equal(operations.commitCalls.length, 1);
    engine.stop();
    await running;
    assert.equal(operations.commitCalls.length, 1);
    assert.equal((await store.pending(accountId, workspaceId)).length, 2);
  });

await test('an engine sends no task change after another tab took the lease', async () => {
  const base = new FakeStore();
  base.cursors.set(`${accountId}/${workspaceId}`, '20');
  const store = Object.assign(base, {
    tasks: {
      ...base.tasks,
      list: () =>
        Promise.resolve([
          {
            sequence: 1,
            mutationId: 'mut-task',
            command: {
              operation: 'createTask' as const,
              body: { mutationId: 'mut-task', title: 'Task' },
            },
            digest: 'digest',
            refusal: null,
            conflicts: [],
          },
        ]),
    },
  });
  let open = true;
  let sends = 0;
  let lost = false;
  const engine = createSyncEngine(store, accountId, workspaceId, {
    ownerId: 'owner-replaced',
    operations: {
      ...stubOperations({}),
      sendTask: () => {
        sends += 1;
        open = false;
        return Promise.resolve({
          ok: false as const,
          problem: { status: 503, code: 'unavailable', fileIds: [] },
        });
      },
    },
    announce: ({ kind }) => {
      lost ||= kind === 'lease-lost';
    },
    pollIntervalMs: 60_000,
    leaseTtlMs: 120_000,
    sleep: (ms, signal) =>
      ms < 10_000 ? Promise.resolve() : endlessSleep(ms, signal),
    lease: {
      hold: () => Promise.resolve(open),
      release: () => Promise.resolve(),
    },
  });
  const running = engine.run(new AbortController().signal);
  await waitFor(() => lost);
  engine.stop();
  await running;
  assert.equal(sends, 1);
});

await test('a paused engine says it again after each new take of the lease', async () => {
  const pauses: string[] = [];
  let open = true;
  let holds = 0;
  const engine = createSyncEngine(new FakeStore(), accountId, workspaceId, {
    ownerId: 'owner-paused',
    operations: stubOperations({
      verifySession: () =>
        Promise.resolve({
          ok: true as const,
          value: { accountId: 'account-2' },
        }),
    }),
    announce: (notice) => {
      if (notice.kind === 'paused') pauses.push(notice.reason);
    },
    pollIntervalMs: 60_000,
    leaseTtlMs: 120_000,
    sleep: endlessSleep,
    lease: {
      hold: () => {
        holds += 1;
        return Promise.resolve(open);
      },
      release: () => Promise.resolve(),
    },
  });
  const controller = new AbortController();
  const running = engine.run(controller.signal);
  await waitFor(() => pauses.length === 1);
  // The tab gives the lease back, and takes it again later.
  open = false;
  const before = holds;
  engine.requestSync();
  await waitFor(() => holds > before);
  open = true;
  engine.requestSync();
  await waitFor(() => pauses.length === 2);
  controller.abort();
  engine.stop();
  await running;
  assert.deepEqual(pauses, ['other-account', 'other-account']);
});

await test('a wake with no new page moves no cursor', async () => {
  const store = new FakeStore();
  store.cursors.set(`${accountId}/${workspaceId}`, '20');
  let reads = 0;
  const engine = createSyncEngine(store, accountId, workspaceId, {
    ownerId: 'owner-quiet',
    operations: stubOperations({
      changes: () => {
        reads += 1;
        return Promise.resolve({
          ok: false as const,
          problem: { status: 503, code: 'shutting_down', fileIds: [] },
        });
      },
    }),
    pollIntervalMs: 60_000,
    leaseTtlMs: 120_000,
    // The backoff of a refused read ends at once, and the rest never does.
    sleep: (ms, signal) =>
      ms < 60_000 ? Promise.resolve() : endlessSleep(ms, signal),
  });
  const controller = new AbortController();
  const running = engine.run(controller.signal);
  await waitFor(() => reads >= 1);
  engine.requestSync();
  await waitFor(() => reads >= 2);
  assert.equal(store.cursors.get(`${accountId}/${workspaceId}`), '20');
  controller.abort();
  engine.stop();
  await running;
});

await test('the interval is read before each rest', async () => {
  const store = new FakeStore();
  store.cursors.set(`${accountId}/${workspaceId}`, '20');
  const rests: number[] = [];
  let long = false;
  const engine = createSyncEngine(store, accountId, workspaceId, {
    ownerId: 'owner-interval',
    operations: stubOperations({ changes: membershipFeed(20, []) }),
    leaseTtlMs: 120_000,
    interval: () => (long ? 300_000 : 15_000),
    sleep: (ms, signal) => {
      rests.push(ms);
      return endlessSleep(ms, signal);
    },
  });
  const controller = new AbortController();
  const running = engine.run(controller.signal);
  await waitFor(() => rests.length === 1);
  long = true;
  engine.requestSync();
  await waitFor(() => rests.length === 2);
  assert.deepEqual(rests, [15_000, 300_000]);
  controller.abort();
  engine.stop();
  await running;
});

await test('an engine on a gate waits for a lost lease and goes on', async () => {
  const store = new FakeStore();
  store.cursors.set(`${accountId}/${workspaceId}`, '20');
  const reads: string[] = [];
  let open = true;
  const notices: SyncNotice[] = [];
  const engine = createSyncEngine(store, accountId, workspaceId, {
    ownerId: 'owner-regain',
    operations: stubOperations({ changes: membershipFeed(20, reads) }),
    pollIntervalMs: 60_000,
    leaseTtlMs: 120_000,
    sleep: endlessSleep,
    announce: (notice) => notices.push(notice),
    lease: {
      hold: () => Promise.resolve(open),
      release: () => Promise.resolve(),
    },
  });
  const controller = new AbortController();
  const running = engine.run(controller.signal);
  let ended = false;
  void running.then(() => {
    ended = true;
  });
  await waitFor(() => reads.length === 1);
  // Another tab takes the lease: the next pass finds the gate closed.
  open = false;
  engine.requestSync();
  await waitFor(() => notices.some((notice) => notice.kind === 'lease-lost'));
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(ended, false, 'the run waits for the lease instead of ending');
  // The lease comes back, and a wake starts a pass again.
  open = true;
  engine.requestSync();
  await waitFor(() => reads.length === 2);
  controller.abort();
  engine.stop();
  await running;
});

await test('a save that waits ends a pull turn between two pages', async () => {
  // A turn reads up to ten pages, and a save made during a long backlog waited
  // for the whole turn.
  const store = new FakeStore();
  store.cursors.set(`${accountId}/${workspaceId}`, '0');
  const reads: string[] = [];
  const feed = membershipFeed(25, reads);
  let readsAtCommit: number | null = null;
  let engine: ReturnType<typeof createSyncEngine> | null = null;
  const ops = stubOperations({
    changes: (cursor, signal, limit) => {
      if (cursor === '2') {
        store.enqueue(
          queuedEntry('file-a', 'rev-a', '# A\n', null, 'mutation-late'),
        );
        engine?.requestSync();
      }
      return feed(cursor, signal, limit);
    },
    commit: () => {
      readsAtCommit = reads.length;
      return Promise.resolve({
        ok: true as const,
        value: accepted('mutation-late', ['rev-a'], '99'),
      });
    },
  });
  engine = createSyncEngine(store, accountId, workspaceId, {
    ownerId: 'owner-yield',
    operations: ops,
    pollIntervalMs: 60_000,
    leaseTtlMs: 120_000,
    sleep: endlessSleep,
  });
  const controller = new AbortController();
  const running = engine.run(controller.signal);
  await waitFor(() => readsAtCommit !== null);
  // The page of cursor 2 asked for the save, and the turn ended after it.
  assert.equal(readsAtCommit, 3);
  await waitFor(() => reads.at(-1) === '25');
  controller.abort();
  engine.stop();
  await running;
});

await test('a wake for a notice alone lets the pull read its whole turn', async () => {
  const store = new FakeStore();
  store.cursors.set(`${accountId}/${workspaceId}`, '0');
  const reads: string[] = [];
  const feed = membershipFeed(25, reads);
  let engine: ReturnType<typeof createSyncEngine> | null = null;
  let accountReads = 0;
  const ops = stubOperations({
    changes: (cursor, signal, limit) => {
      if (cursor === '2') engine?.requestSync();
      return feed(cursor, signal, limit);
    },
    verifySession: () => {
      accountReads += 1;
      return Promise.resolve({ ok: true as const, value: { accountId } });
    },
  });
  engine = createSyncEngine(store, accountId, workspaceId, {
    ownerId: 'owner-notice',
    operations: ops,
    pollIntervalMs: 60_000,
    leaseTtlMs: 120_000,
    sleep: endlessSleep,
  });
  const controller = new AbortController();
  const running = engine.run(controller.signal);
  await waitFor(() => reads.at(-1) === '25');
  // Pages 0 to 9 are one turn, 10 to 19 the next, 20 to 25 the last. One
  // check for each turn reads the session.
  assert.equal(accountReads, 3);
  controller.abort();
  engine.stop();
  await running;
});

await test('a pass reads the session and the protocol at the same time', async () => {
  // The two reads one after the other cost one round trip before every save.
  const store = new FakeStore();
  store.cursors.set(`${accountId}/${workspaceId}`, '5');
  let protocolAsked = false;
  let releaseSession: () => void = () => {};
  let sessionChecks = 0;
  const ops = stubOperations({
    verifySession: () => {
      sessionChecks += 1;
      return new Promise((resolve) => {
        releaseSession = () => {
          resolve({ ok: true as const, value: { accountId } });
        };
      });
    },
    syncProtocol: () => {
      protocolAsked = true;
      return Promise.resolve({
        ok: true as const,
        value: { versions: [syncProtocolVersion] },
      });
    },
    changes: (cursor) =>
      Promise.resolve({
        ok: true as const,
        value: { changes: [], nextCursor: cursor },
      }),
  });
  const engine = createSyncEngine(store, accountId, workspaceId, {
    ownerId: 'owner-parallel',
    operations: ops,
    pollIntervalMs: 60_000,
    leaseTtlMs: 120_000,
    sleep: endlessSleep,
  });
  const controller = new AbortController();
  const running = engine.run(controller.signal);
  await waitFor(() => sessionChecks === 1);
  await waitFor(() => protocolAsked);
  releaseSession();
  controller.abort();
  engine.stop();
  await running;
});

await test('a pass of another account sends nothing though the protocol answered', async () => {
  const store = new FakeStore();
  store.enqueue(queuedEntry('file-a', 'rev-a', '# A\n', null, 'mutation-1'));
  const notices: SyncNotice[] = [];
  const ops = stubOperations({
    verifySession: () =>
      Promise.resolve({
        ok: true as const,
        value: { accountId: 'account-other' },
      }),
  });
  const engine = createSyncEngine(store, accountId, workspaceId, {
    ownerId: 'owner-other',
    operations: ops,
    pollIntervalMs: 60_000,
    leaseTtlMs: 120_000,
    sleep: endlessSleep,
    announce: (notice) => {
      notices.push(notice);
    },
  });
  const controller = new AbortController();
  const running = engine.run(controller.signal);
  await waitFor(() =>
    notices.some(
      (notice) => notice.kind === 'paused' && notice.reason === 'other-account',
    ),
  );
  assert.equal(ops.commitCalls.length, 0);
  assert.equal((await store.pending(accountId, workspaceId)).length, 1);
  controller.abort();
  engine.stop();
  await running;
});

await test('a snapshot keeps the unread IDs after a partial batch and a route refusal', async () => {
  const store = new FakeStore();
  const records = ['one', 'two', 'three'].map((id) => ({
    fileId: id,
    revisionId: `rev-${id}`,
    path: `notes/${id}.md`,
    fileKind: 'note' as const,
    deleted: false,
    digest: `digest-${id}`,
    text: `# ${id}\n`,
    document: 'AAEC',
    epoch: 1,
    serverTime: '2026-10-02T10:00:00.000Z',
  }));
  const batchReads: string[][] = [];
  const singleReads: string[] = [];
  const ops = stubOperations({
    start: () =>
      Promise.resolve({
        ok: true as const,
        value: { token: 'batch', cursor: '40', itemCount: records.length },
      }),
    page: () =>
      Promise.resolve({
        ok: true as const,
        value: {
          token: 'batch',
          cursor: '40',
          items: records,
          nextPosition: null,
        },
      }),
    changes: async (cursor) => ({
      ok: true as const,
      value: { changes: [], nextCursor: cursor },
    }),
    revision: async (id) => {
      singleReads.push(id);
      const record = records.find((item) => item.revisionId === id);
      assert.ok(record);
      return { ok: true as const, value: record };
    },
  });
  const [first] = records;
  assert.ok(first);
  const network: SnapshotNetwork = {
    ...ops,
    revisionBatch: async (ids) => {
      batchReads.push([...ids]);
      return batchReads.length === 1
        ? { ok: true, value: [first] }
        : {
            ok: false,
            problem: { status: 404, code: 'route_not_found', fileIds: [] },
          };
    },
  };
  assert.equal(
    await pullNew(store, accountId, workspaceId, network, testContext([], [])),
    'done',
  );
  assert.deepEqual(batchReads, [
    ['rev-one', 'rev-two', 'rev-three'],
    ['rev-two', 'rev-three'],
  ]);
  assert.deepEqual(singleReads, ['rev-two', 'rev-three']);
  assert.equal(await store.readCursor(accountId, workspaceId), '40');

  const malformedStore = new FakeStore();
  await assert.rejects(
    pullNew(
      malformedStore,
      accountId,
      workspaceId,
      {
        ...network,
        revisionBatch: () =>
          Promise.resolve({ ok: true, value: [...records].reverse() }),
      },
      testContext([], []),
    ),
    /snapshot_failed/,
  );
  assert.equal(await malformedStore.readCursor(accountId, workspaceId), null);
});

await test('a snapshot reads a few revisions at a time and activates them all', async () => {
  // One revision at a time, a first sync of a thousand notes took most of the
  // time that a save of the device waited.
  const store = new FakeStore();
  const count = 7;
  const ids = Array.from(
    { length: count },
    (_, index) => `rev-${String(index)}`,
  );
  let inFlight = 0;
  let widest = 0;
  const ops = stubOperations({
    start: () =>
      Promise.resolve({
        ok: true as const,
        value: { token: 'token-wide', cursor: '40', itemCount: count },
      }),
    page: () =>
      Promise.resolve({
        ok: true as const,
        value: {
          token: 'token-wide',
          cursor: '40',
          items: ids.map((revisionId, index) => ({
            fileId: `file-${String(index)}`,
            revisionId,
            path: `notes/${String(index)}.md`,
            fileKind: 'note' as const,
            deleted: false,
          })),
          nextPosition: null,
        },
      }),
    revision: async (revisionId) => {
      inFlight += 1;
      widest = Math.max(widest, inFlight);
      await new Promise((resolve) => setImmediate(resolve));
      inFlight -= 1;
      const index = ids.indexOf(revisionId);
      return {
        ok: true as const,
        value: {
          fileId: `file-${String(index)}`,
          revisionId,
          path: `notes/${String(index)}.md`,
          fileKind: 'note' as const,
          deleted: false,
          digest: `digest-${String(index)}`,
          text: `# ${String(index)}\n`,
          document: 'AAEC',
          epoch: 1,
          serverTime: '2026-10-02T10:00:00.000Z',
        },
      };
    },
    changes: (cursor) =>
      Promise.resolve({
        ok: true as const,
        value: { changes: [], nextCursor: cursor },
      }),
  });
  const notices: SyncNotice[] = [];
  const outcome = await pullNew(
    store,
    accountId,
    workspaceId,
    ops,
    testContext(notices, []),
  );
  assert.equal(outcome, 'done');
  assert.equal(widest, snapshotFetchConcurrency);
  assert.equal(store.staged.get('token-wide')?.state, 'active');
  assert.deepEqual(notices, [{ kind: 'snapshot-activated', count }]);
});

await test('a snapshot that one revision refuses stops every reader', async () => {
  const store = new FakeStore();
  const ids = ['rev-0', 'rev-1', 'rev-2', 'rev-3', 'rev-4', 'rev-5'];
  const asked: string[] = [];
  const ops = stubOperations({
    start: () =>
      Promise.resolve({
        ok: true as const,
        value: { token: 'token-stop', cursor: '41', itemCount: ids.length },
      }),
    page: () =>
      Promise.resolve({
        ok: true as const,
        value: {
          token: 'token-stop',
          cursor: '41',
          items: ids.map((revisionId, index) => ({
            fileId: `file-${String(index)}`,
            revisionId,
            path: `notes/${String(index)}.md`,
            fileKind: 'note' as const,
            deleted: false,
          })),
          nextPosition: null,
        },
      }),
    revision: (revisionId) => {
      asked.push(revisionId);
      return Promise.resolve({
        ok: false as const,
        problem: { status: 401, code: 'unauthorized', fileIds: [] },
      });
    },
  });
  const outcome = await pullNew(
    store,
    accountId,
    workspaceId,
    ops,
    testContext([], []),
  );
  assert.equal(outcome, 'paused');
  assert.equal(asked.length, snapshotFetchConcurrency);
  assert.notEqual(store.staged.get('token-stop')?.state, 'active');
});

await test('a save during a snapshot goes first, and the snapshot reads on', async () => {
  // A save of a device in its first sync waited for the whole snapshot, about
  // 19 s for a thousand notes. Now the reads stop for it, and the next staging
  // keeps every revision that they read.
  const store = new FakeStore();
  const ids = Array.from({ length: 9 }, (_, index) => `rev-${String(index)}`);
  const asked: string[] = [];
  let starts = 0;
  let commitAt: number | null = null;
  let engine: ReturnType<typeof createSyncEngine> | null = null;
  const item = (revisionId: string) => {
    const index = ids.indexOf(revisionId);
    return {
      fileId: `file-${String(index)}`,
      revisionId,
      path: `notes/${String(index)}.md`,
      fileKind: 'note' as const,
      deleted: false,
    };
  };
  const ops = stubOperations({
    start: () => {
      starts += 1;
      const token = `token-${String(starts)}`;
      return Promise.resolve({
        ok: true as const,
        value: { token, cursor: '50', itemCount: ids.length },
      });
    },
    page: (token) =>
      Promise.resolve({
        ok: true as const,
        value: {
          token,
          cursor: '50',
          items: ids.map(item),
          nextPosition: null,
        },
      }),
    revision: async (revisionId) => {
      asked.push(revisionId);
      if (asked.length === 4) {
        store.enqueue(
          queuedEntry('file-new', 'rev-new', '# New\n', null, 'mutation-new'),
        );
        engine?.requestSync();
      }
      await new Promise((resolve) => setImmediate(resolve));
      return {
        ok: true as const,
        value: {
          ...item(revisionId),
          digest: `digest-${revisionId}`,
          text: '# Note\n',
          document: 'AAEC',
          epoch: 1,
          serverTime: '2026-10-02T10:00:00.000Z',
        },
      };
    },
    changes: (cursor) =>
      Promise.resolve({
        ok: true as const,
        value: { changes: [], nextCursor: cursor },
      }),
    commit: () => {
      commitAt = asked.length;
      return Promise.resolve({
        ok: true as const,
        value: accepted('mutation-new', ['rev-new'], '51'),
      });
    },
  });
  engine = createSyncEngine(store, accountId, workspaceId, {
    ownerId: 'owner-snapshot-yield',
    operations: ops,
    pollIntervalMs: 60_000,
    leaseTtlMs: 120_000,
    sleep: endlessSleep,
  });
  const controller = new AbortController();
  const running = engine.run(controller.signal);
  await waitFor(
    () => store.cursors.get(`${accountId}/${workspaceId}`) === '50',
  );
  // The save went before the rest of the snapshot.
  assert.ok(commitAt !== null && commitAt < ids.length, String(commitAt));
  // The second plan read only what the first one had not: no revision twice.
  assert.equal(new Set(asked).size, asked.length);
  assert.equal(asked.length, ids.length);
  assert.equal(starts, 2);
  controller.abort();
  engine.stop();
  await running;
});

/** Runs an engine whose store reports its queue writes, as the browser does. */
function engineOfQueue(
  store: FakeStore,
  ops: ReturnType<typeof stubOperations>,
): { readonly stop: () => Promise<void>; readonly rests: number[] } {
  const rests: number[] = [];
  const engine = createSyncEngine(store, accountId, workspaceId, {
    ownerId: 'owner-queue',
    operations: ops,
    pollIntervalMs: 60_000,
    leaseTtlMs: 120_000,
    sleep: (ms, signal) => {
      rests.push(ms);
      return endlessSleep(ms, signal);
    },
  });
  const markSending = store.markSending.bind(store);
  store.markSending = async (...args) => {
    const marked = await markSending(...args);
    engine.requestSync();
    return marked;
  };
  const acknowledge = store.acknowledge.bind(store);
  store.acknowledge = async (...args) => {
    await acknowledge(...args);
    engine.requestSync();
  };
  const controller = new AbortController();
  const running = engine.run(controller.signal);
  return {
    rests,
    stop: async () => {
      controller.abort();
      engine.stop();
      await running;
    },
  };
}

await test('a save takes one pass though the queue reports its own writes', async () => {
  const store = new FakeStore();
  store.cursors.set(`${accountId}/${workspaceId}`, '5');
  store.enqueue(queuedEntry('file-a', 'rev-a', '# A\n', null, 'mutation-1'));
  let reads = 0;
  const ops = stubOperations({
    commit: () =>
      Promise.resolve({
        ok: true as const,
        value: accepted('mutation-1', ['rev-a'], '6'),
      }),
    changes: () => {
      reads += 1;
      return Promise.resolve({
        ok: true as const,
        value: { changes: [], nextCursor: '6' },
      });
    },
  });
  const run = engineOfQueue(store, ops);
  await waitFor(() => run.rests.length === 1);
  assert.equal(ops.commitCalls.length, 1);
  assert.equal(reads, 1);
  await run.stop();
});

for (const [age, passMs, ms] of [
  [20_000, 0, 40_000],
  [20_000, 5_000, 35_000],
  [59_900, 0, 1_000],
  [58_000, 5_000, 1_000],
  [60_000, 0, 300_000],
] as const)
  await test(`a save that failed ${String(age)} ms before a pass of ${String(passMs)} ms gives a rest of ${String(ms)} ms`, async () => {
    const store = new FakeStore();
    store.cursors.set(`${accountId}/${workspaceId}`, '5');
    let now = Date.parse('2026-12-25T10:00:00.000Z');
    const waits = (id: string, state: QueueEntry['state'], failedMs: number) =>
      store.enqueue({
        ...queuedEntry(id, `rev-${id}`, id, null, id),
        state,
        failed: { count: 2, at: new Date(now - failedMs).toISOString() },
      });
    waits('failed', 'pending', age);
    if (age < 60_000) waits('longer', 'pending', 0);
    waits('parked', 'conflict', 59_000);
    const rests: number[] = [];
    const engine = createSyncEngine(store, accountId, workspaceId, {
      operations: stubOperations({
        commit: () =>
          Promise.resolve({ ok: true, value: accepted('failed', [], '5') }),
        changes: async (cursor) => {
          now += passMs;
          return { ok: true, value: { changes: [], nextCursor: cursor } };
        },
      }),
      clock: () => now,
      interval: () => 300_000,
      lease: { hold: async () => true, release: async () => {} },
      sleep: (rest, signal) => {
        rests.push(rest);
        return endlessSleep(rest, signal);
      },
    });
    const running = engine.run(new AbortController().signal);
    await waitFor(() => rests.length === 1);
    engine.stop();
    await running;
    assert.deepEqual(rests, [ms]);
  });

await test('a save that the server does not take rests before the next try', async () => {
  const store = new FakeStore();
  store.cursors.set(`${accountId}/${workspaceId}`, '5');
  store.enqueue(queuedEntry('file-a', 'rev-a', '# A\n', null, 'mutation-1'));
  const ops = stubOperations({
    commit: () =>
      Promise.resolve({
        ok: false as const,
        problem: { status: 413, code: 'storage_limit_reached', fileIds: [] },
      }),
    changes: (cursor) =>
      Promise.resolve({
        ok: true as const,
        value: { changes: [], nextCursor: cursor },
      }),
  });
  const run = engineOfQueue(store, ops);
  await waitFor(() => run.rests.length === 1);
  assert.equal(store.queued()?.input.mutationId, 'mutation-1');
  assert.ok(ops.commitCalls.length <= 2);
  await run.stop();
});

await test('a read asks for what the connection brings in its time', () => {
  assert.equal(nextReadSize(4, 100, 16), 16);
  assert.equal(nextReadSize(16, 4000, 16), 8);
  assert.equal(nextReadSize(4, 60_000, 16), 1);
  assert.equal(nextReadSize(100, 0, 500), 500);
});

await test('a page is applied in parts that each end with a whole commit', () => {
  const change = (cursor: string): RemoteChange => ({
    file: null,
    purgedFileId: null,
    cursor,
  });
  const single = [change('1'), change('2')];
  assert.deepEqual(applyBatches(single, '2'), [
    { changes: single, cursor: '2' },
  ]);
  const commits = Array.from({ length: 250 }, (_, index) =>
    change(String(index >= 90 && index < 120 ? 90 : index)),
  );
  const parts = applyBatches(commits, '300');
  assert.deepEqual(
    parts.map((part) => [part.changes.length, part.cursor]),
    [
      [120, '90'],
      [100, '219'],
      [30, '300'],
    ],
  );
  assert.deepEqual(
    parts.flatMap((part) => part.changes),
    commits,
  );
  const unnamed = commits.map(({ file, purgedFileId }) => ({
    file,
    purgedFileId,
  }));
  assert.equal(applyBatches(unnamed, '300').length, 1);
});

await test('a purge and the records that it replaces stay in one part', () => {
  const membership = (index: number): RemoteChange => ({
    file: null,
    purgedFileId: null,
    cursor: String(index),
  });
  const changes = Array.from({ length: 400 }, (_, index) =>
    membership(index + 1),
  );
  changes[50] = {
    file: {
      fileId: 'file-a',
      revisionId: 'rev-deleted',
      path: 'notes/file-a.md',
      fileKind: 'note',
      deleted: true,
      digest: 'digest-deleted',
      document: null,
      text: null,
    },
    purgedFileId: null,
    cursor: '51',
  };
  changes[249] = { file: null, purgedFileId: 'file-a', cursor: '250' };
  const parts = applyBatches(changes, '400');
  assert.deepEqual(
    parts.map((part) => part.cursor),
    ['250', '350', '400'],
    'no cursor passes the deletion before the purge is applied',
  );
  assert.equal(parts[0]?.changes.length, 249);
  assert.ok(parts[0].changes.some((change) => change.purgedFileId !== null));
  assert.ok(
    parts.every((part) => part.changes.every(({ file }) => file === null)),
  );
});

for (const status of [500, 503, 0])
  for (const stuck of ['save', 'task change'] as const)
    await test(`a ${stuck} that always gets ${String(status)} does not stop the pull`, async () => {
      const base = new FakeStore();
      base.cursors.set(`${accountId}/${workspaceId}`, '20');
      const failed = {
        ok: false as const,
        problem: { status, code: 'internal_error', fileIds: [] },
      };
      if (stuck === 'save')
        base.enqueue(queuedEntry('file-1', 'rev-1', 'one', null, 'mut-1'));
      const store = Object.assign(base, {
        tasks: {
          ...base.tasks,
          list: () =>
            Promise.resolve(
              stuck === 'save'
                ? []
                : [
                    {
                      sequence: 1,
                      mutationId: 'mut-task',
                      command: {
                        operation: 'createTask' as const,
                        body: { mutationId: 'mut-task', title: 'Task' },
                      },
                      digest: 'digest',
                      refusal: null,
                      conflicts: [],
                    },
                  ],
            ),
          noteFailedTry: () => Promise.resolve(),
        },
      });
      const reads: string[] = [];
      const engine = createSyncEngine(store, accountId, workspaceId, {
        ownerId: 'owner-stuck',
        operations: {
          ...stubOperations({
            commit: () => Promise.resolve(failed),
            changes: membershipFeed(23, reads),
          }),
          sendTask: () => Promise.resolve(failed),
        },
        pollIntervalMs: 60_000,
        leaseTtlMs: 120_000,
        sleep: (ms, signal) =>
          ms < 10_000 ? Promise.resolve() : endlessSleep(ms, signal),
      });
      const running = engine.run(new AbortController().signal);
      await waitFor(() => reads.at(-1) === '23');
      assert.equal(store.cursors.get(`${accountId}/${workspaceId}`), '23');
      engine.stop();
      await running;
    });

/** A queue of saves whose server answers by the first file of a request. */
function saveQueueOf(answer: (fileId: string) => CommitResult) {
  const store = new FakeStore();
  const state: { now: number; sent: string[][]; store: FakeStore } = {
    now: 0,
    sent: [],
    store,
  };
  const ops = stubOperations({
    commit: (input) => {
      const files = input.revisions.map((revision) => revision.fileId);
      if (state.sent.at(-1)?.join() !== files.join()) state.sent.push(files);
      const refused = files.map(answer).find((result) => !result.ok);
      return Promise.resolve(
        refused ?? {
          ok: true,
          value: accepted(
            input.mutationId,
            input.revisions.map((revision) => revision.id),
            '9',
          ),
        },
      );
    },
    mutationReceipt: () =>
      Promise.resolve({
        ok: true,
        value: { status: 'absent' as const, accepted: null },
      }),
  });
  return Object.assign(state, {
    add: (fileId: string, id: string) =>
      store.enqueue(queuedEntry(fileId, `rev-${id}`, id, null, id)),
    waiting: async () =>
      (await store.pending(accountId, workspaceId))
        .filter((entry) => entry.state !== 'conflict')
        .map((entry) => entry.input.mutationId),
    pass: () => {
      state.sent = [];
      return pushQueue(
        store,
        accountId,
        workspaceId,
        ops,
        { ...testContext([], []), clock: () => state.now },
        noPull,
      );
    },
  });
}

const failsWith = (status: number): CommitResult => ({
  ok: false,
  problem: { status, code: 'internal_error', fileIds: [] },
});
const fine: CommitResult = { ok: true, value: accepted('any', [], '9') };

await test('a save that the server cannot process holds back only its own note', async () => {
  const queue = saveQueueOf((id) => (id === 'bad' ? failsWith(500) : fine));
  queue.add('bad', 'one');
  assert.equal(await queue.pass(), 'held');
  queue.add('bad', 'two');
  queue.add('good', 'three');
  assert.equal(await queue.pass(), 'held');
  assert.deepEqual(queue.sent, [['good'], ['bad']]);
  assert.deepEqual(await queue.waiting(), ['one', 'two']);
});

await test('one bad save of a batch does not hold back the others', async () => {
  const queue = saveQueueOf((id) => (id === 'bad' ? failsWith(500) : fine));
  queue.add('good', 'one');
  queue.add('bad', 'two');
  queue.add('fine', 'three');
  assert.equal(await queue.pass(), 'held');
  assert.deepEqual(await queue.waiting(), ['two']);
});

await test('a batch that the server took before it failed is not sent in parts', async () => {
  const store = new FakeStore();
  store.enqueue(queuedEntry('a', 'rev-a', 'a', null, 'one'));
  store.enqueue(queuedEntry('b', 'rev-b', 'b', null, 'two'));
  const ops = stubOperations({
    commit: () => Promise.resolve(failsWith(500)),
    mutationReceipt: (mutationId) =>
      Promise.resolve({
        ok: true,
        value: {
          status: 'accepted' as const,
          accepted: accepted(mutationId, ['rev-a', 'rev-b'], '9'),
        },
      }),
  });
  assert.equal(
    await pushQueue(
      store,
      accountId,
      workspaceId,
      ops,
      testContext([], []),
      noPull,
    ),
    'done',
  );
  assert.deepEqual(
    store.acks.map((result) => result.mutationId),
    ['one', 'two'],
  );
});

await test('a save that alone fails again and again goes to Needs attention with its words', async () => {
  const queue = saveQueueOf((id) => (id === 'bad' ? failsWith(500) : fine));
  queue.add('bad', 'the words');
  let tries = 0;
  while ((await queue.waiting()).length > 0) {
    queue.add('good', `good-${String(queue.now)}`);
    await queue.pass();
    tries += queue.sent.filter((files) => files.join() === 'bad').length;
    assert.ok(queue.now < 36_000_000, 'the save never left the queue');
    if ((await queue.waiting()).length > 0) queue.now += 15_000;
  }
  assert.equal(tries, 6);
  assert.ok(queue.now >= 3_600_000);
  assert.deepEqual(
    queue.store.recovery.map(({ text, code }) => [text, code]),
    [['the words', 'internal_error']],
  );
});

await test('saves that always get 503 do not block the others', async () => {
  const queue = saveQueueOf((id) => (id === 'good' ? fine : failsWith(503)));
  for (const id of ['a', 'b', 'c', 'd', 'e', 'good']) queue.add(id, id);
  for (let pass = 0; pass < 4; pass += 1) {
    await queue.pass();
    queue.now += 300_000;
  }
  assert.deepEqual(await queue.waiting(), ['a', 'b', 'c', 'd', 'e']);
});

await test('two saves that the server cannot process do not hold back the task changes', async () => {
  const store = new FakeStore();
  for (const id of ['a', 'b']) store.enqueue(queuedEntry(id, id, id, null, id));
  const sent: string[] = [];
  const entry = {
    sequence: 1,
    mutationId: 'task-change',
    command: {
      operation: 'purgeTask' as const,
      taskId: 'task',
      body: { mutationId: 'task-change', deviceId: 'device', seenRevision: 1 },
    },
    digest: 'digest',
    refusal: null,
    conflicts: [],
  };
  const local = Object.assign(store, {
    tasks: {
      ...store.tasks,
      list: () => Promise.resolve(sent.length === 0 ? [entry] : []),
      settle: () => Promise.resolve(),
    },
  });
  const outcome = await pushChanges(
    local,
    accountId,
    workspaceId,
    {
      ...stubOperations({
        commit: () => Promise.resolve(failsWith(500)),
        mutationReceipt: () =>
          Promise.resolve({
            ok: true,
            value: { status: 'absent' as const, accepted: null },
          }),
      }),
      sendTask: ({ body }) => {
        sent.push(body.mutationId);
        return Promise.resolve({
          ok: true,
          value: { kind: 'purged', taskId: 'task' },
        });
      },
    },
    testContext([], []),
    noPull,
    noPull,
  );
  assert.equal(outcome, 'deferred');
  assert.deepEqual(sent, ['task-change']);
  // The accepted task change proves that the failures belong to the saves.
  for (const { failed } of store.entries.values())
    assert.deepEqual([failed?.count, failed?.unproved], [1, undefined]);
});

await test('a batch that the server stores after its answer failed parks nothing', async () => {
  const store = new FakeStore();
  store.enqueue(queuedEntry('a', 'rev-a', 'a', null, 'one'));
  store.enqueue(queuedEntry('b', 'rev-b', 'b', null, 'two'));
  let isStored = false;
  const sizes: number[] = [];
  const ops = stubOperations({
    commit: ({ revisions }) => {
      sizes.push(revisions.length);
      if (revisions.length > 1) return Promise.resolve(failsWith(504));
      isStored = true;
      return Promise.resolve({
        ok: false,
        problem: { status: 409, code: 'mutation_reused', fileIds: ['a'] },
      });
    },
    mutationReceipt: (mutationId) =>
      Promise.resolve({
        ok: true,
        value: isStored
          ? {
              status: 'accepted' as const,
              accepted: accepted(mutationId, ['rev-a', 'rev-b'], '9'),
            }
          : { status: 'absent' as const, accepted: null },
      }),
  });
  const outcome = await pushQueue(
    store,
    accountId,
    workspaceId,
    ops,
    testContext([], []),
    noPull,
  );
  assert.equal(outcome, 'done');
  assert.equal(sizes.at(-1), 1);
  assert.deepEqual(
    store.acks.map((result) => result.mutationId),
    ['one', 'two'],
  );
  assert.deepEqual(store.recovery, []);
});

for (const late of ['before', 'after'] as const)
  await test(`a batch that the server stores ${late} its second save failed alone parks nothing`, async () => {
    const store = new FakeStore();
    store.enqueue(queuedEntry('a', 'rev-a', 'a', null, 'one'));
    store.enqueue(queuedEntry('b', 'rev-b', 'b', null, 'two'));
    const batches: string[] = [];
    const asked: string[] = [];
    let isStored = false;
    const ops = {
      ...stubOperations({
        commit: ({ mutationId, revisions }) => {
          if (revisions.length > 1) {
            batches.push(revisions.map(({ id }) => id).join('+'));
            return Promise.resolve(failsWith(504));
          }
          if (mutationId === 'one' && isStored)
            return Promise.resolve({
              ok: false,
              problem: { status: 409, code: 'mutation_reused', fileIds: ['a'] },
            });
          if (mutationId === 'two' && late === 'before') isStored = true;
          return Promise.resolve(failsWith(504));
        },
        mutationReceipt: (mutationId, digest) => {
          asked.push(digest);
          return Promise.resolve({
            ok: true,
            value:
              isStored && digest === batches[0]
                ? {
                    status: 'accepted' as const,
                    accepted: accepted(mutationId, ['rev-a', 'rev-b'], '9'),
                  }
                : { status: 'absent' as const, accepted: null },
          });
        },
      }),
      prepareCommit: ({ revisions }: ChangesetInput) =>
        Promise.resolve(revisions.map(({ id }) => id).join('+')),
    };
    let now = 0;
    const pass = () =>
      pushQueue(
        store,
        accountId,
        workspaceId,
        ops,
        { ...testContext([], []), clock: () => now },
        noPull,
      );
    await pass();
    assert.deepEqual(store.acks, []);
    isStored = true;
    now += 3_600_000;
    await pass();
    assert.deepEqual(await store.pending(accountId, workspaceId), []);
    assert.deepEqual(
      store.acks.map(({ mutationId, revisionIds }) => [
        mutationId,
        revisionIds,
      ]),
      [
        ['one', ['rev-a']],
        ['two', ['rev-b']],
      ],
    );
    assert.equal(new Set(asked).size, 1);
    assert.deepEqual(store.recovery, []);
  });

/**
 * Three saves that failed as one batch, and whose first save fails alone too.
 * The server stores the batch at the moment of the test, and then it refuses
 * each save of it that comes again alone.
 */
function lateBatch() {
  const store = new FakeStore();
  for (const id of ['a', 'b', 'c'])
    store.enqueue(queuedEntry(id, `rev-${id}`, id, null, id));
  const alone: string[] = [];
  const server = {
    isStored: false,
    /** Stores the batch while the server works on this save. */
    storesDuring: '',
  };
  let batch = '';
  const digestOf = ({ revisions }: ChangesetInput): string =>
    revisions.map(({ id }) => id).join('+');
  const ops = {
    ...stubOperations({
      commit: (input) => {
        const { mutationId, revisions } = input;
        if (revisions.length > 1) {
          batch ||= digestOf(input);
          return Promise.resolve(failsWith(504));
        }
        if (alone.at(-1) !== mutationId) alone.push(mutationId);
        if (mutationId === 'later') return Promise.resolve(fine);
        if (server.storesDuring === mutationId) server.isStored = true;
        if (server.isStored)
          return Promise.resolve({
            ok: false,
            problem:
              mutationId === 'a'
                ? { status: 409, code: 'mutation_reused', fileIds: [] }
                : { status: 422, code: 'invalid_graph', fileIds: [] },
          });
        return Promise.resolve(failsWith(504));
      },
      mutationReceipt: (mutationId, digest) =>
        Promise.resolve({
          ok: true,
          value:
            server.isStored && digest === batch
              ? {
                  status: 'accepted' as const,
                  accepted: accepted(
                    mutationId,
                    ['rev-a', 'rev-b', 'rev-c'],
                    '9',
                  ),
                }
              : { status: 'absent' as const, accepted: null },
        }),
    }),
    prepareCommit: (input: ChangesetInput) => Promise.resolve(digestOf(input)),
  };
  let now = 0;
  return {
    store,
    server,
    alone,
    pass: (pull: () => Promise<PushOutcome> = noPull) => {
      now += 3_600_000;
      return pushQueue(
        store,
        accountId,
        workspaceId,
        ops,
        { ...testContext([], []), clock: () => now },
        pull,
      );
    },
    waiting: async () =>
      (await store.pending(accountId, workspaceId)).map(({ input, state }) => [
        input.mutationId,
        state,
      ]),
  };
}

await test('a save of a failed batch goes alone only when the server does not hold the batch', async () => {
  const { store, server, alone, pass, waiting } = lateBatch();
  await pass();
  assert.deepEqual([alone, (await waiting()).length], [['a', 'b'], 3]);
  server.isStored = true;
  alone.length = 0;
  store.enqueue(queuedEntry('d', 'rev-d', 'd', null, 'later'));
  await pass();
  assert.deepEqual(alone, ['later']);
  assert.deepEqual([await waiting(), store.recovery], [[], []]);
});

for (const save of ['a', 'b', 'c'])
  await test(`a batch that the server stores while its save ${save} goes alone parks nothing`, async () => {
    const { store, server, pass, waiting } = lateBatch();
    server.storesDuring = save;
    await pass();
    await pass();
    assert.deepEqual([await waiting(), store.recovery], [[], []]);
  });

await test('a refused save that the feed brings back is not parked', async () => {
  const { store, server, pass, waiting } = lateBatch();
  await pass();
  await store.discardQueueEntry(accountId, 'a');
  await store.discardQueueEntry(accountId, 'b');
  server.isStored = true;
  store.cursors.set(`${accountId}/${workspaceId}`, '9');
  await pass(() => {
    store.acceptedHeads.set('c', 'rev-c');
    return Promise.resolve('done');
  });
  assert.deepEqual([await waiting(), store.recovery], [[], []]);
});

for (const [name, answer] of [
  ['request', failsWith(504)],
  [
    'identity',
    {
      ok: false,
      problem: { status: 409, code: 'mutation_reused', fileIds: [] },
    },
  ],
] as const)
  await test(`a save whose ${name} and receipt always fail lets the others go and gets to the person`, async () => {
    const store = new FakeStore();
    let now = 0;
    const ops = stubOperations({
      commit: ({ mutationId, revisions }) =>
        Promise.resolve(
          revisions.some(({ fileId }) => fileId === 'bad')
            ? answer
            : {
                ok: true,
                value: accepted(
                  mutationId,
                  revisions.map(({ id }) => id),
                  '9',
                ),
              },
        ),
      mutationReceipt: () =>
        Promise.resolve({
          ok: false,
          problem: { status: 503, code: 'unavailable', fileIds: [] },
        }),
    });
    for (const id of ['bad', 'b', 'c'])
      store.enqueue(queuedEntry(id, `rev-${id}`, id, null, id));
    for (let day = 0; day < 8; day += 1) {
      const outcome = await pushQueue(
        store,
        accountId,
        workspaceId,
        ops,
        { ...testContext([], []), clock: () => now },
        noPull,
      );
      assert.notEqual(outcome, 'deferred');
      now += 3_600_000;
      const id = String(day);
      store.enqueue(queuedEntry(id, `rev-${id}`, id, null, id));
    }
    assert.deepEqual(
      store.recovery.map(({ mutationId }) => mutationId),
      ['bad'],
    );
    assert.equal(store.acks.length, 9);
  });

await test('a save that has the identity of another request goes to Needs attention', async () => {
  const queue = saveQueueOf(() => ({
    ok: false,
    problem: { status: 409, code: 'mutation_reused', fileIds: [] },
  }));
  queue.add('a', 'the words');
  assert.equal(await queue.pass(), 'done');
  assert.deepEqual(
    queue.store.recovery.map(({ text, code }) => [text, code]),
    [['the words', 'mutation_reused']],
  );
});

for (const status of [0, 429, 502, 503])
  await test(`a save never leaves the queue for ${String(status)} alone`, async () => {
    const queue = saveQueueOf(() => failsWith(status));
    queue.add('a', 'one');
    queue.add('b', 'two');
    for (let hour = 0; hour < 48; hour += 1) {
      await queue.pass();
      queue.now += 3_600_000;
    }
    assert.deepEqual(await queue.waiting(), ['one', 'two']);
    assert.equal(queue.store.queued()?.failed?.count ?? 0, 0);
  });

const refusals = [
  [400, 'invalid_request'],
  [401, 'unauthenticated'],
  [403, 'forbidden'],
  [404, 'not_found'],
  [409, 'name_in_use'],
  [412, 'stale_head'],
  [413, 'too_large'],
  [413, 'managed_quota_exceeded'],
  [422, 'invalid_graph'],
  [423, 'account_locked'],
  [429, 'rate_limited'],
  [500, 'internal'],
  [503, 'unavailable'],
] as const;

for (const [status, code] of refusals)
  await test(`a save that the server refuses with ${String(status)} ${code} waits before the next try`, async () => {
    const store = new FakeStore();
    store.cursors.set(`${accountId}/${workspaceId}`, '5');
    store.enqueue(queuedEntry('file-a', 'rev-a', '# A\n', null, 'mutation-1'));
    const controller = new AbortController();
    let clock = 0;
    let passes = 0;
    const endAt = 60_000;
    const mostTries = 30;
    const ops = stubOperations({
      verifySession: () => {
        passes += 1;
        if (passes > 200) controller.abort();
        return Promise.resolve({ ok: true as const, value: { accountId } });
      },
      commit: () => {
        if (ops.commitCalls.length > mostTries) controller.abort();
        return Promise.resolve({
          ok: false as const,
          problem: { status, code, fileIds: ['file-a'] },
        });
      },
      mutationReceipt: () =>
        Promise.resolve({
          ok: true as const,
          value: { status: 'absent' as const, accepted: null },
        }),
      changes: (cursor) =>
        Promise.resolve({
          ok: true as const,
          value: { changes: [], nextCursor: cursor },
        }),
    });
    const engine = createSyncEngine(store, accountId, workspaceId, {
      ownerId: 'owner-refusals',
      operations: ops,
      clock: () => clock,
      random: () => 0.5,
      sleep: async (ms) => {
        clock += ms;
        if (clock >= endAt) controller.abort();
        await new Promise((resolve) => setImmediate(resolve));
      },
    });
    // The browser store reports each write of the queue that is no send.
    const reported =
      <Args extends unknown[], Result>(
        write: (...args: Args) => Promise<Result>,
      ) =>
      async (...args: Args): Promise<Result> => {
        const result = await write(...args);
        engine.requestSync();
        return result;
      };
    store.markConflict = reported(store.markConflict.bind(store));
    store.noteFailedTry = reported(store.noteFailedTry.bind(store));
    store.addRecovery = reported(store.addRecovery.bind(store));
    await engine.run(controller.signal);
    assert.ok(clock >= endAt, `no wait after ${String(passes)} passes`);
    assert.ok(ops.commitCalls.length > 0);
    assert.ok(
      ops.commitCalls.length <= mostTries,
      `${String(ops.commitCalls.length)} tries`,
    );
    const kept =
      (await store.pending(accountId, workspaceId)).length +
      store.recovery.length;
    assert.ok(kept > 0, 'the words are gone');
  });

for (const status of [401, 403, 404])
  await test(`a wake during a save that ends with ${String(status)} starts the next try at once`, async () => {
    const store = new FakeStore();
    store.cursors.set(`${accountId}/${workspaceId}`, '5');
    store.enqueue(queuedEntry('file-a', 'rev-a', '# A\n', null, 'mutation-1'));
    const controller = new AbortController();
    let clock = 0;
    const triedAt: number[] = [];
    const ops = stubOperations({
      verifySession: () =>
        Promise.resolve({ ok: true as const, value: { accountId } }),
      commit: async () => {
        triedAt.push(clock);
        if (triedAt.length === 1) engine.requestSync();
        else controller.abort();
        await new Promise((resolve) => setImmediate(resolve));
        return {
          ok: false as const,
          problem: { status, code: 'refused', fileIds: ['file-a'] },
        };
      },
    });
    const engine = createSyncEngine(store, accountId, workspaceId, {
      ownerId: 'owner-late-refusal',
      operations: ops,
      clock: () => clock,
      random: () => 0.5,
      sleep: async (ms) => {
        clock += ms;
        if (clock > 3_600_000) controller.abort();
        await new Promise((resolve) => setImmediate(resolve));
      },
    });
    await engine.run(controller.signal);
    assert.deepEqual(triedAt, [0, 0]);
  });
