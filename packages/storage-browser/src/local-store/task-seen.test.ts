/** Queued task changes that a tab with an earlier version of the app wrote. */
import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import type { Task } from '@tidynotebook/core';
import {
  pushTaskQueue,
  type QueuedTaskCommand,
  type TaskQueueEntry,
} from '@tidynotebook/sync';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { createDatabase, defaultDatabaseName } from '../database.ts';
import { openLocalStore } from '../index.ts';

const area = ['account', 'workspace'] as const;
type Fields = Partial<Pick<Task, 'title' | 'description'>>;

const task: Task = {
  id: 'task',
  title: 'Title',
  description: '',
  workspaceId: 'workspace',
  position: 'b',
  occurrenceId: '4a39f077-7946-4cf4-a19b-42b76605a729',
  revision: 6,
  state: 'open',
  assigneeId: null,
  createdBy: 'owner',
  createdByGrant: null,
  due: null,
  repeat: null,
  priority: 4,
  reminders: [],
  source: null,
  trashedAt: null,
  trashToken: null,
};

const change = (
  mutationId: string,
  seenRevision: number,
  fields: Fields,
): QueuedTaskCommand => ({
  operation: 'updateTask',
  taskId: 'task',
  body: {
    mutationId,
    deviceId: 'device',
    seenRevision,
    command: { kind: 'edit', fields },
  },
});

async function setUp(t: TestContext) {
  const backend = { indexedDB: new IDBFactory(), IDBKeyRange };
  const store = await openLocalStore('https://notes.example.test', backend);
  const { db, tables } = createDatabase(defaultDatabaseName, backend);
  await db.open();
  t.after(async () => {
    db.close();
    await store.close();
  });
  return {
    tasks: store.tasks,
    /** Saves a change as an earlier version does, with a count in its number. */
    old: async (
      mutationId: string,
      seenRevision: number,
      fields: Fields,
      link: Pick<TaskQueueEntry, 'follows' | 'unseen'> = {},
    ) => {
      await store.tasks.enqueue(
        ...area,
        change(mutationId, seenRevision, fields),
        link.follows,
        [],
      );
      const row = await tables.taskQueue
        .filter((one) => one.mutationId === mutationId)
        .first();
      assert.ok(row && 'seenRevision' in row.command.body);
      row.command.body.seenRevision = seenRevision;
      const { seen: _seen, unseen: _unseen, ...before } = row;
      await tables.taskQueue.put({ ...before, ...link });
    },
    /** Moves the number of a waiting change, as an earlier version does. */
    move: async (mutationId: string, seenRevision: number) => {
      const row = await tables.taskQueue
        .filter((one) => one.mutationId === mutationId)
        .first();
      assert.ok(row && 'seenRevision' in row.command.body);
      row.command.body.seenRevision = seenRevision;
      await tables.taskQueue.put(row);
    },
    answer: async (revision: number, conflicts: readonly 'title'[] = []) => {
      const entry = (await store.tasks.list(...area)).find(
        ({ accepted, refusal }) => !accepted && refusal === null,
      );
      assert.ok(entry);
      await store.tasks.settle(...area, entry, {
        kind: conflicts.length > 0 ? 'unchanged' : 'applied',
        task: { ...task, revision },
        conflicts,
      });
    },
    /** The next change as the server gets it. */
    next: async () => {
      const [entry] = (await store.tasks.list(...area)).filter(
        ({ accepted, refusal }) => !accepted && refusal === null,
      );
      assert.ok(entry);
      const sent: QueuedTaskCommand[] = [];
      await pushTaskQueue(
        store.tasks,
        ...area,
        (command) => {
          sent.push(command);
          return Promise.resolve({
            ok: false,
            problem: { status: 409, code: 'mutation_reused', fileIds: [] },
          });
        },
        {
          signal: new AbortController().signal,
          clock: () => 0,
          random: () => 0,
          id: () => 'id',
          sleep: async () => {},
          announce: () => {},
        },
        () => Promise.resolve('done'),
      );
      const [command] = sent;
      assert.ok(command && 'seenRevision' in command.body);
      return [command.body.mutationId, command.body.seenRevision];
    },
    named: async () => {
      return (await store.tasks.list(...area))
        .filter(({ accepted, refusal }) => !accepted && refusal === null)
        .map(({ mutationId, command }) => [
          mutationId,
          'seenRevision' in command.body && command.body.seenRevision,
        ]);
    },
  };
}

await test('the changes of an earlier version follow the answers', async (t) => {
  const { old, answer, named } = await setUp(t);
  await old('one', 5, { title: 'one' });
  await old('two', 6, { title: 'two' });
  await old('three', 7, { description: 'three' });
  await answer(6);
  assert.deepEqual(await named(), [
    ['two', 6],
    ['three', 6],
  ]);
  await answer(7);
  assert.deepEqual(await named(), [['three', 7]]);
});

await test('a change of an earlier version saw no more than the one before it', async (t) => {
  const { old, answer, named } = await setUp(t);
  await old('one', 5, { title: 'one' });
  // The feed brought revision 6, whose title the waiting change hides.
  await old('two', 7, { title: 'two' });
  await old('three', 8, { description: 'three' });
  await answer(6, ['title']);
  assert.deepEqual(await named(), [
    ['two', 5],
    ['three', 6],
  ]);
});

await test('a number that an earlier version moved goes back to what the person saw', async (t) => {
  const { tasks, answer, named, move, old } = await setUp(t);
  await tasks.enqueue(
    ...area,
    change('one', 5, { title: 'one' }),
    undefined,
    [],
  );
  await tasks.enqueue(...area, change('two', 6, { title: 'two' }), undefined, [
    'one',
  ]);
  await old('three', 7, { title: 'three' });
  await move('two', 9);
  await answer(8, ['title']);
  assert.deepEqual(await named(), [
    ['two', 5],
    ['three', 5],
  ]);
});

await test('a number that an earlier version moved after an answer goes back before the send', async (t) => {
  const { tasks, move, next } = await setUp(t);
  await tasks.enqueue(
    ...area,
    change('one', 5, { description: 'one' }),
    undefined,
    [],
  );
  await move('one', 9);
  assert.deepEqual(await next(), ['one', 5]);
});

await test('the undo of an earlier version saw what its change saw', async (t) => {
  const { old, answer, named } = await setUp(t);
  await old('one', 5, { title: 'one' });
  await old('undo', 5, { title: 'Title' }, { follows: 'one', unseen: ['one'] });
  await old('two', 7, { title: 'two' });
  await answer(6);
  assert.deepEqual((await named()).at(-1), ['two', 6]);
  await answer(7);
  assert.deepEqual(await named(), [['two', 7]]);
});

await test('newer words of an earlier version stay the newest when a failed change goes again', async (t) => {
  const { tasks, old, answer, named } = await setUp(t);
  await old('one', 5, { title: 'one' });
  const [entry] = await tasks.list(...area);
  assert.ok(entry);
  await tasks.settle(...area, entry, {
    kind: 'refused',
    reason: 'internal_error',
    failed: { count: 5, at: '2026-12-25T10:00:00Z', proved: 1 },
  });
  await old('two', 5, { title: 'two' }, { unseen: ['one'] });
  await tasks.resolve(...area, 'one', entry.command);
  await answer(6);
  assert.deepEqual(await named(), [['two', 6]]);
});
