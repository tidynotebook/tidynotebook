/**
 * Two devices that change the same task, with the real queue and the real
 * rules of the server. No change of this device may replace a value of the
 * other one that the person never saw.
 */
import assert from 'node:assert/strict';
import test, { mock, type TestContext } from 'node:test';
import {
  applyTaskCommand,
  generateUUID,
  completeTask,
  completionFields,
  createTask,
  type Task,
  type TaskEditField,
} from '@tidynotebook/core';
import { openLocalStore } from '@tidynotebook/storage-browser';
import type {
  QueuedTaskCommand,
  TaskAnswer,
  TaskQueueEntry,
} from '@tidynotebook/sync';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { currentTasks } from './current-tasks.ts';
import type { ShownTask } from './pending.ts';

// The day of this device is the day of the server in these tests.
mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-25T10:00:00Z') });

const area = ['me', 'workspace'] as const;
type Command = Extract<
  Extract<QueuedTaskCommand, { operation: 'updateTask' }>['body']['command'],
  { kind: 'edit' | 'setReminder' }
>;

const first: Task = {
  id: 'task',
  title: 'Title',
  description: '',
  workspaceId: 'workspace',
  position: 'b',
  occurrenceId: '4a39f077-7946-4cf4-a19b-42b76605a729',
  revision: 5,
  state: 'open',
  assigneeId: null,
  createdBy: 'owner',
  createdByGrant: null,
  due: { date: '2026-12-25' },
  repeat: null,
  priority: 4,
  reminders: [],
  source: null,
  trashedAt: null,
  trashToken: null,
};

async function setUp(t: Pick<TestContext, 'after'>, isNew = false) {
  const store = await openLocalStore('https://notes.example.test', {
    indexedDB: new IDBFactory(),
    IDBKeyRange,
  });
  t.after(() => store.close());
  let task = first;
  const fieldRevisions: Partial<Record<TaskEditField, number>> = {};
  const answers = new Map<string, TaskAnswer>();
  let edits = 0;
  function write(
    command: Command,
    mutationId: string,
    seenRevision?: number,
  ): TaskAnswer {
    const outcome = applyTaskCommand(
      task,
      command.kind === 'edit'
        ? { ...command, seenRevision }
        : {
            kind: 'setReminder',
            id: mutationId,
            replaceId: command.id,
            reminder: command.reminder,
            seenRevision,
          },
      {
        role: 'owner',
        at: '2026-12-25T10:00:00Z',
        automaticId: null,
        member: () => true,
        fieldRevisions,
        mutationId,
      },
    );
    if (outcome.kind === 'unchanged') return { ...outcome, task };
    assert.ok(outcome.kind === 'applied');
    task = outcome.task;
    for (const field of outcome.changed)
      Object.assign(fieldRevisions, { [field]: task.revision });
    return outcome;
  }
  const list = () => store.tasks.list(...area);
  const waiting = async () =>
    (await list()).find(({ refusal, accepted }) => !refusal && !accepted);
  const device = {
    get server() {
      return task;
    },
    /** The other device changes the task. */
    other: (command: Command) =>
      write(command, `other-${String((edits += 1))}`),
    /** The feed brings the newest task to this device. */
    feed: () => store.tasks.cacheOpenTasks(...area, [task]),
    async seen(): Promise<ShownTask> {
      const [shown] = await currentTasks({
        store,
        accountId: 'me',
        workspaceId: 'workspace',
        role: 'owner',
        zoneOf: () => 'UTC',
      });
      assert.ok(shown);
      return shown;
    },
    async edit(command: Command, from?: ShownTask) {
      const shown = from ?? (await device.seen());
      const mutationId = `edit-${String((edits += 1))}`;
      await store.tasks.enqueue(
        ...area,
        {
          operation: 'updateTask',
          taskId: 'task',
          body: {
            deviceId: 'device',
            mutationId,
            seenRevision: shown.revision,
            command,
          },
        },
        undefined,
        shown.counted ?? [],
      );
      return mutationId;
    },
    async complete() {
      const { occurrenceId, revision } = await device.seen();
      await store.tasks.enqueue(...area, {
        operation: 'completeTask',
        taskId: 'task',
        body: {
          deviceId: 'device',
          mutationId: `complete-${String((edits += 1))}`,
          seenRevision: revision,
          completionId: `done-${String(edits)}`,
          occurrenceId,
        },
      });
    },
    /** The server takes the next change, and its answer is on its way. */
    async send() {
      const entry = await waiting();
      if (!entry) return;
      const { body, operation } = entry.command;
      if (operation === 'completeTask') {
        const outcome = completeTask(task, {
          ...body,
          accountId: 'me',
          role: 'owner',
          at: '2026-12-25T10:00:00Z',
          today: '2026-12-25',
        });
        if (outcome.kind === 'unchanged') {
          answers.set(entry.mutationId, { ...outcome, task, conflicts: [] });
          return;
        }
        assert.ok(outcome.kind === 'completed');
        for (const field of completionFields(task, outcome.task))
          Object.assign(fieldRevisions, { [field]: outcome.task.revision });
        task = outcome.task;
        answers.set(entry.mutationId, outcome);
        return;
      }
      if (operation === 'createTask') {
        const outcome = createTask(body, {
          accountId: 'me',
          workspaceId: 'workspace',
          role: 'owner',
          member: () => true,
          automaticId: null,
          grantId: null,
          clientId: null,
        });
        assert.ok(outcome.kind === 'created');
        task = outcome.task;
        answers.set(entry.mutationId, { kind: 'applied', task, conflicts: [] });
        return;
      }
      assert.ok(operation === 'updateTask');
      const { command } = body;
      assert.ok(command.kind === 'edit' || command.kind === 'setReminder');
      if (!answers.has(entry.mutationId))
        answers.set(
          entry.mutationId,
          write(command, entry.mutationId, body.seenRevision),
        );
    },
    /** The answer to the next change comes. */
    async settle() {
      const entry = await waiting();
      const answer = entry && answers.get(entry.mutationId);
      const again = async () => {
        if (answer) await store.tasks.settle(...area, entry, answer);
      };
      await again();
      return again;
    },
    async sendAll() {
      while (await waiting()) {
        await device.send();
        await device.settle();
      }
    },
    async refused(): Promise<readonly TaskQueueEntry[]> {
      return (await list()).filter(({ refusal }) => refusal !== null);
    },
    discard: (mutationId: string) =>
      store.tasks.resolve(...area, mutationId, null),
  };
  if (isNew)
    await store.tasks.enqueue(...area, {
      operation: 'createTask',
      body: {
        mutationId: 'create',
        deviceId: 'device',
        id: 'task',
        occurrenceId: first.occurrenceId,
        title: 'New',
        position: 'b',
      },
    });
  else await device.feed();
  return device;
}

