import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applyTaskCommand,
  generateUUID,
  type MonthlyDay,
  type RepeatPattern,
  type Task,
  type TaskCommand,
  type TaskEditField,
} from '@tidynotebook/core';
import { openLocalStore } from '@tidynotebook/storage-browser';
import type { QueuedTaskCommand, TaskAnswer } from '@tidynotebook/sync';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { currentTasks } from './current-tasks.ts';
import { writableRepeat } from './input.ts';
import type { ShownTask } from './pending.ts';
import { createTaskCommands } from './task-commands.ts';
import { dueToday, editsToToday, saveEdits, undoEdits } from './task-edits.ts';

const task: Task = {
  id: 'task',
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
  due: { date: '2026-12-01' },
  repeat: null,
  priority: 4,
  reminders: [],
  source: null,
  trashedAt: null,
  trashToken: null,
};
const instant = Date.parse('2026-12-03T10:00:00Z');
const utc = () => 'UTC';
const moved = { due: { date: '2026-12-04' } };

/** One task on a server that keeps the revision of each field. */
function serverOf(first: Task) {
  let current = first;
  const fieldRevisions: Partial<Record<TaskEditField, number>> = {};
  return {
    get task() {
      return current;
    },
    write(command: TaskCommand, expectedRevision?: number): TaskAnswer {
      if (
        expectedRevision !== undefined &&
        expectedRevision !== current.revision
      )
        return { kind: 'refused', reason: 'stale_revision' };
      const outcome = applyTaskCommand(current, command, {
        role: 'owner',
        at: '2026-12-03T10:00:00Z',
        automaticId: null,
        member: () => true,
        fieldRevisions,
      });
      if (outcome.kind === 'purged') throw new Error('Not in this test.');
      if (outcome.kind === 'unchanged') return { ...outcome, task: current };
      if (outcome.kind === 'refused') {
        assert.notEqual(outcome.reason, 'permission');
        return { kind: 'refused', reason: 'invalid' };
      }
      current = outcome.task;
      Object.assign(
        fieldRevisions,
        Object.fromEntries(
          outcome.changed.map((field) => [field, current.revision]),
        ),
      );
      return outcome;
    },
  };
}

/** The revision that a request must meet, as the route reads it. */
function expectedOf({ operation, body }: QueuedTaskCommand) {
  return (operation === 'trashTask' || operation === 'restoreTask') &&
    body.requireCurrentRevision === true
    ? body.seenRevision
    : undefined;
}

function commandOf(command: QueuedTaskCommand): TaskCommand {
  switch (command.operation) {
    case 'updateTask': {
      const edit = command.body.command;
      if (edit.kind !== 'edit') break;
      return { ...edit, seenRevision: command.body.seenRevision };
    }
    case 'trashTask':
      return { kind: 'trash', trashToken: command.body.trashToken };
    case 'restoreTask':
      return { kind: 'restore' };
  }
  throw new Error('Not in this test.');
}

/** This device with its real queue, and the server that it sends to. */
async function setUp(first: Task = task) {
  const indexedDB = new IDBFactory();
  const store = await openLocalStore('https://notes.example.test', {
    indexedDB,
    IDBKeyRange,
  });
  await store.tasks.cacheOpenTasks('me', 'workspace', [first]);
  const server = serverOf(first);
  const commands = createTaskCommands({
    deviceId: 'device',
    roles: new Map([['workspace', 'owner']]),
    enqueue: (...queued) => store.tasks.enqueue('me', ...queued),
  });
  const sent: number[] = [];
  const list = () => store.tasks.list('me', 'workspace');
  const read = async () =>
    new Map(
      (
        await currentTasks({
          store,
          accountId: 'me',
          workspaceId: 'workspace',
          role: 'owner',
          zoneOf: utc,
        })
      ).map((item) => [item.workspaceId + item.id, item]),
    );
  return {
    indexedDB,
    store,
    server,
    commands,
    sent,
    list,
    read,
    seen: async () => {
      const shown: ShownTask | undefined = (await read()).get('workspacetask');
      if (shown === undefined) return undefined;
      const { counted: _counted, ...seen } = shown;
      return seen;
    },
    /** Sends the queue. With `limit`, the connection then stops. */
    push: async (limit = Infinity) => {
      for (const listed of await list()) {
        if (listed.refusal !== null || listed.accepted) continue;
        if (limit <= 0) return;
        const entry = await store.tasks.release('me', 'workspace', listed);
        if (!entry) continue;
        limit -= 1;
        if (entry.command.operation === 'updateTask')
          sent.push(entry.command.body.seenRevision ?? 0);
        await store.tasks.settle(
          'me',
          'workspace',
          entry,
          server.write(commandOf(entry.command), expectedOf(entry.command)),
        );
      }
    },
    /** The feed brings the task of the server to this device. */
    feed: () =>
      store.applyRemoteChanges(
        'me',
        'workspace',
        [
          {
            file: null,
            purgedFileId: null,
            taskRecord: { kind: 'task', task: server.task },
          },
        ],
        '1',
        null,
        2,
      ),
  };
}

