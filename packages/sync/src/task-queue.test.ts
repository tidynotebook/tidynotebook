import assert from 'node:assert/strict';
import test from 'node:test';
import { taskCommandDigest } from './task-digest.ts';
import {
  pushTaskQueue,
  type QueuedTaskCommand,
  type TaskQueueEntry,
  type TaskSender,
} from './task-queue.ts';
import type { PushOutcome, SyncContext } from './queue.ts';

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
        noteFailedTry: () => Promise.reject(new Error('Unexpected failure')),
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
        noteFailedTry: () => Promise.reject(new Error('Unexpected failure')),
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

type SendAnswer = Awaited<ReturnType<TaskSender>>;
const minute = 60_000;

const failedWith = (status: number, code = 'internal_error'): SendAnswer => ({
  ok: false,
  problem: { status, code, fileIds: [] },
});

const createOf = (id: string): QueuedTaskCommand => ({
  operation: 'createTask',
  body: {
    id,
    deviceId: 'device',
    mutationId: `create-${id}`,
    occurrenceId: 'occurrence',
    title: `Title of ${id}`,
    position: 'a',
  },
});

const titleOf = (taskId: string, title: string): QueuedTaskCommand => ({
  operation: 'updateTask',
  taskId,
  body: {
    deviceId: 'device',
    mutationId: `${title}-${taskId}`,
    command: { kind: 'edit', fields: { title } },
  },
});

/** A task queue in memory, with a clock and a server that answers by command. */
function taskQueueOf(
  commands: readonly QueuedTaskCommand[],
  answer: (mutationId: string) => SendAnswer,
) {
  const rows = new Map<string, TaskQueueEntry>();
  const state: { now: number; sent: string[]; rows: typeof rows } = {
    now: 0,
    sent: [],
    rows,
  };
  const pass = (): Promise<PushOutcome> => {
    state.sent = [];
    return pushTaskQueue(
      {
        list: () => Promise.resolve([...rows.values()]),
        release: (_account, _workspace, entry) => Promise.resolve(entry),
        settle: (_account, _workspace, { mutationId }, settled) => {
          const row = rows.get(mutationId);
          if (row && 'kind' in settled && settled.kind === 'refused')
            rows.set(mutationId, { ...row, refusal: settled.reason });
          else rows.delete(mutationId);
          return Promise.resolve();
        },
        noteFailedTry: (_account, _workspace, { mutationId }, failed) => {
          const row = rows.get(mutationId);
          if (row) rows.set(mutationId, { ...row, failed });
          return Promise.resolve();
        },
      },
      'account',
      'workspace',
      ({ body }) => {
        if (state.sent.at(-1) !== body.mutationId)
          state.sent.push(body.mutationId);
        return Promise.resolve(answer(body.mutationId));
      },
      {
        signal: new AbortController().signal,
        clock: () => state.now,
        random: () => 0,
        id: () => 'id',
        sleep: () => Promise.resolve(),
        announce: () => {},
      },
      () => Promise.resolve('done'),
    );
  };
  const add = (command: QueuedTaskCommand): void => {
    const { mutationId } = command.body;
    rows.set(mutationId, {
      command,
      sequence: rows.size + 1,
      mutationId,
      digest: `digest-${mutationId}`,
      refusal: null,
      conflicts: [],
    });
  };
  commands.forEach(add);
  return Object.assign(state, { pass, add });
}

const accepted: SendAnswer = {
  ok: true,
  value: { kind: 'purged', taskId: 'task' },
};

await test('a command that the server cannot process holds back only its own task', async () => {
  const queue = taskQueueOf(
    [createOf('bad'), titleOf('bad', 'new'), createOf('good')],
    (id) => (id === 'create-bad' ? failedWith(500) : accepted),
  );
  assert.equal(await queue.pass(), 'held');
  assert.deepEqual(queue.sent, ['create-bad', 'create-good']);
  assert.deepEqual([...queue.rows.keys()], ['create-bad', 'new-bad']);
});

await test('a command that alone fails again and again goes to Needs attention with its words', async () => {
  const bad = titleOf('bad', 'words');
  const later = titleOf('bad', 'later');
  const queue = taskQueueOf([bad, later], (id) =>
    id === 'words-bad' ? failedWith(500) : accepted,
  );
  const triedAt: number[] = [];
  while (queue.rows.get('words-bad')?.refusal === null) {
    queue.add(createOf(`good-${String(queue.now)}`));
    await queue.pass();
    if (queue.sent.includes('words-bad')) triedAt.push(queue.now / minute);
    assert.ok(queue.now < 600 * minute, 'the command never left the queue');
    queue.now += minute / 4;
  }
  assert.equal(triedAt.length, 6);
  assert.ok(Number(triedAt.at(-1)) >= 60);
  const row = queue.rows.get('words-bad');
  assert.equal(row?.refusal, 'internal_error');
  assert.deepEqual(row?.command, bad);
  // The later change names a revision that the server does not have.
  await queue.pass();
  assert.deepEqual([...queue.rows.keys()], ['words-bad', 'later-bad']);
  assert.equal(queue.rows.get('later-bad')?.refusal, null);
});

await test('a server that fails every write parks nothing, and all goes when it is back', async () => {
  let isBroken = true;
  const ids = Array.from({ length: 12 }, (_, index) => `t${String(index)}`);
  const queue = taskQueueOf(ids.map(createOf), () =>
    isBroken ? failedWith(500) : accepted,
  );
  for (; queue.now < 48 * 60 * minute; queue.now += minute) await queue.pass();
  assert.equal(queue.rows.size, ids.length);
  for (const { refusal, failed } of queue.rows.values()) {
    assert.equal(refusal, null);
    assert.ok((failed?.count ?? 0) <= 5);
  }
  isBroken = false;
  while (queue.sent.length === 0) {
    queue.now += minute;
    await queue.pass();
  }
  assert.equal(queue.rows.size, 0);
});