const edit = (
  fields: Extract<Command, { kind: 'edit' }>['fields'],
): Command => ({
  kind: 'edit',
  fields,
  ...(fields.due !== undefined && { nextOccurrenceId: generateUUID() }),
});
const changes: Record<string, (value: string) => Command> = {
  title: (value) => edit({ title: value }),
  description: (value) => edit({ description: value }),
  due: (value) => edit({ due: { date: `20${value}-01-01` } }),
  priority: (value) =>
    edit({ priority: value === '41' ? 1 : value === '31' ? 2 : 3 }),
  assignee: (value) => edit({ assigneeId: value }),
  repeat: (value) =>
    edit({
      repeat: {
        pattern: { frequency: 'daily' },
        interval: Number(value),
        anchor: '2026-12-25',
      },
    }),
  reminders: (value) => ({
    kind: 'setReminder',
    reminder: {
      kind: 'absolute',
      date: `20${value}-01-01`,
      time: '10:00',
    },
  }),
};

const { reminders, ...values } = changes;
for (const [name, change] of Object.entries(values)) {
  await test(`two quick changes of the ${name} keep the one of another device`, async (t) => {
    const device = await setUp(t);
    await device.edit(change('31'));
    device.other(change('41'));
    const { server } = device;
    await device.feed();
    await device.edit(change('32'));
    await device.sendAll();
    assert.deepEqual(device.server, server);
    assert.equal((await device.refused()).length, 2);
  });

  await test(`a change of the ${name} with a late answer keeps the next one of another device`, async (t) => {
    const device = await setUp(t);
    await device.edit(change('31'));
    await device.send();
    device.other(change('41'));
    const { server } = device;
    await device.feed();
    await device.edit(change('32'));
    await device.sendAll();
    assert.deepEqual(device.server, server);
    assert.equal((await device.refused()).length, 1);
  });
}