const other = (fields: Partial<Pick<Task, 'title' | 'due' | 'priority'>>) => ({
  kind: 'edit' as const,
  fields,
});

/** When the server answers the change: before the undo, or with it. */
const online = [true, false];

for (const answered of online) {
  const when = answered ? 'online' : 'offline';

  await test(`an undo gives back the deadline, the priority and the occurrence (${when})`, async () => {
    const repeating: Task = {
      ...task,
      due: { date: '2026-12-01', time: '09:00' },
      repeat: {
        pattern: { frequency: 'daily' },
        anchor: '2026-12-01',
        interval: 7,
      },
      reminders: [
        {
          kind: 'absolute',
          id: 'reminder',
          occurrenceId: task.occurrenceId,
          date: '2026-12-01',
          time: '08:00',
          spent: false,
        },
      ],
    };
    const { commands, server, sent, push, read, seen } = await setUp(repeating);
    const { saved, failed } = await saveEdits(commands, [
      {
        task: repeating,
        fields: { due: { date: '2026-12-04', time: '09:00' }, priority: 1 },
      },
    ]);
    assert.equal(failed, false);
    assert.deepEqual((await seen())?.due, {
      date: '2026-12-04',
      time: '09:00',
    });
    assert.notEqual((await seen())?.occurrenceId, task.occurrenceId);
    if (answered) await push();
    assert.deepEqual(await undoEdits(commands, saved, await read()), {
      undone: 1,
      failed: false,
    });
    assert.deepEqual(await seen(), { ...repeating, revision: 5 });
    await push();
    assert.deepEqual(server.task, { ...repeating, revision: 5 });
    assert.deepEqual(sent, [3, 4]);
  });

  await test(`an undo keeps a day that this device did not know (${when})`, async () => {
    const { commands, server, sent, push, read, seen, list } = await setUp();
    server.write(other({ due: { date: '2026-12-24' } }));
    const { saved } = await saveEdits(commands, [{ task, fields: moved }]);
    if (answered) await push();
    await undoEdits(commands, saved, await read());
    await push();
    assert.deepEqual(server.task.due, { date: '2026-12-24' });
    assert.deepEqual(sent, [3]);
    assert.deepEqual(
      (await list()).map(({ refusal }) => refusal),
      ['field_conflict'],
    );
    assert.notDeepEqual((await seen())?.due, moved.due);
  });

  await test(`an undo sends nothing after a change that the server had already (${when})`, async () => {
    const { commands, server, sent, push, read, feed } = await setUp();
    server.write(other(moved));
    const { saved } = await saveEdits(commands, [{ task, fields: moved }]);
    if (answered) {
      await push();
      await feed();
    }
    await undoEdits(commands, saved, await read());
    await push();
    assert.deepEqual(server.task.due, moved.due);
    assert.deepEqual(sent, [3]);
  });

  await test(`a change of another field does not stop an undo (${when})`, async () => {
    const { commands, server, sent, push, read, list } = await setUp();
    server.write(other({ title: 'Send all drawings' }));
    const { saved } = await saveEdits(commands, [
      { task, fields: { priority: 1 } },
    ]);
    if (answered) await push();
    assert.equal((await undoEdits(commands, saved, await read())).undone, 1);
    await push();
    assert.equal(server.task.priority, 4);
    assert.equal(server.task.title, 'Send all drawings');
    assert.deepEqual(sent, [3, 5]);
    assert.ok((await list()).every(({ refusal }) => refusal === null));
  });

  await test(`a restore takes back only the move to Trash of this device (${when})`, async () => {
    for (const trashedByOther of [false, true]) {
      const { commands, server, push, read } = await setUp();
      if (trashedByOther) server.write({ kind: 'trash', trashToken: 'other' });
      await commands.trash(task, 'first');
      if (answered) await push();
      assert.ok((await read()).get('workspacetask')?.trashedAt);
      await commands.restore(task, 'first');
      await push();
      assert.equal(server.task.trashedAt !== null, trashedByOther);
    }
  });
}

