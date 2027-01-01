/** Checks how the engine gives back the to-dos that its server lost. */
import assert from 'node:assert/strict';
import test from 'node:test';
import type {
  Task,
  TaskCompletion,
  TaskReturnResult,
} from '@tidynotebook/core';
import { FakeStore } from '../test-data/fake-store.ts';
import { downloadLimitCode } from './failure-codes.ts';
import { pushChanges } from './push.ts';
import type {
  ServerHistory,
  ServiceOutcome,
  SyncContext,
  SyncNotice,
} from './queue.ts';
import type { SnapshotNetwork } from './snapshot.ts';
import type { TaskQueueEntry } from './task-queue.ts';
import type { LostTask, TaskReturnSender } from './task-returns.ts';

const place = ['account-1', 'workspace-1'] as const;
const now = Date.UTC(2026, 9, 3, 12);

const taskOf = (id: string): Task => ({
  id,
  workspaceId: place[1],
  title: id,
  description: '',
  priority: 4,
  position: 'a',
  revision: 3,
  due: null,
  repeat: null,
  occurrenceId: 'first',
  state: 'open',
  assigneeId: null,
  source: null,
  reminders: [],
  createdBy: 'me',
  createdByGrant: null,
  trashedAt: null,
  trashToken: null,
});

const lostOf = (id: string, completions = 0): LostTask => ({
  reopened: [`${id}-back`],
  task: taskOf(id),
  knownAt: new Date(now - 60_000).toISOString(),
  completions: Array.from(
    { length: completions },
    (_, index): TaskCompletion => ({
      id: `${id}-${index}`,
      workspaceId: place[1],
      taskId: id,
      occurrenceId: `${id}-${index}`,
      due: null,
      completedAt: new Date(now - index).toISOString(),
      completedBy: 'me',
      checkedSteps: [0],
    }),
  ),
});

const commandOn = (taskId: string): TaskQueueEntry => ({
  sequence: 1,
  mutationId: `edit-${taskId}`,
  digest: 'digest',
  refusal: null,
  conflicts: [],
  command: {
    operation: 'updateTask',
    taskId,
    body: {
      mutationId: `edit-${taskId}`,
      deviceId: 'device',
      seenRevision: 3,
      command: { kind: 'edit', fields: { title: 'Next' } },
    },
  },
});

const refused = (status: number, code = 'x') => ({
  ok: false as const,
  problem: { status, code, fileIds: [] },
});

type Body = Parameters<TaskReturnSender>[0];
type Answer = ServiceOutcome<readonly TaskReturnResult[]>;

const take = ({ tasks }: Body): Answer => ({
  ok: true,
  value: tasks.map((task) => ({
    taskId: task.id,
    result: task.id.startsWith('same') ? 'unchanged' : 'returned',
    task: taskOf(task.id),
    completionIds: task.completions.map(({ id }) => id),
  })),
});

/** Runs one push over a device that holds `lost` and waiting commands. */
async function push(
  facts: {
    readonly lost?: readonly LostTask[];
    readonly commands?: readonly TaskQueueEntry[];
    readonly history?: ServerHistory | undefined;
    readonly answer?: (body: Body) => Answer;
    /** What the server answers when the device reads the feed. */
    readonly feed?: Awaited<ReturnType<SnapshotNetwork['changes']>>;
    readonly mayWrite?: boolean | undefined;
    /** The to-dos whose loss the device sees when it reads the feed. */
    readonly found?: readonly LostTask[];
    /** Whether the answer to a command can come from the loss of its to-do. */
    readonly isDoubtful?: boolean;
    readonly kind?: 'applied' | 'unchanged';
  } = {},
) {
  const store = new FakeStore();
  store.cursors.set(place.join('/'), '5');
  store.lostTasks = facts.lost ?? [];
  store.tasks.askAgain = () => Promise.resolve(facts.isDoubtful ?? false);
  store.tasks.showServed = () => {
    steps.push('show served');
    return Promise.resolve();
  };
  const steps: string[] = [];
  const settled = new Set<string>();
  store.tasks.list = () =>
    Promise.resolve(
      (facts.commands ?? []).filter((entry) => !settled.has(entry.mutationId)),
    );
  store.tasks.settle = (_account, _workspace, { mutationId }) => {
    settled.add(mutationId);
    return Promise.resolve();
  };
  const bodies: Body[] = [];
  const notices: SyncNotice[] = [];
  const history = 'history' in facts ? facts.history : { isUnchecked: false };
  const ctx: SyncContext = {
    signal: new AbortController().signal,
    sleep: () => Promise.resolve(),
    random: () => 0,
    id: () => 'id',
    clock: () => now,
    announce: (notice) => notices.push(notice),
    history: history && {
      mayWrite: () => ('mayWrite' in facts ? facts.mayWrite : true),
      ...history,
    },
  };
  const unexpected = () => Promise.reject(new Error('unexpected'));
  const operations: Parameters<typeof pushChanges>[3] = {
    start: unexpected,
    page: unexpected,
    revision: unexpected,
    checkVersions: unexpected,
    changes: () => {
      steps.push('check');
      if (facts.found && ctx.history) {
        store.lostTasks = facts.found;
        ctx.history.lostTasks = 'found';
      }
      return Promise.resolve(
        facts.feed ?? { ok: true, value: { changes: [], nextCursor: '5' } },
      );
    },
    returnTasks: (body) => {
      steps.push(`return ${body.tasks.map(({ id }) => id).join(' ')}`);
      bodies.push(body);
      return Promise.resolve((facts.answer ?? take)(body));
    },
    prepareCommit: unexpected,
    commit: unexpected,
    mutationReceipt: unexpected,
    sendTask: (command) => {
      steps.push(command.body.mutationId);
      return Promise.resolve({
        ok: true,
        value: {
          kind: facts.kind ?? 'unchanged',
          task: taskOf('x'),
          conflicts: [],
        },
      });
    },
  };
  const outcome = await pushChanges(
    store,
    ...place,
    operations,
    ctx,
    () => Promise.reject(new Error('unexpected pull')),
    () => Promise.resolve('done'),
  );
  return {
    outcome,
    steps,
    bodies,
    history: ctx.history,
    left: store.lostTasks.map(({ task }) => task.id),
    notices: notices.filter(({ kind }) => kind !== 'retry'),
  };
}