for (const [name, change] of Object.entries(changes))
  await test(`quick changes of the ${name} alone all reach the server`, async (t) => {
    const device = await setUp(t);
    for (const value of ['31', '32', '33', '34'])
      await device.edit(change(value));
    await device.sendAll();
    assert.deepEqual(await device.refused(), []);
  });

await test('a waiting reminder does not hide the new one of another device', async (t) => {
  const device = await setUp(t);
  assert.ok(reminders);
  await device.edit(reminders('31'));
  device.other(reminders('41'));
  await device.feed();
  await device.edit(reminders('32'));
  await device.sendAll();
  for (const value of ['41', '32'])
    assert.ok(isHeld(device.server, reminders(value)));
  assert.equal((await device.refused()).length, 1);
});

for (const isAnswered of [true, false])
  await test(`a save from a screen older than a ${isAnswered ? 'saved' : 'waiting'} change keeps the words in that change`, async (t) => {
    const device = await setUp(t);
    const old = await device.seen();
    device.other(edit({ description: 'Words of Mia' }));
    await device.feed();
    await device.edit(edit({ description: 'Words of Mia and mine' }));
    if (isAnswered) await device.sendAll();
    await device.edit(edit({ description: 'Mine' }), old);
    await device.sendAll();
    assert.equal(device.server.description, 'Words of Mia and mine');
    assert.equal((await device.refused()).length, 1);
  });

for (const isAnswered of [true, false])
  await test(`a save from a screen that never showed a ${isAnswered ? 'saved' : 'waiting'} change keeps the words of it`, async (t) => {
    const device = await setUp(t);
    const old = await device.seen();
    await device.edit(edit({ description: 'Mine' }));
    if (isAnswered) await device.sendAll();
    await device.edit(edit({ description: 'Mine, but older' }), old);
    await device.edit(edit({ title: 'My name' }), old);
    await device.sendAll();
    assert.equal(device.server.description, 'Mine');
    assert.equal(device.server.title, 'My name');
    assert.equal((await device.refused()).length, 1);
  });

await test('a second answer to the same change raises no number again', async (t) => {
  const device = await setUp(t);
  await device.edit(edit({ title: 'Mine' }));
  await device.edit(edit({ title: 'Mine again', description: 'Mine' }));
  await device.send();
  device.other(edit({ description: 'Words of Mia' }));
  await device.feed();
  const again = await device.settle();
  await again();
  await again();
  await device.sendAll();
  assert.equal(device.server.title, 'Mine again');
  assert.equal(device.server.description, 'Words of Mia');
  assert.equal((await device.refused()).length, 1);
});

await test('the changes of a new to-do that waits all reach the server', async (t) => {
  const device = await setUp(t, true);
  await device.edit(edit({ title: 'New name' }));
  await device.edit(edit({ title: 'Newer name', description: 'Mine' }));
  await device.edit(edit({ description: 'Mine and more' }));
  await device.sendAll();
  assert.equal(device.server.title, 'Newer name');
  assert.equal(device.server.description, 'Mine and more');
  assert.deepEqual(await device.refused(), []);
});

for (const isBetween of [true, false])
  await test(`a new date after the completion of a repeating task: ${isBetween ? 'with' : 'without'} a change of another device`, async (t) => {
    const device = await setUp(t);
    await device.edit(
      edit({
        due: { date: '2026-12-25' },
        repeat: {
          pattern: { frequency: 'daily' },
          interval: 1,
          anchor: '2026-12-25',
        },
      }),
    );
    await device.sendAll();
    await device.complete();
    assert.equal((await device.seen()).due?.date, '2026-12-26');
    if (isBetween) device.other(edit({ due: { date: '2027-03-01' } }));
    await device.edit(edit({ due: { date: '2027-01-10' } }));
    await device.sendAll();
    const refused = await device.refused();
    assert.equal(refused.length, isBetween ? 1 : 0);
    assert.equal(
      device.server.due?.date,
      isBetween ? '2027-03-01' : '2027-01-10',
    );
  });

const daily = edit({
  description: '- [x] one\n- [ ] two',
  repeat: {
    pattern: { frequency: 'daily' },
    interval: 1,
    anchor: '2026-12-25',
  },
});