await test('a restore leaves a later move to Trash of another person', async () => {
  const { commands, server, push, list } = await setUp();
  await commands.trash(task, 'first');
  await push();
  server.write({ kind: 'restore' });
  server.write({ kind: 'trash', trashToken: 'other' });
  await commands.restore(task, 'first');
  await push();
  assert.equal(server.task.trashToken, 'other');
  assert.equal((await list()).at(-1)?.refusal, 'stale_revision');
});

await test('a released restore has the revision of the move to Trash', async () => {
  const { commands, server, push, list, store } = await setUp();
  server.write(other({ title: 'Send all drawings' }));
  await commands.trash(task, 'first');
  await commands.restore(task, 'first');
  await push(1);
  const listed = (await list())[1];
  assert.ok(listed);
  const released = await store.tasks.release('me', 'workspace', listed);
  assert.equal(released?.command.operation, 'restoreTask');
  assert.equal(
    released?.command.operation === 'restoreTask' &&
      released.command.body.seenRevision,
    5,
  );
  // A second tab read the queue before the first tab released the command.
  assert.equal(await store.tasks.release('me', 'workspace', listed), null);
  assert.equal((await list())[1]?.digest, released?.digest);
  await push();
  assert.equal(server.task.trashedAt, null);
});

/** Removes what the version before this one did not write. */
async function forgetRevisions(indexedDB: IDBFactory) {
  const settled = <T>(request: IDBRequest<T>) =>
    new Promise<T>((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(new Error('The request failed.'));
    });
  let changed = 0;
  for (const { name } of await indexedDB.databases()) {
    if (!name) continue;
    const database = await settled(indexedDB.open(name));
    if (database.objectStoreNames.contains('taskReceipts')) {
      const receipts = database
        .transaction('taskReceipts', 'readwrite')
        .objectStore('taskReceipts');
      const rows: unknown[] = await settled(receipts.getAll());
      for (const row of rows) {
        assert.ok(typeof row === 'object');
        await settled(receipts.put({ ...row, revision: undefined }));
        changed += 1;
      }
    }
    database.close();
  }
  assert.equal(changed, 1);
}

await test('an undo is not lost when an earlier version wrote the answer', async () => {
  const { commands, server, sent, push, read, list, feed, indexedDB } =
    await setUp();
  const { saved } = await saveEdits(commands, [{ task, fields: moved }]);
  await push();
  await feed();
  await forgetRevisions(indexedDB);
  await undoEdits(commands, saved, await read());
  await push();
  assert.deepEqual(sent, [3, 3]);
  assert.deepEqual(server.task.due, moved.due);
  assert.equal((await list())[0]?.refusal, 'field_conflict');
});

await test('an undo waits until the server answered the change', async () => {
  const { commands, server, push, read, list, store } = await setUp();
  const { saved } = await saveEdits(commands, [{ task, fields: moved }]);
  await undoEdits(commands, saved, await read());
  const undo = (await list())[1];
  assert.ok(undo);
  assert.equal(await store.tasks.release('me', 'workspace', undo), null);
  assert.equal((await list()).length, 2);
  await push();
  assert.deepEqual(server.task.due, task.due);
});

await test('an undo has the revision of its change after the feed confirmed it', async () => {
  const { commands, server, sent, push, read, list, feed } = await setUp();
  const { saved } = await saveEdits(commands, [{ task, fields: moved }]);
  await undoEdits(commands, saved, await read());
  await push(1);
  server.write(other({ title: 'Send all drawings' }));
  await feed();
  assert.equal((await list()).length, 1);
  await push();
  assert.deepEqual(server.task.due, task.due);
  assert.equal(server.task.title, 'Send all drawings');
  assert.deepEqual(sent, [3, 4]);
});

await test('an undo does not write over a day that came after its change', async () => {
  const { commands, server, push, read, list } = await setUp();
  const { saved } = await saveEdits(commands, [{ task, fields: moved }]);
  await push();
  server.write(other({ due: { date: '2026-12-24' } }));
  await undoEdits(commands, saved, await read());
  await push();
  assert.deepEqual(server.task.due, { date: '2026-12-24' });
  assert.equal((await list()).at(-1)?.refusal, 'field_conflict');
});

await test('an undo puts a removed date back', async () => {
  const { commands, server, push, read, seen } = await setUp();
  const { saved } = await saveEdits(commands, [
    { task, fields: { due: null } },
  ]);
  assert.equal((await seen())?.due, null);
  await undoEdits(commands, saved, await read());
  await push();
  assert.deepEqual(server.task.due, task.due);
});

await test('a second change starts from the first one', async () => {
  const { commands, server, sent, push, seen } = await setUp();
  for (const priority of [1, 2] as const) {
    const now = await seen();
    assert.ok(now);
    await saveEdits(commands, [{ task: now, fields: { priority } }]);
  }
  await push();
  assert.equal(server.task.priority, 2);
  assert.deepEqual(sent, [3, 4]);
});

