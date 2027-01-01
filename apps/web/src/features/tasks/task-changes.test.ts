import assert from 'node:assert/strict';
import test from 'node:test';
import type { Task } from '@tidynotebook/core';
import { openLocalStore } from '@tidynotebook/storage-browser';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { Window } from 'happy-dom';
import { checkStep, taskSteps } from '../../lib/task-steps.ts';
import { createTaskChanges } from './task-changes.ts';
import { createTaskCommands } from './task-commands.ts';
import type { ChangeUndo } from './use-change-notice.ts';

const page = new Window({ url: 'https://notes.example' });
for (const [name, value] of Object.entries({
  document: page.document,
  CSS: page.CSS,
  requestAnimationFrame: (run: () => void) => setTimeout(run),
}))
  Object.defineProperty(globalThis, name, { value, configurable: true });

const task: Task = {
  id: 'a',
  title: 'Send the drawings',
  description: '',
  workspaceId: 'workspace',
  position: 'b',
  occurrenceId: '4a39f077-7946-4cf4-a19b-42b76605a729',
  revision: 3,
  state: 'open',
  assigneeId: null,
  createdBy: 'owner',
  createdByGrant: null,
  due: { date: '2030-12-02' },
  repeat: null,
  priority: 4,
  reminders: [],
  source: null,
  trashedAt: null,
  trashToken: null,
};
const second: Task = { ...task, id: 'b', title: 'Call', priority: 1 };
const third: Task = {
  ...task,
  id: 'c',
  title: 'Pay',
  due: { date: '2030-12-01', time: '09:00' },
};

/** The changes on this device, and the message that the person sees last. */
async function setUp(
  tasks: readonly Task[],
  /** The tasks that this device cannot save now. */
  refused = new Set<string>(),
) {
  const store = await openLocalStore('https://notes.example.test', {
    indexedDB: new IDBFactory(),
    IDBKeyRange,
  });
  await store.tasks.cacheOpenTasks('me', 'workspace', tasks);
  const roles = new Map([['workspace', 'owner' as const]]);
  const shown: { text: string; undo: ChangeUndo | undefined }[] = [];
  const failures: unknown[] = [];
  const commands = createTaskCommands({
    deviceId: 'device',
    roles,
    enqueue: (workspaceId, command, follows) =>
      'taskId' in command && refused.has(command.taskId)
        ? Promise.reject(new Error('The disk is full.'))
        : store.tasks.enqueue('me', workspaceId, command, follows),
  });
  const changes = createTaskChanges(
    {
      commands,
      store,
      accountId: 'me',
      roles,
      lastRead: { current: undefined },
      zoneOf: () => 'UTC',
      leaves: () => true,
      addButton: () => null,
      show: (text, undo) => shown.push({ text, undo }),
      showRunning: () => () => {},
      fail: (message) => failures.push(message),
    },
    (work) => work(),
  );
  const queue = async () =>
    (await store.tasks.list('me', 'workspace')).map((entry) => ({
      ...entry,
      operation: entry.command.operation,
      taskId: 'taskId' in entry.command ? entry.command.taskId : '',
    }));
  return { commands, changes, shown, failures, queue };
}

type Changes = Awaited<ReturnType<typeof setUp>>;
type Queue = Awaited<ReturnType<Changes['queue']>>;

/** Each task is saved on its own, so the order between tasks can change. */
const byTask = (entries: Queue) =>
  entries.toSorted((a, b) => a.taskId.localeCompare(b.taskId));
const kept = () => {};

/** Undoes the completions. A reopen names its completion and waits for nothing. */
async function reopenEach({ shown, queue }: Changes) {
  const completionOf = ({ command }: Queue[number]) =>
    'completionId' in command.body ? command.body.completionId : null;
  const before = await queue();
  assert.equal(await shown[0]?.undo?.run(), true);
  const undone = (await queue()).slice(before.length);
  assert.deepEqual(
    byTask(undone).map((entry) => [
      entry.operation,
      completionOf(entry),
      entry.follows,
    ]),
    byTask(before).map((entry) => [
      'reopenTask',
      completionOf(entry),
      undefined,
    ]),
  );
}

/** Undoes the last change. Each undo must wait for its own change. */
async function undoEach({ shown, queue }: Changes, operation: string) {
  const before = await queue();
  assert.equal(await shown[0]?.undo?.run(), true);
  const undone = (await queue()).slice(before.length);
  assert.deepEqual(
    byTask(undone).map((entry) => [
      entry.operation,
      entry.taskId,
      entry.follows,
    ]),
    byTask(before).map(({ taskId, mutationId }) => [
      operation,
      taskId,
      mutationId,
    ]),
  );
}

