import assert from 'node:assert/strict';
import test from 'node:test';
import { taskCommandDigest } from './task-digest.ts';
import {
  pushTaskQueue,
  type QueuedTaskCommand,
  type TaskQueueEntry,
} from './task-queue.ts';
import type { SyncContext } from './queue.ts';

await test('a lost create answer replays the same body before the next occurrence command', async () => {
  const create: QueuedTaskCommand = {
    operation: 'createTask',
    body: {
      id: 'task',
      deviceId: 'device',
      mutationId: 'first',
      occurrenceId: 'occurrence',
      title: 'Pay rent',
      position: 'a',
    },
  };
  const complete: QueuedTaskCommand = {
    operation: 'completeTask',
    taskId: 'task',
    body: {
      deviceId: 'device',
      mutationId: 'second',
      seenRevision: 1,
      occurrenceId: 'occurrence',
      completionId: 'completion',
    },
  };
  const pending: TaskQueueEntry[] = await Promise.all(
    [create, complete].map(async (command, index) => ({
      command,
      digest: await taskCommandDigest('workspace', command),
      sequence: index,
      mutationId: command.body.mutationId,
      refusal: null,
      conflicts: [],
    })),
  );
  const entries: TaskQueueEntry[] = [
    {
      sequence: -1,
      mutationId: 'acknowledged',
      digest: 'acknowledged-digest',
      command: {
        operation: 'purgeTask',
        taskId: 'old-task',
        body: {
          mutationId: 'acknowledged',
          deviceId: 'device',
          seenRevision: 2,
        },
      },
      refusal: null,
      conflicts: [],
      accepted: { kind: 'purged', taskId: 'old-task' },
    },
    ...pending,
  ];
  const sent: string[] = [],
    settled: string[] = [];
  const context: SyncContext = {
    signal: new AbortController().signal,
    random: () => 0,
    id: () => 'id',
    sleep: () => Promise.resolve(),
    announce: () => {},
  };
  assert.equal(
    await pushTaskQueue(
      {
        list: () => Promise.resolve(entries),
        release: () => Promise.resolve(null),
        settle: (_account, _workspace, entry) => {
          settled.push(entry.mutationId);
          return Promise.resolve();
        },
      },
      'account',
      'workspace',
      async (command) => {
        sent.push(await taskCommandDigest('workspace', command));
        if (sent.length === 1) throw new TypeError('Connection lost');
        return { ok: true, value: { kind: 'refused', reason: 'invalid' } };
      },
      context,
      () => Promise.resolve('done'),
    ),
    'done',
  );
  assert.deepEqual(sent, [
    pending[0]?.digest,
    pending[0]?.digest,
    pending[1]?.digest,
  ]);
  assert.deepEqual(settled, ['first', 'second']);
});

await test('a refused task write goes to Needs attention only while the workspace can be read', async () => {
  const command: QueuedTaskCommand = {
    operation: 'purgeTask',
    taskId: 'task',
    body: { deviceId: 'device', mutationId: 'purge', seenRevision: 3 },
  };
  const entry = {
    command,
    mutationId: 'purge',
    sequence: 1,
    digest: 'digest',
    refusal: null,
    conflicts: [],
  };
  for (const access of ['done', 'access-lost', 'deferred', 'paused'] as const) {
    const refused: string[] = [];
    const outcome = await pushTaskQueue(
      {
        list: () => Promise.resolve([entry]),
        release: () => Promise.resolve(null),
        settle: (_account, _workspace, row) => {
          refused.push(row.mutationId);
          return Promise.resolve();
        },
      },
      'account',
      'workspace',
      () =>
        Promise.resolve({
          ok: false,
          problem: { status: 403, code: 'forbidden', fileIds: [] },
        }),
      {
        signal: new AbortController().signal,
        random: () => 0,
        id: () => 'id',
        sleep: () => Promise.resolve(),
        announce: () => {},
      },
      () => Promise.resolve(access),
    );
    assert.equal(outcome, access);
    assert.deepEqual(refused, access === 'done' ? ['purge'] : []);
  }
});

await test('a command that follows another one is sent as the store releases it', async () => {
  const entryOf = (mutationId: string, seenRevision: number) => ({
    command: {
      operation: 'restoreTask' as const,
      taskId: 'task',
      body: { deviceId: 'device', mutationId, seenRevision },
    },
    mutationId,
    sequence: seenRevision,
    digest: `${mutationId}-${seenRevision}`,
    refusal: null,
    conflicts: [],
  });
  const entries: TaskQueueEntry[] = [
    { ...entryOf('released', 1), follows: 'first' },
    { ...entryOf('waiting', 2), follows: 'second' },
    entryOf('alone', 3),
  ];
  const sent: unknown[] = [],
    settled: string[] = [];
  await pushTaskQueue(
    {
      list: () => Promise.resolve(entries),
      release: (_account, _workspace, { mutationId }) =>
        Promise.resolve(
          mutationId === 'released' ? entryOf('released', 7) : null,
        ),
      settle: (_account, _workspace, { digest }) => {
        settled.push(digest);
        return Promise.resolve();
      },
    },
    'account',
    'workspace',
    (command) => {
      sent.push(command.body);
      return Promise.resolve({
        ok: true,
        value: { kind: 'refused', reason: 'invalid' },
      });
    },
    {
      signal: new AbortController().signal,
      random: () => 0,
      id: () => 'id',
      sleep: () => Promise.resolve(),
      announce: () => {},
    },
    () => Promise.resolve('done'),
  );
  assert.deepEqual(sent, [
    { deviceId: 'device', mutationId: 'released', seenRevision: 7 },
    { deviceId: 'device', mutationId: 'alone', seenRevision: 3 },
  ]);
  assert.deepEqual(settled, ['released-7', 'alone-3']);
});