await test('an undo leaves a task that is known to have changed again', async () => {
  const { commands, list } = await setUp();
  const { saved } = await saveEdits(commands, [{ task, fields: moved }]);
  const changes: Partial<Task>[] = [
    { due: { date: '2026-12-24' } },
    { state: 'completed' },
    { trashedAt: '2026-12-03T10:00:00Z' },
  ];
  for (const change of changes)
    assert.deepEqual(
      await undoEdits(
        commands,
        saved,
        new Map([
          ['workspacetask', { ...task, ...moved, revision: 5, ...change }],
        ]),
      ),
      { undone: 0, failed: false },
    );
  assert.equal((await list()).length, 1);
});

await test('an undo of a repeat leaves a rule with other days', async () => {
  const weekly = (...weekdays: (1 | 2 | 5)[]): RepeatPattern => ({
    frequency: 'weekly',
    weekdays,
  });
  const monthly = (on: MonthlyDay): RepeatPattern => ({
    frequency: 'monthly',
    on,
  });
  const yearly = (month: number, day: number): RepeatPattern => ({
    frequency: 'yearly',
    month,
    day,
  });
  const pairs: readonly [RepeatPattern, RepeatPattern, undone: number][] = [
    [weekly(1), weekly(2), 0],
    [weekly(1), weekly(1, 5), 0],
    [weekly(1, 5), weekly(5, 1), 1],
    [monthly({ day: 1 }), monthly({ day: 15 }), 0],
    [monthly({ day: 31 }), monthly({ day: 'last' }), 0],
    [
      monthly({ ordinal: 1, weekday: 1 }),
      monthly({ ordinal: 'last', weekday: 1 }),
      0,
    ],
    [
      monthly({ ordinal: 1, weekday: 1 }),
      monthly({ ordinal: 1, weekday: 2 }),
      0,
    ],
    [monthly({ day: 'last' }), monthly({ day: 'last' }), 1],
    [yearly(3, 5), yearly(3, 6), 0],
    [yearly(3, 5), yearly(4, 5), 0],
    [yearly(3, 5), yearly(3, 5), 1],
  ];
  for (const [mine, theirs, undone] of pairs) {
    const { commands } = await setUp();
    const ruleOf = (pattern: RepeatPattern) => ({
      repeat: { anchor: '2026-12-01', interval: 1, pattern },
    });
    const mutationId = generateUUID();
    await commands.update(
      task,
      {
        kind: 'edit',
        fields: { repeat: writableRepeat(ruleOf(mine).repeat) },
      },
      { mutationId },
    );
    assert.deepEqual(
      await undoEdits(
        commands,
        [{ task, fields: ruleOf(mine), mutationId }],
        new Map([['workspacetask', { ...task, ...ruleOf(theirs) }]]),
      ),
      { undone, failed: false },
      JSON.stringify([mine, theirs]),
    );
  }
});

await test('a move to today skips what it cannot move and counts what is due today', async () => {
  const tasks: Task[] = [
    task,
    { ...task, id: 'time-passed', due: { date: '2026-12-01', time: '09:00' } },
    { ...task, id: 'already-today', due: { date: '2026-12-03' } },
    { ...task, id: 'no-deadline', due: null },
    { ...task, id: 'reader', workspaceId: 'shared' },
    { ...task, id: 'not-saved' },
  ];
  const commands = {
    readOnly: (item: Task) => item.workspaceId === 'shared',
    update: (item: Task) =>
      item.id === 'not-saved'
        ? Promise.reject(new Error('The disk is full.'))
        : Promise.resolve('owner' as const),
  };
  const edits = editsToToday(commands, tasks, instant, utc);
  assert.deepEqual(
    edits.map(({ task: { id } }) => id),
    ['task', 'time-passed', 'not-saved'],
  );
  const { saved, failed } = await saveEdits(commands, edits);
  assert.equal(failed, true);
  assert.equal(saved.length, 2);
  assert.equal(dueToday(saved, instant, utc), 1);
  assert.deepEqual(saved[1]?.fields.due, {
    date: '2026-12-03',
    time: '09:00',
  });
});

await test('a failed undo is not hidden', async () => {
  const commands = {
    readOnly: () => false,
    update: () => Promise.reject(new Error('The disk is full.')),
  };
  assert.deepEqual(
    await undoEdits(
      commands,
      [{ task, fields: moved, mutationId: 'first' }],
      new Map([['workspacetask', { ...task, ...moved }]]),
    ),
    { undone: 0, failed: true },
  );
});
