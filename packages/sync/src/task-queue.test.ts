import assert from 'node:assert/strict';
import test from 'node:test';
import {
  pushTaskQueue,
  taskCommandDigest,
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
  const entries: TaskQueueEntry[] = await Promise.all(
    [create, complete].map(async (command, index) => ({
      command,
      digest: await taskCommandDigest('workspace', command),
      sequence: index,
      mutationId: command.body.mutationId,
      refusal: null,
      conflicts: [],
    })),
  );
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
    ),
    'done',
  );
  assert.deepEqual(sent, [
    entries[0]?.digest,
    entries[0]?.digest,
    entries[1]?.digest,
  ]);
  assert.deepEqual(settled, ['first', 'second']);
});
