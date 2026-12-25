import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import type {
  Actor,
  ReturnedTask,
  Task,
  TaskCompletion,
  TaskReminder,
  TaskWrite,
} from '@tidynotebook/core';
import { actorOf, addMember, connectApp, signUp } from '../testing/accounts.ts';
import { refusalOf, valueOf, writeTask } from '../testing/content.ts';
import { openTestDatabase } from '../testing/database.ts';
import { createDocumentService } from './document-service.ts';
import { openWorkspaceStore } from './workspace-store/index.ts';

const hour = 3_600_000;

/** A server that lost the to-dos of its workspace, and a device that has them. */
async function lostServer() {
  const database = await openTestDatabase();
  const { admin, appUrl } = database;
  // The first account is the administrator, whose access nobody can lock.
  const stranger = await signUp(database, 'stranger');
  const owner = await signUp(database, 'owner');
  const editor = await signUp(database, 'editor');
  const viewer = await signUp(database, 'viewer');
  const { workspaceId } = owner;
  await addMember(database, workspaceId, editor, 'editor');
  await addMember(database, workspaceId, viewer, 'viewer');
  const store = openWorkspaceStore(appUrl, createDocumentService());
  const me = actorOf(owner, workspaceId, 'owner');
  const write = async (taskId: string, command: TaskWrite, actor = me) =>
    valueOf(await writeTask(store, actor, workspaceId, taskId, command));
  const giveBack = (tasks: readonly ReturnedTask[], actor: Actor = me) =>
    store.transact(actor, workspaceId, (tx) =>
      tx.tasks().takeBack('device-test', tasks),
    );
  const read = async (taskId: string) =>
    valueOf(
      await store.transact(me, workspaceId, (tx) => tx.tasks().get(taskId)),
    );
  /** The number of rows that could send something to a person. */
  const planned = async () => {
    const { rows } = await admin.query<{ state: string }>(
      `select state from reminder_schedule where workspace_id = $1
       union all select state from notification_deliveries where workspace_id = $1`,
      [workspaceId],
    );
    return rows
      .map(({ state }) => state)
      .filter((state) => state !== 'stale' && state !== 'cancelled');
  };
  const completionsOf = async (taskId: string) =>
    (
      await admin.query(
        `select id, occurrence_id, completed_by, completed_at
           from task_completions where task_id = $1 order by completed_at`,
        [taskId],
      )
    ).rows;
  return {
    database,
    admin,
    store,
    workspaceId,
    people: { owner, editor, viewer, stranger },
    me,
    write,
    giveBack,
    read,
    planned,
    completionsOf,
    [Symbol.asyncDispose]: async () => {
      await store.close();
      await database[Symbol.asyncDispose]();
    },
  };
}

function returned(
  task: Task,
  change: Partial<ReturnedTask> = {},
): ReturnedTask {
  const {
    workspaceId: _workspace,
    createdBy: _creator,
    createdByGrant: _grant,
    trashedAt: _trashed,
    trashToken: _token,
    ...state
  } = task;
  return { ...state, completions: [], reopened: [], knownFor: 0, ...change };
}

type Creation = Extract<TaskWrite, { kind: 'create' }>;

const newTask = (title: string, change: Partial<Creation['task']> = {}) => {
  const id = randomUUID();
  const command: Creation = {
    kind: 'create',
    task: { id, occurrenceId: randomUUID(), title, position: 'a', ...change },
  };
  return { id, command };
};

/** The local date and time of a moment in UTC. */
const clockOf = (moment: number) => {
  const text = new Date(moment).toISOString();
  return { date: text.slice(0, 10), time: text.slice(11, 16) };
};