await test('lost to-dos go before the waiting commands, and the notice counts the returned ones', async () => {
  const run = await push({
    lost: [lostOf('a', 1), lostOf('same')],
    commands: [commandOn('a')],
  });
  assert.equal(run.outcome, 'done');
  assert.deepEqual(run.steps, ['return a same', 'edit-a']);
  assert.deepEqual(run.notices, [
    { kind: 'tasks-returned', count: 1, kept: 0 },
  ]);
  assert.equal(run.history?.lostTasks, 'none');
  const [first] = run.bodies[0]?.tasks ?? [];
  assert.equal(run.bodies[0]?.deviceId, 'device-test');
  assert.equal(first?.knownFor, 60_000);
  assert.deepEqual(first.reopened, ['a-back']);
  assert.deepEqual(Object.keys(first?.completions[0] ?? {}), [
    'id',
    'occurrenceId',
    'due',
    'completedAt',
    'checkedSteps',
  ]);
  assert.equal('createdBy' in (first ?? {}), false);
});

await test('a false alarm gives no notice, and the engine does not look again', async () => {
  const alarm = await push({ lost: [lostOf('same')] });
  assert.deepEqual(alarm.notices, []);
  const quiet = await push({
    lost: [lostOf('a')],
    history: { isUnchecked: false, lostTasks: 'none' },
  });
  assert.deepEqual(quiet.steps, []);
});

await test('the notice counts the to-dos that the server did not take', async () => {
  const { notices, left } = await push({
    lost: [lostOf('a'), lostOf('b'), lostOf('c')],
    answer: ({ tasks }) => ({
      ok: true,
      value: tasks.map(({ id }) => ({
        taskId: id,
        result: id === 'a' ? 'expired' : id === 'b' ? 'refused' : 'purged',
      })),
    }),
  });
  assert.deepEqual(notices, [{ kind: 'tasks-returned', count: 0, kept: 2 }]);
  assert.deepEqual(left, []);
});

await test('one request takes 20 to-dos and 100 completions of each', async () => {
  const many = Array.from({ length: 25 }, (_, index) => lostOf(`t${index}`));
  const run = await push({ lost: [lostOf('long', 130), ...many] });
  assert.deepEqual(
    run.bodies.map(({ tasks }) => tasks.length),
    [20, 6, 1],
  );
  const sent = run.bodies.map(({ tasks }) =>
    tasks.flatMap(({ completions }) => completions.map(({ id }) => id)),
  );
  assert.deepEqual(
    sent.map(({ length }) => length),
    [100, 0, 30],
  );
  assert.equal(new Set(sent.flat()).size, 130);
  assert.deepEqual(run.left, []);
  // A to-do that goes in two requests counts one time.
  assert.deepEqual(run.notices, [
    { kind: 'tasks-returned', count: 26, kept: 0 },
  ]);
});

await test('the commands of a to-do wait until its last completions are back', async () => {
  let requests = 0;
  const run = await push({
    lost: [lostOf('long', 130), lostOf('short')],
    commands: [commandOn('long'), commandOn('short')],
    answer: (body) =>
      (requests += 1) === 1 ? take(body) : refused(503, 'busy'),
  });
  assert.equal(run.outcome, 'held');
  assert.deepEqual(run.steps, [
    'return long short',
    'return long',
    'edit-short',
  ]);
  assert.deepEqual(run.left, ['long']);
  assert.equal(run.history?.lostTasks, 'waits');
  assert.deepEqual(run.notices, [
    { kind: 'tasks-returned', count: 1, kept: 0 },
  ]);
});