for (const isSent of [true, false])
  for (const fields of [
    { description: '- [x] one\n- [ ] two\nMine' },
    { due: { date: '2026-12-30' } },
  ])
    await test(`a save of the ${Object.keys(fields).join()} from a screen older than a ${isSent ? 'sent' : 'waiting'} completion keeps what the completion wrote`, async (t) => {
      const device = await setUp(t);
      await device.edit(daily);
      await device.sendAll();
      const old = await device.seen();
      await device.complete();
      if (isSent) await device.send();
      await device.edit(edit(fields), old);
      await device.sendAll();
      assert.equal(device.server.due?.date, '2026-12-26');
      assert.equal(device.server.description, '- [ ] one\n- [ ] two');
      assert.equal((await device.refused()).length, 1);
    });

await test('a new date from a screen that showed a waiting completion gets no conflict after its answer', async (t) => {
  const device = await setUp(t);
  await device.edit(daily);
  await device.sendAll();
  await device.complete();
  const open = await device.seen();
  await device.sendAll();
  await device.edit(edit({ due: { date: '2026-12-30' } }), open);
  await device.sendAll();
  assert.equal(device.server.due?.date, '2026-12-30');
  assert.deepEqual(await device.refused(), []);
});

await test('a save from an old screen keeps the fields that it read', async (t) => {
  const device = await setUp(t);
  device.other(edit({ title: 'Mia' }));
  await device.feed();
  const old = await device.seen();
  await device.edit(edit({ description: 'Mine' }));
  await device.edit(edit({ title: 'Mia and me' }), old);
  await device.sendAll();
  assert.equal(device.server.title, 'Mia and me');
  assert.deepEqual(await device.refused(), []);
});

function isHeld(task: Task, command: Command) {
  if (command.kind === 'edit')
    return Object.entries(command.fields).every(
      ([field, value]) =>
        JSON.stringify(Reflect.get(task, field)) === JSON.stringify(value),
    );
  return task.reminders.some(
    (held) =>
      held.kind === 'absolute' &&
      command.reminder.kind === 'absolute' &&
      held.date === command.reminder.date,
  );
}

/** When the other device writes, and when the feed brings it to this device. */
const times = [
  ['other', 'feed', 'save', 'save'],
  ['save', 'other', 'feed', 'save'],
  ['save', 'other', 'save', 'feed'],
  ['save', 'send', 'other', 'feed', 'save'],
  ['save', 'send', 'other', 'save', 'feed'],
  ['save', 'save', 'other', 'send', 'feed'],
] as const;

await test('quick changes of one field and a change of another field all stay', async (t) => {
  for (const [name, change] of Object.entries(changes))
    for (const [otherName, otherChange] of Object.entries(changes))
      for (const steps of times) {
        if (name === otherName) continue;
        const device = await setUp(t);
        const mine = ['31', '32'];
        for (const step of steps)
          if (step === 'save') await device.edit(change(mine.shift() ?? ''));
          else if (step === 'other') device.other(otherChange('41'));
          else await device[step]();
        await device.sendAll();
        const about = `${name}, ${otherName}, ${steps.join(' ')}`;
        assert.deepEqual(await device.refused(), [], about);
        for (const command of [change('32'), otherChange('41')])
          assert.ok(isHeld(device.server, command), about);
      }
});

for (const isSent of [true, false])
  await test(`a save from a screen that was open during a ${isSent ? 'late answer' : 'refusal'} keeps unseen words`, async (t) => {
    const device = await setUp(t);
    await device.edit(edit({ description: 'Mine' }));
    if (isSent) await device.send();
    device.other(edit({ description: 'Words of Mia' }));
    await device.feed();
    const open = await device.seen();
    assert.equal(open.description, 'Mine');
    await device.sendAll();
    for (const { mutationId } of await device.refused())
      await device.discard(mutationId);
    await device.edit(edit({ description: 'Mine and more' }), open);
    await device.sendAll();
    assert.equal(device.server.description, 'Words of Mia');
    assert.equal((await device.refused()).length, 1);
  });