void test('a to-do that the server lost comes back with its ID, time and history', async () => {
  await using server = await lostServer();
  const { admin, people, giveBack, write, read, completionsOf } = server;
  const made = newTask('Pay the rent', {
    due: { date: '2026-12-01' },
    repeat: {
      pattern: { frequency: 'monthly', on: { day: 1 } },
      anchor: '2026-12-01',
      interval: 1,
    },
  });
  await write(made.id, made.command);
  const completed = await write(made.id, {
    kind: 'complete',
    occurrenceId: made.command.task.occurrenceId,
    completionId: randomUUID(),
  });
  assert.ok(completed.kind === 'completed');
  const task = await read(made.id);
  const rows = await completionsOf(made.id);
  await admin.query('delete from tasks where id = $1', [made.id]);

  const {
    workspaceId: _space,
    taskId: _task,
    completedBy: _completer,
    ...completion
  } = completed.completion;
  const item = returned(task, { completions: [completion] });
  const [answer] = valueOf(await giveBack([item]));
  assert.equal(answer?.result, 'returned');
  assert.deepEqual(answer.completionIds, [completion.id]);
  assert.deepEqual(await read(made.id), task);
  assert.deepEqual(await completionsOf(made.id), rows);
  const { rows: events } = await admin.query(
    'select revision, command, account_id from task_events where task_id = $1 order by revision',
    [made.id],
  );
  assert.deepEqual(events, [
    { revision: 1, command: 'create', account_id: people.owner.accountId },
    { revision: 2, command: 'return', account_id: people.owner.accountId },
  ]);
  assert.deepEqual(
    valueOf(await giveBack([item])).map(({ result }) => result),
    ['unchanged'],
  );
});

void test('the feed brings the returned to-do and its completions to other devices', async () => {
  await using server = await lostServer();
  const { admin, workspaceId, people, giveBack } = server;
  const { rows: before } = await admin.query<{ last: string }>(
    'select last_cursor::text as last from workspace_cursors where workspace_id = $1',
    [workspaceId],
  );
  const taskId = randomUUID();
  const occurrenceId = randomUUID();
  const completionId = randomUUID();
  const item: ReturnedTask = {
    id: taskId,
    title: 'Lost',
    description: '',
    due: null,
    priority: 4,
    assigneeId: people.stranger.accountId,
    repeat: null,
    occurrenceId,
    position: 'a',
    revision: 5,
    state: 'completed',
    source: null,
    reminders: [],
    createdAt: '2026-12-01T08:00:00.000Z',
    completions: [
      {
        id: completionId,
        occurrenceId,
        due: null,
        completedAt: '2026-12-02T08:00:00.000Z',
      },
    ],
    reopened: [],
    knownFor: 0,
  };
  const [answer] = valueOf(await giveBack([item]));
  const { rows } = await admin.query<{
    payload: { kind: string; completion?: TaskCompletion; task?: Task };
  }>(
    'select payload from sync_changes where workspace_id = $1 and cursor > $2 order by entity_kind::text',
    [workspaceId, before[0]?.last],
  );
  assert.deepEqual(
    rows.map(({ payload }) => payload.kind),
    ['task', 'task_completion'],
  );
  assert.deepEqual(rows[0]?.payload.task, answer?.task);
  // A new row names its writer, and a person who left does not come back.
  assert.equal(answer?.task?.createdBy, people.owner.accountId);
  assert.equal(answer.task.assigneeId, null);
  assert.equal(answer.task.createdAt, '2026-12-01T08:00:00+00:00');
  assert.equal(
    rows[1]?.payload.completion?.completedBy,
    people.owner.accountId,
  );
});

void test('the creator gives back a to-do that another member gave back first', async () => {
  await using server = await lostServer();
  const { admin, people, workspaceId, giveBack, read, write } = server;
  const made = newTask('Made by the owner');
  await write(made.id, made.command);
  const occurrenceId = (await read(made.id)).occurrenceId;
  const completionId = randomUUID();
  await write(made.id, { kind: 'complete', occurrenceId, completionId });
  const item = returned(await read(made.id), {
    completions: [
      {
        id: completionId,
        occurrenceId,
        due: null,
        completedAt: new Date().toISOString(),
      },
    ],
  });
  await admin.query('delete from tasks where id = $1', [made.id]);
  const editor = actorOf(people.editor, workspaceId, 'editor');
  assert.equal(valueOf(await giveBack([item], editor))[0]?.result, 'returned');
  const [answer] = valueOf(await giveBack([item]));
  assert.equal(answer?.result, 'unchanged');
  assert.deepEqual(answer.completionIds, [completionId]);
  assert.equal(answer.task?.createdBy, people.editor.accountId);
  const { rows } = await admin.query(
    `select (select count(*)::integer from tasks where workspace_id = $1) as tasks,
            (select count(*)::integer from task_completions where workspace_id = $1) as completions`,
    [workspaceId],
  );
  assert.deepEqual(rows, [{ tasks: 1, completions: 1 }]);
});