await test('a completed task that only the server has goes to Trash and back', async () => {
  const device = await setUp([task]);
  await device.changes.trash(
    [{ ...task, id: 'older', state: 'completed' }],
    null,
    () => {},
  );
  assert.equal(device.shown[0]?.text, 'Moved to Trash: "Send the drawings"');
  assert.equal((await device.queue())[0]?.operation, 'trashTask');
  await undoEach(device, 'restoreTask');
});

await test('many tasks move to one day, and each keeps its time', async () => {
  const device = await setUp([task, second, third]);
  await device.changes.reschedule([task, second, third], '2030-12-02');
  assert.match(device.shown[0]?.text ?? '', /^Moved to .*: "Pay"$/);
  const [only, ...others] = await device.queue();
  assert.equal(others.length, 0);
  assert.deepEqual(
    only?.command.operation === 'updateTask' &&
      only.command.body.command.kind === 'edit' &&
      only.command.body.command.fields.due,
    { date: '2030-12-02', time: '09:00' },
  );
});

await test('one undo takes back the priority of many tasks', async () => {
  const device = await setUp([task, second, third]);
  await device.changes.prioritize([task, second, third], 1);
  assert.equal(device.shown[0]?.text, 'Set 2 tasks to priority 1');
  assert.equal(device.shown[0]?.undo?.label, 'Undo the change of 2 tasks');
  await undoEach(device, 'updateTask');
});

await test('one undo takes back the completion of many tasks', async () => {
  const device = await setUp([task, second]);
  await device.changes.complete([task, second], kept);
  assert.equal(device.shown[0]?.text, 'Completed 2 tasks');
  await reopenEach(device);
});

await test('one undo restores many tasks from Trash', async () => {
  const device = await setUp([task, second]);
  const closed: string[] = [];
  await device.changes.trash([task, second], null, (moved) =>
    closed.push(...moved.map(({ id }) => id)),
  );
  assert.deepEqual(closed, ['a', 'b']);
  assert.equal(device.shown[0]?.text, 'Moved 2 tasks to Trash');
  await undoEach(device, 'restoreTask');
});

await test('a task that cannot be saved is not counted, and the page says so', async () => {
  const device = await setUp([task, second, third], new Set('b'));
  const closed: string[] = [];
  await device.changes.complete([task, second, third], (completed) =>
    closed.push(...completed.map(({ id }) => id)),
  );
  assert.deepEqual(closed, ['a', 'c']);
  assert.equal(device.shown[0]?.text, 'Completed 2 tasks');
  assert.equal(device.failures.length, 1);
  await reopenEach(device);
});

const daily: Task = {
  ...task,
  id: 'd',
  title: 'Water the plants',
  repeat: {
    pattern: { frequency: 'daily' },
    anchor: '2030-12-02',
    interval: 1,
  },
};

await test('a second press does not complete the next occurrence', async () => {
  const device = await setUp([task, daily]);
  await device.changes.complete([task, daily], kept);
  await device.changes.complete([task, daily], kept);
  assert.equal(device.shown.length, 1);
  assert.deepEqual(
    byTask(await device.queue()).map(({ operation, taskId }) => [
      operation,
      taskId,
    ]),
    [
      ['completeTask', 'a'],
      ['completeTask', 'd'],
    ],
  );
  await reopenEach(device);
});

await test('a drag does not move the next occurrence', async () => {
  const next = {
    ...daily,
    occurrenceId: '0c7e4d0b-2b0a-4f6e-9a39-0f8f0a7f2d11',
    due: { date: '2030-12-03' },
  };
  const device = await setUp([task, next]);
  await device.changes.reschedule([daily], '2030-12-05');
  assert.equal(device.shown.length, 0);
  assert.equal((await device.queue()).length, 0);
  await device.changes.reschedule([task, daily], '2030-12-05');
  assert.deepEqual(
    (await device.queue()).map(({ taskId }) => taskId),
    ['a'],
  );
});

await test('a second move works before the list shows the first one', async () => {
  const device = await setUp([daily]);
  await device.changes.reschedule([daily], '2030-12-05');
  await device.changes.reschedule([daily], '2030-12-06');
  assert.equal(await device.shown[1]?.undo?.run(), true);
  await device.changes.reschedule([daily], '2030-12-07');
  await device.changes.complete([daily], kept);
  const queue = await device.queue();
  assert.deepEqual(
    queue.map(({ command }) =>
      command.operation === 'updateTask' && command.body.command.kind === 'edit'
        ? command.body.command.fields.due?.date
        : command.operation,
    ),
    ['2030-12-05', '2030-12-06', '2030-12-05', '2030-12-07', 'completeTask'],
  );
});

