import assert from 'node:assert/strict';
import test from 'node:test';
import { FakeStore } from '../test-data/fake-store.ts';
import type { QueueEntry } from './local-port.ts';
import { pushChanges } from './push.ts';
import type { SnapshotNetwork } from './snapshot.ts';
import type { Problem, QueueNetwork } from './queue.ts';
import type { TaskQueueEntry } from './task-queue.ts';

const place = ['me', 'area'] as const;

const saveOf = (id: string): QueueEntry => ({
  accountId: 'me',
  state: 'pending',
  digest: null,
  errorCode: null,
  input: {
    workspaceId: 'area',
    mutationId: id,
    deviceId: 'device',
    expectedHeads: { [id]: null },
    revisions: [
      {
        id: `${id} version`,
        fileId: id,
        parents: [],
        path: `${id}.md`,
        deleted: false,
        content: {
          kind: 'markdown',
          document: {
            work: { kind: 'update', update: new TextEncoder().encode(id) },
            epoch: 1,
            observed: new Uint8Array(),
          },
        },
        clientTime: '2026-12-25T10:00:00.000Z',
        message: null,
        restoredFrom: null,
      },
    ],
  },
});

const taskOf = (id: string, sequence: number): TaskQueueEntry => ({
  sequence,
  mutationId: id,
  command: {
    operation: 'purgeTask',
    taskId: id,
    body: { mutationId: id, deviceId: 'device', seenRevision: 1 },
  },
  digest: id,
  refusal: null,
  conflicts: [],
});

/**
 * One push of five task commands. `during` runs while the server answers a
 * command, and `refusal` is the answer to each save.
 */
async function push(
  saves: readonly string[],
  during: (task: string, store: FakeStore) => void,
  refusal: (id: string) => Problem | null = () => null,
) {
  const store = new FakeStore();
  for (const id of saves) store.enqueue(saveOf(id));
  let tasks = ['1', '2', '3', '4', '5'].map(taskOf);
  const sent: string[] = [];
  const local = Object.assign(store, {
    tasks: {
      ...store.tasks,
      list: () => Promise.resolve(tasks),
      settle: (_account: string, _workspace: string, entry: TaskQueueEntry) => {
        tasks = tasks.filter((task) => task !== entry);
        return Promise.resolve();
      },
      noteFailedTry: (
        _account: string,
        _workspace: string,
        entry: TaskQueueEntry,
        failed: TaskQueueEntry['failed'],
      ) => {
        tasks = tasks.map((task) =>
          task === entry && failed ? { ...task, failed } : task,
        );
        return Promise.resolve();
      },
    },
  });
  const unexpected = () => Promise.reject(new Error('Unexpected read'));
  const network: QueueNetwork & SnapshotNetwork = {
    start: unexpected,
    page: unexpected,
    revision: unexpected,
    changes: unexpected,
    prepareCommit: ({ mutationId }) => Promise.resolve(mutationId),
    mutationReceipt: () =>
      Promise.resolve({
        ok: true,
        value: { status: 'absent', accepted: null },
      }),
    commit: ({ mutationId, revisions }) => {
      // The app repeats a request that got a server error.
      if (sent.at(-1) !== mutationId) sent.push(mutationId);
      const problem = refusal(mutationId);
      return Promise.resolve(
        problem === null
          ? {
              ok: true,
              value: {
                mutationId,
                revisionIds: revisions.map(({ id }) => id),
                revisions: [],
                cursor: '1',
                superseded: [],
              },
            }
          : { ok: false, problem },
      );
    },
  };
  const outcome = await pushChanges(
    local,
    ...place,
    {
      ...network,
      sendTask: ({ body: { mutationId } }) => {
        sent.push(mutationId);
        during(mutationId, store);
        return Promise.resolve({
          ok: true,
          value: { kind: 'purged', taskId: mutationId },
        });
      },
    },
    {
      signal: new AbortController().signal,
      sleep: () => Promise.resolve(),
      random: () => 0,
      id: () => 'id',
      announce: () => {},
    },
    () => Promise.resolve('done'),
    () => Promise.resolve('done'),
  );
  return { outcome, sent: sent.join(' '), waiting: tasks.length };
}

await test('a save that comes while the tasks go is the next request', async () => {
  const pushed = await push(['old'], (task, store) => {
    if (task === '2') store.enqueue(saveOf('new'));
    if (task === '4') store.enqueue(saveOf('newer'));
  });
  assert.deepEqual(pushed, {
    outcome: 'done',
    sent: 'old 1 2 new 3 4 newer 5',
    waiting: 0,
  });
});

await test('a save that the server leaves in the queue does not come before each task', async () => {
  const pushed = await push(
    ['large'],
    (task, store) => {
      if (task === '2') store.enqueue(saveOf('new'));
    },
    () => ({ status: 413, code: 'quota_exceeded', fileIds: [] }),
  );
  assert.equal(pushed.sent, 'large 1 2 3 4 5');
  assert.equal(pushed.waiting, 0);
});

await test('a save that fails while the tasks go is tried one time in the pass', async () => {
  const pushed = await push(
    [],
    (task, store) => {
      if (task === '2') store.enqueue(saveOf('new'));
    },
    () => ({ status: 500, code: 'internal_error', fileIds: [] }),
  );
  assert.deepEqual(pushed, {
    outcome: 'held',
    sent: '1 2 new 3 4 5',
    waiting: 0,
  });
});