void test('the device that knew more wins, in any order', async () => {
  await using server = await lostServer();
  const { giveBack, read, write } = server;
  for (const order of [
    ['older', 'newer'],
    ['newer', 'older'],
  ] as const) {
    const made = newTask('Backup state');
    await write(made.id, made.command);
    await server.admin.query(
      "update task_events set at = now() - interval '1 day' where task_id = $1",
      [made.id],
    );
    const task = await read(made.id);
    const items = {
      older: returned(task, {
        title: 'Second state',
        priority: 1,
        revision: 3,
        knownFor: 2 * hour,
      }),
      newer: returned(task, {
        title: 'Third state',
        priority: 2,
        revision: 5,
        knownFor: hour,
      }),
    };
    for (const name of order) valueOf(await giveBack([items[name]]));
    const now = await read(made.id);
    assert.deepEqual([now.title, now.priority], ['Third state', 2]);
  }
});

void test('a change after the restore stays, and the other fields come back', async () => {
  await using server = await lostServer();
  const { giveBack, read, write, me } = server;
  const made = newTask('Backup state');
  await write(made.id, made.command);
  await server.admin.query(
    "update task_events set at = now() - interval '1 day' where task_id = $1",
    [made.id],
  );
  const task = await read(made.id);
  await write(
    made.id,
    { kind: 'edit', fields: { title: 'After restore' } },
    me,
  );
  const [answer] = valueOf(
    await giveBack([
      returned(task, {
        title: 'Lost title',
        description: 'Lost words',
        revision: 4,
        knownFor: hour,
      }),
    ]),
  );
  assert.equal(answer?.task?.title, 'After restore');
  assert.equal(answer.task.description, 'Lost words');
  assert.equal(answer.task.revision, 4);
});

void test('a to-do that was deleted for good does not come back', async () => {
  await using server = await lostServer();
  const { giveBack, read, write } = server;
  const made = newTask('Deleted');
  await write(made.id, made.command);
  const task = await read(made.id);
  await write(made.id, { kind: 'trash', trashToken: randomUUID() });
  await write(made.id, { kind: 'purge' });
  assert.deepEqual(valueOf(await giveBack([returned(task)])), [
    { taskId: made.id, result: 'purged' },
  ]);
});

void test('a return sends no reminder of the past, and plans the later ones', async () => {
  await using server = await lostServer();
  const { admin, people, giveBack, planned, read, write } = server;
  const { accountId } = people.owner;
  await admin.query(
    `insert into account_preferences (account_id, time_zone, automatic_reminder_minutes)
     values ($1, 'UTC', 0) on conflict (account_id) do update
       set time_zone = 'UTC', automatic_reminder_minutes = 0`,
    [accountId],
  );
  const occurrenceId = randomUUID();
  const at = (moment: number): TaskReminder => ({
    id: randomUUID(),
    kind: 'absolute',
    ...clockOf(moment),
    occurrenceId,
    spent: false,
  });
  const base: ReturnedTask = {
    id: randomUUID(),
    title: 'Remind me',
    description: '',
    due: clockOf(Date.now() - 60_000),
    priority: 4,
    assigneeId: accountId,
    repeat: null,
    occurrenceId,
    position: 'a',
    revision: 2,
    state: 'open',
    source: null,
    reminders: [
      { id: randomUUID(), kind: 'automatic' },
      { id: randomUUID(), kind: 'relative', minutes: 1 },
      at(Date.now() - 120_000),
    ],
    completions: [],
    reopened: [],
    knownFor: 0,
  };
  assert.equal(valueOf(await giveBack([base]))[0]?.result, 'returned');
  assert.deepEqual(await planned(), []);
  assert.ok(
    (await read(base.id)).reminders.some(
      (reminder) => reminder.kind === 'absolute' && reminder.spent,
    ),
  );
  // An edit some minutes later sends none of them, and a new time does.
  await write(base.id, { kind: 'edit', fields: { title: 'Remind me later' } });
  assert.deepEqual(await planned(), []);
  await write(base.id, {
    kind: 'edit',
    fields: { due: clockOf(Date.now() + 48 * hour) },
  });
  assert.deepEqual(await planned(), ['pending', 'pending']);
  await write(base.id, { kind: 'trash', trashToken: randomUUID() });

  const later = { ...base, id: randomUUID(), occurrenceId: randomUUID() };
  valueOf(
    await giveBack([
      {
        ...later,
        due: clockOf(Date.now() + 24 * hour),
        reminders: base.reminders.slice(0, 1),
      },
    ]),
  );
  assert.deepEqual(await planned(), ['pending']);
});