for (const [name, answer] of [
  ['a dead connection', failedWith(0, 'transport_failed')],
  ['a rate limit', failedWith(429, 'rate_limited')],
  ['a server that is down', failedWith(503, 'storage_unavailable')],
  ['a proxy with no server', failedWith(502, 'unexpected_response')],
  ['a locked account', failedWith(423, 'account_locked')],
] as const)
  await test(`${name} never counts against a command`, async () => {
    const queue = taskQueueOf([createOf('a'), createOf('b')], () => answer);
    for (let hour = 0; hour < 48; hour += 1) {
      await queue.pass();
      queue.now += 60 * minute;
    }
    for (const row of queue.rows.values()) {
      assert.equal(row.refusal, null);
      assert.equal(row.failed?.count ?? 0, 0);
    }
    assert.equal(queue.rows.size, 2);
  });

await test('a 503 counts against a command only when the server accepts another one', async () => {
  const queue = taskQueueOf([createOf('slow'), createOf('good')], (id) =>
    id === 'create-slow' ? failedWith(503, 'storage_unavailable') : accepted,
  );
  const failed = () => queue.rows.get('create-slow')?.failed;
  assert.equal(await queue.pass(), 'held');
  assert.equal(queue.rows.has('create-good'), false);
  assert.deepEqual(failed(), {
    count: 1,
    proved: 1,
    at: new Date(0).toISOString(),
  });
  queue.now += minute;
  await queue.pass();
  assert.equal(failed()?.proved, 1);
  // The command that failed goes last, and the proof came before it.
  queue.now += minute;
  queue.add(createOf('fine'));
  await queue.pass();
  assert.deepEqual(queue.sent, ['create-fine', 'create-slow']);
  assert.equal(failed()?.proved, 2);
});

for (const status of [500, 503])
  await test(`a long time with only ${String(status)} uses no try of a command`, async () => {
    let isDown = true;
    const queue = taskQueueOf([createOf('slow'), createOf('good')], (id) =>
      isDown || id === 'create-slow'
        ? failedWith(status, 'storage_unavailable')
        : accepted,
    );
    for (; queue.now < 180 * minute; queue.now += minute) await queue.pass();
    assert.equal(queue.rows.get('create-slow')?.failed?.proved, undefined);
    isDown = false;
    await queue.pass();
    queue.now += 60 * minute;
    await queue.pass();
    const slow = queue.rows.get('create-slow');
    assert.equal(queue.rows.has('create-good'), false);
    assert.equal(slow?.refusal, null);
    assert.ok((slow.failed?.proved ?? 0) <= 2);
  });

await test('commands that always get 503 do not block the others', async () => {
  const slow = ['a', 'b', 'c', 'd', 'e'];
  const queue = taskQueueOf([...slow, 'good'].map(createOf), (id) =>
    id === 'create-good' ? accepted : failedWith(503, 'storage_unavailable'),
  );
  for (let pass = 0; pass < 3; pass += 1) {
    await queue.pass();
    queue.now += 5 * minute;
  }
  assert.equal(queue.rows.has('create-good'), false);
  assert.equal(queue.rows.size, slow.length);
});

await test('one pass stops after two commands that the server cannot process', async () => {
  const queue = taskQueueOf(['a', 'b', 'c', 'd'].map(createOf), () =>
    failedWith(500),
  );
  assert.equal(await queue.pass(), 'deferred');
  assert.deepEqual(queue.sent, ['create-a', 'create-b']);
});

await test('emptying the trash waits for the commands of each task that it names', async () => {
  const empty: QueuedTaskCommand = {
    operation: 'emptyTaskTrash',
    body: {
      mutationId: 'empty',
      deviceId: 'device',
      entries: ['good', 'bad'].map((taskId) => ({ taskId, trashToken: 't' })),
    },
  };
  const queue = taskQueueOf(
    [titleOf('bad', 'new'), empty, titleOf('good', 'new')],
    (id) => (id === 'new-bad' ? failedWith(500) : accepted),
  );
  await queue.pass();
  assert.deepEqual(queue.sent, ['new-bad']);
});

await test('the changes of a task wait while its creation needs attention', async () => {
  const queue = taskQueueOf([createOf('bad'), titleOf('bad', 'new')], (id) =>
    id === 'create-bad' ? failedWith(422, 'invalid_content') : accepted,
  );
  assert.equal(await queue.pass(), 'done');
  await queue.pass();
  assert.deepEqual(queue.sent, []);
  assert.equal(queue.rows.get('new-bad')?.refusal, null);
});

await test('the undo of a command that the server failed to process waits with it', async () => {
  const queue = taskQueueOf(
    [titleOf('task', 'change'), titleOf('task', 'undo')],
    () => failedWith(500),
  );
  const undo = queue.rows.get('undo-task');
  assert.ok(undo);
  queue.rows.set('undo-task', { ...undo, follows: 'change-task' });
  for (const refusal of [null, 'internal_error']) {
    await queue.pass();
    assert.equal(queue.sent.includes('undo-task'), false);
    const change = queue.rows.get('change-task');
    assert.ok(change?.failed);
    queue.rows.set('change-task', { ...change, refusal });
  }
  assert.equal(queue.rows.size, 2);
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
      noteFailedTry: () => Promise.reject(new Error('Unexpected failure')),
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