await test('a bad to-do does not hold back the others of its group', async () => {
  for (const [status, left, outcome] of [
    [400, [], 'done'],
    [500, ['bad'], 'held'],
  ] as const) {
    const run = await push({
      lost: [lostOf('a'), lostOf('bad'), lostOf('b')],
      commands: [commandOn('bad'), commandOn('b')],
      answer: (body) =>
        body.tasks.some(({ id }) => id === 'bad')
          ? refused(status)
          : take(body),
    });
    assert.deepEqual(run.left, left);
    assert.equal(run.outcome, outcome);
    // The command of a to-do that waits must not go before it.
    assert.equal(run.steps.includes('edit-bad'), left.length === 0);
    assert.equal(run.steps.includes('edit-b'), true);
    assert.deepEqual(run.notices, [
      { kind: 'tasks-returned', count: 2, kept: 1 - left.length },
    ]);
  }
});

await test('a member who can only read keeps the to-dos and sends nothing', async () => {
  const known = await push({
    lost: [lostOf('a')],
    commands: [commandOn('a')],
    mayWrite: false,
  });
  assert.deepEqual(known.steps, ['show served']);
  assert.deepEqual(known.left, ['a']);
  const early = await push({ lost: [lostOf('a')], mayWrite: undefined });
  assert.deepEqual(early.steps, []);
  // The role can change before this tab knows it.
  const late = await push({
    lost: [lostOf('a')],
    commands: [commandOn('a')],
    answer: () => refused(403, 'forbidden'),
  });
  assert.deepEqual(late.steps, ['return a']);
  assert.deepEqual(late.left, ['a']);
  assert.deepEqual(late.notices, []);
});

await test('no connection, an ended session and a locked account keep the to-dos', async () => {
  for (const [answer, outcome] of [
    [refused(401), 'paused'],
    [refused(404, 'route_not_found'), 'deferred'],
    [refused(423, 'account_locked'), 'done'],
  ] as const) {
    const run = await push({
      lost: [lostOf('a')],
      commands: [commandOn('a')],
      answer: () => answer,
    });
    assert.equal(run.outcome, outcome);
    assert.deepEqual(run.left, ['a']);
    assert.equal(run.steps.includes('edit-a'), false);
  }
});

await test('a busy server gets the same group later, after the time that it names', async () => {
  const busy = (status: number, retryAfterMs?: number): Answer => ({
    ok: false,
    problem: {
      status,
      code: 'x',
      fileIds: [],
      ...(retryAfterMs && { retryAfterMs }),
    },
  });
  for (const [answer, wait] of [
    [busy(503, 9000), 9000],
    [busy(429), 5000],
    [busy(429, 3_600_000), 60_000],
  ] as const) {
    const run = await push({
      lost: [lostOf('a'), lostOf('b')],
      commands: [commandOn('a'), commandOn('c')],
      answer: () => answer,
    });
    assert.equal(run.outcome, 'held');
    assert.deepEqual(run.steps, ['return a b', 'edit-c']);
    assert.deepEqual(run.left, ['a', 'b']);
    assert.equal(run.history?.returnsAt, now + wait);
  }
  const waits = await push({
    lost: [lostOf('a')],
    commands: [commandOn('a'), commandOn('c')],
    history: { isUnchecked: false, returnsAt: now + 1 },
  });
  assert.deepEqual(waits.steps, ['edit-c']);
  assert.equal(waits.outcome, 'held');
});

await test('a command that changed nothing goes again after the server has the to-do back', async () => {
  const run = await push({
    commands: [commandOn('a')],
    found: [lostOf('a')],
    isDoubtful: true,
  });
  assert.deepEqual(run.steps, ['edit-a', 'check', 'return a', 'edit-a']);
  assert.equal(run.outcome, 'done');
  const quiet = await push({ commands: [commandOn('a')], isDoubtful: true });
  assert.deepEqual(quiet.steps, ['edit-a', 'check', 'edit-a']);
  const off = await push({
    commands: [commandOn('a')],
    history: undefined,
    isDoubtful: true,
  });
  assert.deepEqual(off.steps, ['edit-a']);
  const applied = await push({
    commands: [commandOn('a')],
    isDoubtful: true,
    kind: 'applied',
  });
  assert.deepEqual(applied.steps, ['edit-a']);
});

await test('after a new connection, a waiting command goes when the feed was read', async () => {
  const history = () => ({ isUnchecked: true });
  const read = await push({ commands: [commandOn('a')], history: history() });
  assert.deepEqual(read.steps, ['check', 'edit-a']);
  for (const [feed, outcome, steps] of [
    [refused(401), 'paused', ['check']],
    [refused(400), 'held', ['check', 'check']],
    // The device still sends when it can get no snapshot until next month.
    [refused(429, downloadLimitCode), 'done', ['check', 'edit-a']],
  ] as const) {
    const run = await push({
      commands: [commandOn('a')],
      history: history(),
      feed,
    });
    assert.equal(run.outcome, outcome);
    assert.deepEqual(run.steps, steps);
  }
  const quiet = await push({ history: history() });
  assert.deepEqual(quiet.steps, []);
});

await test('with the option off, the commands go as before', async () => {
  const run = await push({
    lost: [lostOf('a')],
    commands: [commandOn('a')],
    history: undefined,
  });
  assert.deepEqual(run.steps, ['edit-a']);
  assert.deepEqual(run.left, ['a']);
});