void test('only a member who can write gives to-dos back', async () => {
  await using server = await lostServer();
  const { giveBack, people, workspaceId, read, write } = server;
  const made = newTask('Shared');
  await write(made.id, made.command);
  const item = returned(await read(made.id), {
    title: 'Changed',
    revision: 2,
  });
  assert.equal(
    refusalOf(
      await giveBack([item], actorOf(people.viewer, workspaceId, 'viewer')),
    ),
    'forbidden',
  );
  // The role counts as it is in the transaction, not as the request states it.
  assert.equal(
    refusalOf(
      await giveBack([item], actorOf(people.viewer, workspaceId, 'editor')),
    ),
    'forbidden',
  );
  assert.equal((await read(made.id)).title, 'Shared');
  const editor = actorOf(people.editor, workspaceId, 'editor');
  assert.equal(valueOf(await giveBack([item], editor))[0]?.result, 'returned');
});

void test('a locked workspace takes no to-do back', async () => {
  await using server = await lostServer();
  const { admin, people, giveBack, read, write } = server;
  const made = newTask('Locked');
  await write(made.id, made.command);
  const item = returned(await read(made.id), {
    title: 'Changed',
    revision: 2,
  });
  await admin.query("update accounts set standing = 'locked' where id = $1", [
    people.owner.accountId,
  ]);
  const editor = actorOf(people.editor, server.workspaceId, 'editor');
  // The route answers 423 for this refusal, as for each write of a to-do.
  await assert.rejects(giveBack([item], editor), (error: unknown) => {
    assert.ok(error instanceof Error);
    assert.match(String(error.cause), /SQLSTATE NA004/);
    return true;
  });
  const { rows } = await admin.query('select title from tasks where id = $1', [
    made.id,
  ]);
  assert.deepEqual(rows, [{ title: 'Locked' }]);
});

void test('one refused to-do does not stop the others', async () => {
  await using server = await lostServer();
  const { giveBack, read, write } = server;
  const made = newTask('Good');
  await write(made.id, made.command);
  const task = await read(made.id);
  const results = valueOf(
    await giveBack([
      returned(task, { id: randomUUID(), title: ' ' }),
      returned(task, { title: 'Better', revision: 2 }),
    ]),
  );
  assert.deepEqual(results.map(({ result }) => result).toSorted(), [
    'refused',
    'returned',
  ]);
  assert.equal((await read(made.id)).title, 'Better');
});

void test('two to-dos keep one source key, and a completion ID keeps its to-do', async () => {
  await using server = await lostServer();
  const { giveBack, read, write } = server;
  const made = newTask('Holder');
  await write(made.id, made.command);
  const completionId = randomUUID();
  const task = await read(made.id);
  await write(made.id, {
    kind: 'complete',
    occurrenceId: task.occurrenceId,
    completionId,
  });
  const grant = await connectApp(server.database, server.people.owner, 'App');
  const source = { url: null, key: 'k', clientId: `client-${grant}` };
  const occurrenceId = randomUUID();
  const item = returned(task, {
    id: randomUUID(),
    occurrenceId,
    source,
    completions: [
      {
        id: completionId,
        occurrenceId: randomUUID(),
        due: null,
        completedAt: '2026-12-02T08:00:00.000Z',
      },
    ],
  });
  const [first] = valueOf(await giveBack([item]));
  assert.deepEqual(first?.task?.source, source);
  assert.deepEqual(first.completionIds, []);
  const [second] = valueOf(
    await giveBack([{ ...item, id: randomUUID(), completions: [] }]),
  );
  assert.equal(second?.task?.source, null);
});