await test('a move works before the list shows a new date from the details', async () => {
  const device = await setUp([daily]);
  await device.commands.update(daily, {
    kind: 'edit',
    fields: { due: { date: '2030-12-05' } },
    nextOccurrenceId: 'from-the-details',
  });
  await device.changes.reschedule([daily], '2030-12-06');
  assert.equal((await device.queue()).length, 2);
});

await test('a second press of a day keeps the undo of the first', async () => {
  const device = await setUp([task, daily]);
  await device.changes.reschedule([task, daily], '2030-12-05');
  await device.changes.reschedule([task, daily], '2030-12-05');
  assert.equal(device.shown.length, 1);
  assert.equal((await device.queue()).length, 2);
  await undoEach(device, 'updateTask');
});

await test('a second try of an undo sends only the changes that are left', async () => {
  const refused = new Set<string>();
  for (const change of ['complete', 'prioritize'] as const) {
    const device = await setUp([task, third], refused);
    if (change === 'complete')
      await device.changes.complete([task, third], kept);
    else await device.changes.prioritize([task, third], 1);
    refused.add('c');
    assert.equal(await device.shown[0]?.undo?.run(), false);
    assert.equal((await device.queue()).length, 3);
    refused.clear();
    assert.equal(await device.shown[0]?.undo?.run(), true);
    const undone = (await device.queue()).slice(2);
    assert.deepEqual(
      undone.map(({ taskId }) => taskId),
      ['a', 'c'],
    );
    assert.equal(device.shown.length, 1);
  }
});

await test('quick changes of the steps each keep the one before', async () => {
  const described = { ...task, description: '- [ ] One\n- [ ] Two' };
  const device = await setUp([described]);
  const tick = (at: number) =>
    device.changes.describe(described, (description) => {
      const step = taskSteps(described.description)[at];
      assert.ok(step);
      return { description: checkStep(description, step, true) };
    });
  await tick(0);
  await tick(1);
  assert.deepEqual(
    (await device.queue()).map(
      ({ command }) =>
        command.operation === 'updateTask' &&
        command.body.command.kind === 'edit' &&
        command.body.command.fields.description,
    ),
    ['- [x] One\n- [ ] Two', '- [x] One\n- [x] Two'],
  );
  assert.equal(
    await device.changes.describe(described, () => ({
      description: 'a'.repeat(10_001),
    })),
    'The description can have 10,000 characters at most. Remove some of its text.',
  );
  assert.equal((await device.queue()).length, 2);
});

await test('the undo of a move takes back the date, the repeat and the person', async () => {
  const due = { date: '2030-12-09' };
  const repeat = {
    anchor: due.date,
    interval: 1,
    pattern: { frequency: 'daily' },
  } as const;
  for (const [before, fields, back] of [
    [task, { due }, { due: task.due }],
    [
      { ...task, due: null },
      { due, repeat },
      { due: null, repeat: null },
    ],
    [task, { assigneeId: 'kim' }, { assigneeId: task.assigneeId }],
  ] as const) {
    const device = await setUp([before]);
    const mutationId = 'c8b9ab0e-3bd2-4b3b-9d5c-0c0f5e0d8a11';
    await device.commands.update(
      before,
      {
        kind: 'edit',
        fields: { title: 'Send it', ...fields },
        ...('due' in fields && {
          nextOccurrenceId: '0f0f8f5e-6a51-4d0b-8a57-3f4e6a3c1b22',
        }),
      },
      { mutationId },
    );
    device.changes.moved({ task: before, fields, mutationId }, 'Upcoming');
    assert.equal(
      device.shown[0]?.text,
      'Moved to Upcoming: "Send the drawings"',
    );
    await undoEach(device, 'updateTask');
    const command = (await device.queue()).at(-1)?.command;
    assert.deepEqual(
      command?.operation === 'updateTask' &&
        command.body.command.kind === 'edit' &&
        command.body.command.fields,
      back,
    );
  }
});

await test('a move that adds the first time has no undo', async () => {
  const device = await setUp([task]);
  const fields = { due: { date: '2030-12-09', time: '09:00' } };
  device.changes.moved({ task, fields, mutationId: 'edit' }, 'Upcoming');
  assert.equal(device.shown[0]?.undo, undefined);
});

await test('the undo of a reopened task completes it again, one time', async () => {
  const device = await setUp([task]);
  device.changes.reopened(task, 'Upcoming');
  const [{ text, undo } = { text: '', undo: undefined }] = device.shown;
  assert.equal(text, 'Reopened in Upcoming: "Send the drawings"');
  assert.equal(await undo?.run(), true);
  assert.equal(await undo?.run(), true);
  const operations = (await device.queue()).map(({ operation }) => operation);
  assert.deepEqual(operations, ['completeTask']);
});