await test('a change after a refusal shows the words of the other device and can replace them', async (t) => {
  const device = await setUp(t);
  await device.edit(edit({ description: 'Mine' }));
  device.other(edit({ description: 'Words of Mia' }));
  await device.feed();
  await device.sendAll();
  assert.equal((await device.seen()).description, 'Words of Mia');
  await device.edit(edit({ description: 'Words of Mia and mine' }));
  await device.sendAll();
  assert.equal(device.server.description, 'Words of Mia and mine');
  assert.equal((await device.refused()).length, 1);
});

await test('a change of another field keeps what the person read', async (t) => {
  const device = await setUp(t);
  await device.edit(edit({ title: 'Mine' }));
  device.other(edit({ title: 'Mia', description: 'Words of Mia' }));
  await device.feed();
  assert.equal((await device.seen()).description, 'Words of Mia');
  await device.edit(edit({ description: 'Words of Mia and mine' }));
  await device.sendAll();
  assert.equal(device.server.title, 'Mia');
  assert.equal(device.server.description, 'Words of Mia and mine');
  assert.equal((await device.refused()).length, 1);
});

await test('a save of two fields does not refuse the next quick saves of one of them', async (t) => {
  const device = await setUp(t);
  await device.edit(edit({ description: 'one' }));
  await device.edit(edit({ description: 'two', title: 'Mine' }));
  await device.edit(edit({ description: 'three' }));
  await device.edit(edit({ description: 'four' }));
  device.other(edit({ priority: 1 }));
  await device.sendAll();
  assert.equal(device.server.description, 'four');
  assert.equal(device.server.priority, 1);
  assert.equal((await device.refused()).length, 1);
});

for (const [name, theirs, held, refusals] of [
  ['another field', { priority: 1 }, 'three', 1],
  ['the same field', { description: 'Words of Mia' }, 'Words of Mia', 3],
] as const)
  await test(`quick saves of two fields after a change of ${name} by another device`, async (t) => {
    const device = await setUp(t);
    await device.edit(edit({ description: 'one' }));
    await device.edit(edit({ description: 'two', title: 'Mine' }));
    await device.edit(edit({ description: 'three', title: 'Mine again' }));
    device.other(edit(theirs));
    await device.sendAll();
    assert.equal(device.server.description, held);
    assert.equal((await device.refused()).length, refusals);
  });

await test('words of another device between two quick saves stay after a save of two fields', async (t) => {
  const device = await setUp(t);
  await device.edit(edit({ description: 'one' }));
  await device.edit(edit({ description: 'two', title: 'Mine' }));
  await device.edit(edit({ description: 'three' }));
  device.other(edit({ priority: 1 }));
  await device.send();
  await device.settle();
  device.other(edit({ description: 'Words of Mia' }));
  await device.feed();
  await device.edit(edit({ description: 'four' }));
  await device.sendAll();
  assert.equal(device.server.description, 'Words of Mia');
});

await test('a save of two fields from a screen that was open during both answers gets no conflict', async (t) => {
  const device = await setUp(t);
  await device.edit(edit({ description: 'Mine' }));
  await device.edit(edit({ title: 'My name' }));
  const open = await device.seen();
  await device.sendAll();
  await device.edit(
    edit({ description: 'Mine and more', title: 'My new name' }),
    open,
  );
  await device.sendAll();
  assert.equal(device.server.description, 'Mine and more');
  assert.equal(device.server.title, 'My new name');
  assert.deepEqual(await device.refused(), []);
});

await test('a save of two fields after a quick save of each of them gets no conflict', async (t) => {
  const device = await setUp(t);
  await device.edit(edit({ title: 'Mine' }));
  await device.edit(edit({ description: 'one' }));
  await device.edit(edit({ title: 'Mine again', description: 'two' }));
  device.other(edit({ priority: 1 }));
  await device.sendAll();
  assert.equal(device.server.title, 'Mine again');
  assert.equal(device.server.description, 'two');
  assert.deepEqual(await device.refused(), []);
});

await test('words of another device between two quick saves of two fields stay', async (t) => {
  const device = await setUp(t);
  await device.edit(edit({ title: 'Mine' }));
  await device.edit(edit({ description: 'one' }));
  await device.edit(edit({ title: 'Mine again', description: 'two' }));
  device.other(edit({ priority: 1 }));
  await device.send();
  await device.settle();
  device.other(edit({ title: 'Mia' }));
  await device.sendAll();
  assert.equal(device.server.title, 'Mia');
  assert.equal((await device.refused()).length, 1);
});
