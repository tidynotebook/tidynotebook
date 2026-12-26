/** Checks which to-dos a device keeps when its server lost their newer state. */
import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { IDBFactory, IDBKeyRange, IDBObjectStore } from 'fake-indexeddb';
import type {
  FrozenTaskItem,
  Task,
  TaskCompletion,
  TaskFeedRecord,
  TaskReturnResult,
} from '@tidynotebook/core';
import {
  lostTaskRefusal,
  type LocalStore,
  type QueuedTaskCommand,
  type SnapshotFacts,
} from '@tidynotebook/sync';
import { createDatabase, defaultDatabaseName } from '../database.ts';
import { openLocalStore } from '../index.ts';

const place = ['me', 'area'] as const;
const noon = Date.UTC(2026, 9, 3, 12);
const at = (minutes: number) => new Date(noon + minutes * 60_000).toISOString();

const taskOf = (id: string, fields: Partial<Task> = {}): Task => ({
  id,
  workspaceId: 'area',
  title: id,
  description: '',
  priority: 4,
  position: 'a',
  revision: 1,
  due: null,
  repeat: null,
  occurrenceId: `${id}-first`,
  state: 'open',
  assigneeId: null,
  source: null,
  reminders: [],
  createdBy: 'me',
  createdByGrant: null,
  trashedAt: null,
  trashToken: null,
  ...fields,
});

const completionOf = (id: string, taskId: string): TaskCompletion => ({
  id,
  workspaceId: 'area',
  taskId,
  occurrenceId: `${taskId}-${id}`,
  due: null,
  completedAt: at(0),
  completedBy: 'me',
});

const itemOf = (
  task: Task,
  ...completions: TaskCompletion[]
): FrozenTaskItem => ({ kind: 'task', task, completions });

async function openDevice(t: TestContext) {
  const time = { minutes: 0 };
  const backend = { indexedDB: new IDBFactory(), IDBKeyRange };
  const store = await openLocalStore('https://notes.example.test', {
    ...backend,
    now: () => noon + time.minutes * 60_000,
  });
  t.after(() => store.close());
  return { store, time, backend };
}

let snapshots = 0;
/** Reads a snapshot of to-dos as the engine does. */
async function takeSnapshot(
  store: LocalStore,
  cursor: string,
  items: readonly FrozenTaskItem[],
  facts: SnapshotFacts = {},
): Promise<void> {
  const token = `snapshot-${(snapshots += 1)}`;
  const answers = (await store.tasks.list(...place)).filter(
    ({ accepted }) => accepted !== undefined,
  );
  const base = await store.readCursor(...place);
  await store.stageSnapshot(
    ...place,
    token,
    [],
    cursor,
    base,
    'engine',
    items,
    2,
  );
  await store.activateSnapshot(token, answers, facts);
}

/** Reads one page of the feed. An empty page proves the end. */
async function readPage(
  store: LocalStore,
  cursor: string,
  records: readonly TaskFeedRecord[] = [],
  keepsLostTasks = false,
): Promise<void> {
  const answers = (await store.tasks.list(...place)).filter(
    ({ accepted }) => accepted !== undefined,
  );
  assert.equal(
    await store.applyRemoteChanges(
      ...place,
      records.map((taskRecord) => ({
        file: null,
        purgedFileId: null,
        taskRecord,
      })),
      cursor,
      await store.readCursor(...place),
      2,
      records.length === 0 ? answers : [],
      undefined,
      undefined,
      keepsLostTasks,
    ),
    true,
  );
}

const edit = (
  mutationId: string,
  taskId: string,
  seenRevision: number,
  fields: { title?: string; description?: string },
): QueuedTaskCommand => ({
  operation: 'updateTask',
  taskId,
  body: {
    mutationId,
    deviceId: 'device',
    seenRevision,
    command: { kind: 'edit', fields },
  },
});

async function accept(
  store: LocalStore,
  mutationId: string,
  task: Task,
  completion?: TaskCompletion,
): Promise<void> {
  const entry = (await store.tasks.list(...place)).find(
    (row) => row.mutationId === mutationId,
  );
  assert.ok(entry);
  await store.tasks.settle(
    ...place,
    entry,
    completion
      ? { kind: 'completed', task, completion }
      : { kind: 'applied', task, conflicts: [] },
  );
}

const seenOf = async (store: LocalStore) =>
  (await store.tasks.list(...place)).map(({ command }) =>
    'seenRevision' in command.body ? command.body.seenRevision : null,
  );

const fieldsOf = async (store: LocalStore) =>
  (await store.tasks.list(...place)).map(({ seen }) => seen);

const shownOf = async (store: LocalStore) => {
  const { tasks, completions } = await store.tasks.readView(...place);
  return {
    titles: tasks.map(({ title }) => title).sort(),
    completions: completions.map(({ id }) => id).sort(),
  };
};

const settle = async (
  store: LocalStore,
  ...results: readonly TaskReturnResult[]
) =>
  store.tasks.settleLost(...place, await store.tasks.lost(...place), results);

await test('the newer state stays in the list and waits until the server has it', async (t) => {
  const { store, time } = await openDevice(t);
  const [first, second] = ['one', 'two'].map((id) => completionOf(id, 'water'));
  assert.ok(first && second);
  const water = taskOf('water', { title: 'Water later', revision: 5 });
  await takeSnapshot(store, '9', [
    itemOf(water, first, second),
    itemOf(taskOf('made')),
    itemOf(taskOf('same')),
    itemOf(taskOf('trashed', { trashedAt: at(0), trashToken: 'x' })),
  ]);
  time.minutes = 5;
  await readPage(store, '9');
  time.minutes = 9;
  await takeSnapshot(
    store,
    '4',
    [
      itemOf(taskOf('water', { revision: 2 }), first),
      itemOf(taskOf('same')),
      itemOf(taskOf('trashed')),
      itemOf(taskOf('other')),
    ],
    { isRestored: true },
  );
  assert.deepEqual(await shownOf(store), {
    titles: ['Water later', 'made', 'other', 'same', 'trashed'],
    completions: ['one', 'two'],
  });
  const lost = await store.tasks.lost(...place);
  assert.deepEqual(
    lost.map(({ task, completions, knownAt }) => [
      task.id,
      task.revision,
      completions.map(({ id }) => id),
      knownAt,
    ]),
    [
      ['made', 1, [], at(5)],
      ['water', 5, ['two', 'one'], at(5)],
    ],
  );

  // An app that stopped here goes on later, also after another snapshot.
  await readPage(store, '5', [
    { kind: 'task', task: taskOf('water', { title: 'Old', revision: 3 }) },
  ]);
  await takeSnapshot(store, '6', [itemOf(taskOf('water', { revision: 3 }))], {
    isRestored: false,
  });
  assert.deepEqual(
    (await store.tasks.lost(...place)).map(({ task }) => task.title),
    ['made', 'Water later'],
  );

  await settle(
    store,
    { taskId: 'made', result: 'purged' },
    {
      taskId: 'water',
      result: 'returned',
      task: { ...water, revision: 6 },
      completionIds: ['two'],
    },
  );
  assert.deepEqual(await store.tasks.lost(...place), []);
  assert.deepEqual(await shownOf(store), {
    titles: ['Water later'],
    completions: ['two'],
  });
});

await test('only accepted changes go back, and the waiting ones follow the new revision', async (t) => {
  const { store } = await openDevice(t);
  await takeSnapshot(store, '9', [itemOf(taskOf('rent'))]);
  for (const [index, title] of ['Accepted', 'Waiting', 'Last'].entries())
    await store.tasks.enqueue(
      ...place,
      edit(`edit-${index}`, 'rent', index + 1, { title }),
    );
  const accepted = taskOf('rent', { title: 'Accepted', revision: 2 });
  await accept(store, 'edit-0', accepted);
  await takeSnapshot(store, '3', [], { isRestored: true });
  assert.deepEqual(
    (await store.tasks.lost(...place)).map(({ task }) => task),
    [accepted],
  );
  assert.deepEqual(await seenOf(store), [2, 2]);
  await settle(store, {
    taskId: 'rent',
    result: 'returned',
    task: { ...accepted, revision: 7 },
  });
  assert.deepEqual(await seenOf(store), [7, 7]);
  assert.deepEqual(await fieldsOf(store), [{ title: 7 }, { title: 7 }]);
});

await test('an edit of a part that another person changed since then gives a conflict', async (t) => {
  const { store } = await openDevice(t);
  const known = taskOf('plan', { title: 'Mine', revision: 6 });
  await takeSnapshot(store, '9', [itemOf(known)]);
  await store.tasks.enqueue(
    ...place,
    edit('about', 'plan', 6, { description: 'more' }),
  );
  await store.tasks.enqueue(
    ...place,
    edit('name', 'plan', 7, { title: 'My next name' }),
  );
  await takeSnapshot(
    store,
    '12',
    [itemOf(taskOf('plan', { title: 'Theirs', revision: 8 }))],
    { isRestored: true },
  );
  // The higher revision is the newer change of another person.
  assert.deepEqual((await shownOf(store)).titles, ['Theirs']);
  await settle(store, {
    taskId: 'plan',
    result: 'returned',
    task: { ...known, title: 'Theirs', priority: 1, revision: 9 },
  });
  assert.deepEqual(await seenOf(store), [9, 1]);
});

await test('an own change that the backup holds without an answer gives no conflict', async (t) => {
  const { store } = await openDevice(t);
  const known = taskOf('plan', { title: 'First', revision: 6 });
  await takeSnapshot(store, '9', [itemOf(known)]);
  for (const [index, title] of ['Second', 'Third'].entries())
    await store.tasks.enqueue(
      ...place,
      edit(title, 'plan', index + 6, { title }),
    );
  // The server stored "Second", and this device got no answer.
  const stored = { ...known, title: 'Second', revision: 7 };
  await takeSnapshot(store, '3', [itemOf(taskOf('plan', { revision: 5 }))], {
    isRestored: true,
  });
  await settle(store, { taskId: 'plan', result: 'returned', task: stored });
  assert.deepEqual(await fieldsOf(store), [{ title: 7 }, { title: 7 }]);
});

await test('an own change without an answer still gives a conflict to an editor that did not show it', async (t) => {
  const { store } = await openDevice(t);
  const known = taskOf('plan', { title: 'First', revision: 6 });
  await takeSnapshot(store, '9', [itemOf(known)]);
  const save = (title: string) =>
    store.tasks.enqueue(
      ...place,
      edit(title, 'plan', 6, { title }),
      undefined,
      [],
    );
  await save('Second');
  await save('Third');
  await takeSnapshot(store, '3', [itemOf(taskOf('plan', { revision: 5 }))], {
    isRestored: true,
  });
  // The server stored "Second", and this device got no answer.
  await settle(store, {
    taskId: 'plan',
    result: 'returned',
    task: { ...known, title: 'Second', revision: 7 },
  });
  await save('Fourth');
  assert.deepEqual(await fieldsOf(store), [
    { title: 7 },
    { title: 1 },
    { title: 1 },
  ]);
});

/** A device with a change that the server took in part, and one behind it. */
async function openWithPartlyTaken(t: TestContext) {
  const { store } = await openDevice(t);
  const known = taskOf('plan', { title: 'First', revision: 6 });
  await takeSnapshot(store, '9', [itemOf(known)]);
  await store.tasks.enqueue(
    ...place,
    edit('both', 'plan', 6, { title: 'Second', description: 'Mine' }),
  );
  await store.tasks.enqueue(
    ...place,
    edit('next', 'plan', 7, { title: 'Third' }),
  );
  const [entry] = await store.tasks.list(...place);
  assert.ok(entry);
  const taken = { ...known, title: 'Second', revision: 7 };
  await store.tasks.settle(...place, entry, {
    kind: 'applied',
    task: taken,
    conflicts: ['description'],
  });
  assert.deepEqual((await fieldsOf(store)).at(-1), { title: 7 });
  const save = (id: string, seen: number, shown: readonly string[]) =>
    store.tasks.enqueue(
      ...place,
      edit(id, 'plan', seen, { title: id }),
      undefined,
      shown,
    );
  return { store, known, taken, save };
}

await test('a change behind one that the server took in part gives a conflict', async (t) => {
  const { store, known, save } = await openWithPartlyTaken(t);
  const theirs = taskOf('plan', { title: 'Theirs', revision: 7 });
  await takeSnapshot(store, '3', [itemOf(theirs)], { isRestored: true });
  await settle(store, {
    taskId: 'plan',
    result: 'returned',
    task: { ...known, title: 'Theirs', revision: 8 },
  });
  assert.deepEqual((await fieldsOf(store)).at(-1), { title: 1 });
  // This editor was open before the restore and shows the first change.
  await save('before', 7, ['both']);
  assert.deepEqual((await fieldsOf(store)).at(-1), { title: 1 });
  await store.tasks.resolve(...place, 'both', null);
  await save('later', 7, ['both']);
  assert.deepEqual((await fieldsOf(store)).at(-1), { title: 1 });
  await save('after', 8, []);
  assert.deepEqual((await fieldsOf(store)).at(-1), { title: 8 });
});

await test('a part that the server took and still has gives no conflict', async (t) => {
  const { store, taken } = await openWithPartlyTaken(t);
  await takeSnapshot(store, '3', [itemOf(taken)], { isRestored: true });
  await settle(store, {
    taskId: 'plan',
    result: 'returned',
    task: { ...taken, priority: 1, revision: 8 },
  });
  assert.deepEqual((await fieldsOf(store)).at(-1), { title: 7 });
});

await test('a waiting change of two parts keeps what the person saw of each', async (t) => {
  const { store } = await openDevice(t);
  const known = taskOf('plan', { title: 'Mine', revision: 6 });
  await takeSnapshot(store, '9', [itemOf(known)]);
  await store.tasks.enqueue(
    ...place,
    edit('both', 'plan', 6, { title: 'Next', description: 'More' }),
  );
  // A tab that read an earlier state never saw what the server takes back.
  await store.tasks.enqueue(
    ...place,
    edit('old', 'plan', 4, { description: 'From an old tab' }),
    undefined,
    [],
  );
  await takeSnapshot(store, '3', [itemOf(taskOf('plan', { revision: 5 }))], {
    isRestored: true,
  });
  await settle(store, {
    taskId: 'plan',
    result: 'returned',
    task: { ...known, title: 'Theirs', revision: 8 },
  });
  assert.deepEqual(await fieldsOf(store), [
    { title: 1, description: 8 },
    { description: 4 },
  ]);
  assert.deepEqual(await seenOf(store), [1, 4]);
});

await test('the changes of an earlier version of the app follow the new revision', async (t) => {
  const { store, backend } = await openDevice(t);
  const known = taskOf('plan', { revision: 6 });
  await takeSnapshot(store, '9', [itemOf(known)]);
  await store.tasks.enqueue(...place, edit('name', 'plan', 6, { title: 'A' }));
  await store.tasks.enqueue(
    ...place,
    edit('about', 'plan', 6, { description: 'B' }),
  );
  const { db, tables } = createDatabase(defaultDatabaseName, backend);
  await db.open();
  // That version counted the changes that wait before a change.
  for (const row of await tables.taskQueue.toArray()) {
    const { seen: _seen, unseen: _unseen, ...before } = row;
    assert.ok('seenRevision' in before.command.body);
    before.command.body.seenRevision = row.mutationId === 'name' ? 6 : 7;
    await tables.taskQueue.put(before);
  }
  db.close();
  await takeSnapshot(store, '3', [], { isRestored: true });
  await settle(store, {
    taskId: 'plan',
    result: 'returned',
    task: { ...known, revision: 9 },
  });
  assert.deepEqual(await fieldsOf(store), [{ title: 9 }, { description: 9 }]);
  assert.deepEqual(await seenOf(store), [9, 9]);
});

await test('a change that names another revision is a new request', async (t) => {
  const { store } = await openDevice(t);
  const known = taskOf('plan', { revision: 6 });
  await takeSnapshot(store, '9', [itemOf(known)]);
  await store.tasks.enqueue(...place, edit('name', 'plan', 6, { title: 'A' }));
  const returnAs = async (cursor: string, revision: number) => {
    const [before] = await store.tasks.list(...place);
    assert.ok(before);
    const { mutationId, command, digest } = before;
    await takeSnapshot(store, cursor, [], { isRestored: true });
    await settle(store, {
      taskId: 'plan',
      result: 'returned',
      task: { ...known, revision },
    });
    const [after] = await store.tasks.list(...place);
    assert.ok(after);
    assert.equal(after.mutationId, mutationId);
    return [
      after.command.body.mutationId === command.body.mutationId,
      after.digest === digest,
    ];
  };
  assert.deepEqual(await returnAs('3', 6), [true, true]);
  assert.deepEqual(await returnAs('4', 9), [false, false]);
});

await test('an undo names the state that came back', async (t) => {
  for (const [title, revision] of [
    ['New', 9],
    // Another person changed the title after the restore.
    ['Theirs', 1],
  ] as const) {
    const { store } = await openDevice(t);
    const before = taskOf('plan', { title: 'Old', revision: 5 });
    await takeSnapshot(store, '9', [itemOf(before)]);
    await store.tasks.enqueue(
      ...place,
      edit('change', 'plan', 5, { title: 'New' }),
    );
    const undo = (id: string) =>
      store.tasks.enqueue(
        ...place,
        edit(id, 'plan', 6, { title: 'Old' }),
        'change',
      );
    await undo('early');
    const known = { ...before, title: 'New', revision: 6 };
    await accept(store, 'change', known);
    await takeSnapshot(store, '3', [], { isRestored: true });
    await settle(store, {
      taskId: 'plan',
      result: 'returned',
      task: { ...known, title, revision: 9 },
    });
    await undo('late');
    for (const id of ['early', 'late']) {
      const waiting = (await store.tasks.list(...place)).find(
        ({ mutationId }) => mutationId === id,
      );
      assert.ok(waiting);
      const { command } =
        (await store.tasks.release(...place, waiting)) ?? waiting;
      assert.ok('seenRevision' in command.body);
      assert.equal(command.body.seenRevision, revision, `${id} ${title}`);
    }
  }
});

await test('an editor that was open before the restore names no unseen change', async (t) => {
  const { store } = await openDevice(t);
  const known = taskOf('plan', { title: 'Mine', revision: 6 });
  await takeSnapshot(store, '9', [itemOf(known)]);
  await takeSnapshot(
    store,
    '3',
    [itemOf(taskOf('plan', { title: 'Theirs', revision: 5 }))],
    { isRestored: true },
  );
  await settle(store, {
    taskId: 'plan',
    result: 'returned',
    task: { ...known, title: 'Theirs', revision: 8 },
  });
  const save = (id: string, seen: number) =>
    store.tasks.enqueue(
      ...place,
      edit(id, 'plan', seen, { title: 'Again', description: 'More' }),
      undefined,
      [],
    );
  // The first editor shows the state of before the restore.
  await save('before', 6);
  await save('after', 8);
  assert.deepEqual(await fieldsOf(store), [
    { title: 1, description: 8 },
    { title: 8, description: 8 },
  ]);
});

await test('an accepted change that the feed does not bring is kept', async (t) => {
  const { store, time } = await openDevice(t);
  await takeSnapshot(store, '9', [itemOf(taskOf('call')), itemOf(taskOf('x'))]);
  await readPage(store, '9');
  await store.tasks.enqueue(...place, {
    operation: 'completeTask',
    taskId: 'call',
    body: {
      mutationId: 'done',
      deviceId: 'device',
      seenRevision: 1,
      occurrenceId: 'call-first',
      completionId: 'end',
    },
  });
  await store.tasks.enqueue(...place, edit('back', 'x', 1, { title: 'X' }));
  time.minutes = 3;
  const call = taskOf('call', { state: 'completed', revision: 2 });
  await accept(store, 'done', call, completionOf('end', 'call'));
  const x = taskOf('x', { title: 'X', revision: 2 });
  await accept(store, 'back', x);
  await readPage(store, '10', [{ kind: 'task', task: x }], true);
  time.minutes = 4;
  await readPage(store, '10', [], true);
  assert.deepEqual(await store.tasks.lost(...place), [
    {
      task: call,
      completions: [completionOf('end', 'call')],
      reopened: [],
      knownAt: at(3),
    },
  ]);
  assert.deepEqual(await store.tasks.list(...place), []);
});

await test('a server that does not know returns any more leaves the lost to-dos on the device', async (t) => {
  const { store } = await openDevice(t);
  await takeSnapshot(store, '9', [
    itemOf(taskOf('a', { revision: 4 })),
    itemOf(taskOf('b')),
  ]);
  await takeSnapshot(store, '3', [], { isRestored: true });
  await takeSnapshot(store, '4', [itemOf(taskOf('c'))]);
  assert.deepEqual((await shownOf(store)).titles, ['a', 'b', 'c']);
  assert.equal((await store.tasks.lost(...place)).length, 2);
});

await test('with the option off, the snapshot replaces the to-dos', async (t) => {
  const { store } = await openDevice(t);
  await takeSnapshot(store, '9', [itemOf(taskOf('a', { revision: 4 }))]);
  await takeSnapshot(store, '3', [itemOf(taskOf('b'))]);
  assert.deepEqual((await shownOf(store)).titles, ['b']);
  assert.deepEqual(await store.tasks.lost(...place), []);
});

await test('a to-do that the server cannot take goes to Needs attention', async (t) => {
  const { store } = await openDevice(t);
  const odd = taskOf('odd', {
    title: 'Mine',
    description: 'typed words',
    revision: 5,
    due: { date: '2026-10-09', time: '09:00' },
    reminders: [
      { kind: 'automatic', id: 'auto' },
      ...(['sent', 'next'] as const).map((id) => ({
        kind: 'absolute' as const,
        id,
        date: '2026-10-08',
        time: '08:00',
        occurrenceId: 'odd-first',
        spent: id === 'sent',
      })),
    ],
  });
  const old = taskOf('old', { revision: 4 });
  await takeSnapshot(store, '9', [
    itemOf(odd, completionOf('done', 'odd')),
    itemOf(old, completionOf('gone', 'old')),
  ]);
  await store.tasks.enqueue(...place, edit('next', 'old', 4, { title: 'N' }));
  const theirs = taskOf('odd', { title: 'Backup', revision: 1 });
  await takeSnapshot(store, '3', [itemOf(theirs)], { isRestored: true });
  const newer = { ...theirs, title: 'Theirs', revision: 2 };
  await readPage(store, '4', [{ kind: 'task', task: newer }]);
  assert.deepEqual((await shownOf(store)).titles, ['Mine', 'old']);
  await settle(
    store,
    { taskId: 'odd', result: 'refused' },
    { taskId: 'old', result: 'expired' },
  );
  assert.deepEqual(await store.tasks.lost(...place), []);
  // The list has what the server has, with the changes of other people.
  assert.deepEqual(await shownOf(store), {
    titles: ['Theirs'],
    completions: [],
  });
  const queue = await store.tasks.list(...place);
  assert.deepEqual(
    queue.map(({ refusal, command }) => [refusal, command.operation]),
    [
      [lostTaskRefusal, 'createTask'],
      [null, 'updateTask'],
      [lostTaskRefusal, 'createTask'],
    ],
  );
  const [again, waiting, mine] = queue.map(({ command }) => command);
  // The waiting change of a to-do that the server does not have follows it.
  assert.ok(again?.operation === 'createTask' && again.body.id === 'old');
  assert.ok(waiting?.operation === 'updateTask');
  assert.equal(waiting.body.seenRevision, 1);
  assert.ok(mine?.operation === 'createTask');
  assert.notEqual(mine.body.id, 'odd');
  assert.equal(mine.body.title, 'Mine');
  assert.equal(mine.body.description, 'typed words');
  assert.deepEqual(
    mine.body.reminders?.map((reminder) => [
      reminder.id,
      reminder.kind === 'absolute' &&
        reminder.occurrenceId === mine.body.occurrenceId,
    ]),
    [
      ['auto', false],
      ['next', true],
    ],
  );
  await takeSnapshot(store, '5', [itemOf(newer)], { isRestored: true });
  assert.equal((await store.tasks.list(...place)).length, 3);
  assert.deepEqual(await store.tasks.lost(...place), []);
});

await test('Discard of a to-do that only this device has also removes its waiting changes', async (t) => {
  const { store } = await openDevice(t);
  await takeSnapshot(store, '9', [
    itemOf(taskOf('old', { revision: 4 })),
    itemOf(taskOf('other', { revision: 4 })),
  ]);
  for (const [id, task, title] of [
    ['one', 'old', 'N'],
    ['two', 'old', 'M'],
    ['three', 'other', 'O'],
  ] as const)
    await store.tasks.enqueue(...place, edit(id, task, 4, { title }));
  await takeSnapshot(store, '3', [itemOf(taskOf('other'))], {
    isRestored: true,
  });
  await settle(store, { taskId: 'old', result: 'expired' });
  const [creation] = await store.tasks.list(...place);
  assert.equal(creation?.refusal, lostTaskRefusal);
  await store.tasks.resolve(...place, creation.mutationId, null);
  assert.deepEqual(
    (await store.tasks.list(...place)).map(({ mutationId }) => mutationId),
    ['three'],
  );
});

await test('completions over the limit of one request go with the next one', async (t) => {
  const { store } = await openDevice(t);
  const ids = ['one', 'two', 'three'];
  const task = taskOf('run', { revision: 4 });
  await takeSnapshot(store, '9', [
    itemOf(task, ...ids.map((id) => completionOf(id, 'run'))),
  ]);
  await takeSnapshot(store, '3', [], { isRestored: true });
  const [lost] = await store.tasks.lost(...place);
  assert.ok(lost);
  const sent = { ...lost, completions: lost.completions.slice(0, 2) };
  const [taken, refused] = sent.completions.map(({ id }) => id);
  assert.ok(taken && refused);
  await store.tasks.settleLost(
    ...place,
    [sent],
    [
      {
        taskId: 'run',
        result: 'returned',
        task: { ...task, revision: 8 },
        completionIds: [taken],
      },
    ],
  );
  const left = ids.filter((id) => !sent.completions.some((c) => c.id === id));
  assert.deepEqual(
    (await store.tasks.lost(...place)).map(({ completions, ...rest }) => [
      rest.task.revision,
      completions.map(({ id }) => id),
    ]),
    [[4, [...left, taken]]],
  );
  // A command counts from the first answer, and not two times.
  await store.tasks.enqueue(...place, edit('later', 'run', 8, { title: 'R' }));
  await settle(store, {
    taskId: 'run',
    result: 'returned',
    task: { ...task, revision: 9 },
    completionIds: [...left, taken],
  });
  assert.deepEqual(await seenOf(store), [9]);
  assert.deepEqual((await shownOf(store)).completions, [taken, ...left].sort());
});

await test('a change between two answers keeps the number that it saw', async (t) => {
  const { store } = await openDevice(t);
  const task = taskOf('run', { revision: 4 });
  await takeSnapshot(store, '9', [
    itemOf(task, completionOf('one', 'run'), completionOf('two', 'run')),
  ]);
  await takeSnapshot(store, '3', [], { isRestored: true });
  const [lost] = await store.tasks.lost(...place);
  assert.ok(lost);
  const [first, second] = lost.completions;
  assert.ok(first && second);
  const answer = {
    taskId: 'run',
    result: 'returned',
    task: { ...task, revision: 8 },
    completionIds: [first.id],
  } as const;
  await store.tasks.settleLost(
    ...place,
    [{ ...lost, completions: [first] }],
    [answer],
  );
  const theirs = { ...task, title: 'Theirs', revision: 9 };
  await readPage(store, '10', [{ kind: 'task', task: theirs }]);
  await store.tasks.enqueue(...place, edit('later', 'run', 9, { title: 'R' }));
  await settle(store, {
    ...answer,
    task: { ...theirs, revision: 10 },
    completionIds: [first.id, second.id],
  });
  assert.deepEqual(await fieldsOf(store), [{ title: 9 }]);
});

await test('a text that a later one replaced waits in Needs attention one time', async (t) => {
  const { store } = await openDevice(t);
  const mine = taskOf('plan', {
    title: 'Mine',
    description: 'typed words',
    revision: 6,
  });
  await takeSnapshot(store, '9', [
    itemOf(mine, ...['one', 'two'].map((id) => completionOf(id, 'plan'))),
  ]);
  await takeSnapshot(store, '3', [itemOf(taskOf('plan'))], {
    isRestored: true,
  });
  const [lost] = await store.tasks.lost(...place);
  assert.ok(lost);
  const answer = {
    taskId: 'plan',
    result: 'returned',
    task: { ...mine, title: 'Theirs', revision: 7 },
    conflicts: ['title'],
  } as const;
  const [first, second] = lost.completions;
  assert.ok(first && second);
  await store.tasks.settleLost(
    ...place,
    [{ ...lost, completions: [first] }],
    [{ ...answer, completionIds: [first.id] }],
  );
  // The device still names the completion that the server took.
  assert.deepEqual(
    (await store.tasks.lost(...place)).map(({ completions }) =>
      completions.map(({ id }) => id),
    ),
    [[second.id, first.id]],
  );
  await settle(store, { ...answer, completionIds: [first.id, second.id] });
  assert.deepEqual(await store.tasks.lost(...place), []);
  assert.deepEqual(
    (await store.tasks.list(...place)).map(
      ({ refusal, conflicts, command }) => [
        refusal,
        conflicts,
        command.operation === 'updateTask' && command.body.command,
      ],
    ),
    [
      [
        'field_conflict',
        ['title'],
        { kind: 'edit', fields: { title: 'Mine' } },
      ],
    ],
  );
});

await test('a sign-out keeps the to-dos that only this device has', async (t) => {
  const { store } = await openDevice(t);
  await takeSnapshot(store, '9', [itemOf(taskOf('only here'))]);
  await takeSnapshot(store, '3', [], { isRestored: true });
  assert.deepEqual(await store.clearIdleAccounts('someone else'), ['me']);
  const copies = await store.workspaceAccessCopies(...place);
  assert.deepEqual(
    copies.map(({ path, task }) => [path, task?.operation]),
    [['only here', 'createTask']],
  );
  assert.deepEqual(await store.workspaceAccessCopies(...place), copies);
});

await test('the device names the completions that were taken back before the loss', async (t) => {
  const { store } = await openDevice(t);
  const [early, wrong] = ['early', 'wrong'].map((id) =>
    completionOf(id, 'water'),
  );
  assert.ok(early && wrong);
  await takeSnapshot(store, '9', [
    itemOf(taskOf('water', { revision: 5 }), early),
  ]);
  const older = itemOf(taskOf('water', { revision: 3 }), early, wrong);
  await takeSnapshot(store, '4', [older], { isRestored: true });
  const reopened = async () =>
    (await store.tasks.lost(...place)).map((lost) => lost.reopened);
  assert.deepEqual(await reopened(), [['wrong']]);
  // A completion that somebody makes after the restore is not one of them.
  await takeSnapshot(
    store,
    '6',
    [{ ...older, completions: [early, wrong, completionOf('next', 'water')] }],
    { isRestored: false },
  );
  assert.deepEqual(await reopened(), [['wrong']]);
});

await test('each completion goes to the server, also when there are more than 100', async (t) => {
  const { store } = await openDevice(t);
  const run = taskOf('run', { revision: 9 });
  const rows = Array.from({ length: 350 }, (_, index) => ({
    ...completionOf(`c${index}`, 'run'),
    completedAt: at(index),
  }));
  await takeSnapshot(store, '9', [itemOf(run, ...rows)]);
  const older = itemOf(taskOf('run', { revision: 2 }), ...rows.slice(0, 220));
  await takeSnapshot(store, '3', [older], { isRestored: true });
  const got = new Set<string>();
  const news: number[] = [];
  for (;;) {
    const [lost] = await store.tasks.lost(...place);
    if (!lost) break;
    const completions = lost.completions.slice(0, 100);
    const ids = completions.map(({ id }) => id);
    news.push(ids.filter((id) => !got.has(id)).length);
    for (const id of ids) got.add(id);
    await store.tasks.settleLost(
      ...place,
      [{ ...lost, completions }],
      [{ taskId: 'run', result: 'returned', task: run, completionIds: ids }],
    );
  }
  assert.deepEqual(news, [100, 100, 100, 50]);
  assert.equal((await shownOf(store)).completions.length, 350);
});

await test('a workspace with lost to-dos counts as queued until the server has them', async (t) => {
  const { store, backend } = await openDevice(t);
  const queued = () => store.queuedWorkspaces('me');
  await takeSnapshot(store, '9', [itemOf(taskOf('plan', { revision: 5 }))]);
  assert.deepEqual(await queued(), []);
  await takeSnapshot(store, '3', [], { isRestored: true });
  assert.deepEqual(await queued(), ['area']);
  assert.deepEqual(await store.queuedWorkspaces('other'), []);
  const next = await openLocalStore('https://notes.example.test', backend);
  t.after(() => next.close());
  assert.deepEqual(await next.queuedWorkspaces('me'), ['area']);
  await settle(store, {
    taskId: 'plan',
    result: 'returned',
    task: taskOf('plan', { revision: 6 }),
  });
  assert.deepEqual(await queued(), []);
});

await test('a lost answer that an empty page finds makes the workspace count as queued', async (t) => {
  const { store } = await openDevice(t);
  const known = taskOf('plan', { revision: 5 });
  await takeSnapshot(store, '9', [itemOf(known)]);
  await store.tasks.enqueue(...place, edit('name', 'plan', 5, { title: 'B' }));
  await accept(store, 'name', { ...known, title: 'B', revision: 6 });
  await readPage(store, '9', [], true);
  assert.deepEqual(await store.tasks.list(...place), []);
  assert.deepEqual(await store.queuedWorkspaces('me'), ['area']);
});

await test('a workspace where the person can only read or has no access does not count as queued', async (t) => {
  const { store } = await openDevice(t);
  const heard: string[] = [];
  t.after(store.subscribe(({ kind }) => heard.push(kind)));
  const lose = async (cursor: string) => {
    await takeSnapshot(store, cursor, [
      itemOf(taskOf('plan', { revision: 5 })),
    ]);
    await takeSnapshot(store, `${cursor}1`, [], { isRestored: true });
    assert.deepEqual(await store.queuedWorkspaces('me'), ['area']);
    heard.length = 0;
  };
  await lose('9');
  await store.tasks.showServed(...place);
  assert.ok(heard.includes('queue'));
  assert.deepEqual(await store.queuedWorkspaces('me'), []);
  await store.clearWorkspaceAccess(
    ...place,
    await store.workspaceAccessCopies(...place),
    true,
  );
  await lose('8');
  const copies = await store.workspaceAccessCopies(...place);
  assert.deepEqual(
    copies.map(({ path }) => path),
    ['plan'],
  );
  await store.clearWorkspaceAccess(...place, copies, true);
  assert.ok(heard.includes('reset'));
  assert.deepEqual(await store.queuedWorkspaces('me'), []);
});

await test('lost to-dos that cannot be read do not hide the workspaces with saves', async (t) => {
  const { store } = await openDevice(t);
  await takeSnapshot(store, '9', [itemOf(taskOf('plan', { revision: 5 }))]);
  await takeSnapshot(store, '3', [], { isRestored: true });
  await store.tasks.enqueue(
    'me',
    'second',
    edit('other', 'else', 1, { title: 'B' }),
  );
  const open = Reflect.get(IDBObjectStore.prototype, 'index');
  const broken = t.mock.method(
    IDBObjectStore.prototype,
    'index',
    function (this: IDBObjectStore, name: string): IDBIndex {
      if (this.name === 'tasks') throw new DOMException('no', 'UnknownError');
      return Reflect.apply(open, this, [name]);
    },
  );
  assert.deepEqual(await store.queuedWorkspaces('me'), ['second']);
  broken.mock.restore();
  assert.deepEqual([...(await store.queuedWorkspaces('me'))].sort(), [
    'area',
    'second',
  ]);
});

await test('a person who can only read sees the state of the server', async (t) => {
  const { store } = await openDevice(t);
  const [first, second] = ['one', 'two'].map((id) => completionOf(id, 'water'));
  assert.ok(first && second);
  const water = taskOf('water', { title: 'Water later', revision: 5 });
  await takeSnapshot(store, '9', [
    itemOf(water, first, second),
    itemOf(taskOf('made')),
  ]);
  const older = taskOf('water', { title: 'Water', revision: 2 });
  await takeSnapshot(store, '4', [itemOf(older, first)], { isRestored: true });
  await store.tasks.showServed(...place);
  const served = { titles: ['Water'], completions: ['one'] };
  assert.deepEqual(await shownOf(store), served);
  await takeSnapshot(store, '4', [itemOf(older, first)], { isRestored: false });
  assert.deepEqual(await shownOf(store), served);
  await readPage(store, '5', [
    { kind: 'task', task: { ...older, title: 'Theirs', revision: 3 } },
  ]);
  assert.deepEqual((await shownOf(store)).titles, ['Theirs']);

  // Another device gave "made" back, and a list comes before the feed.
  const made = taskOf('made', { title: 'Made' });
  await store.tasks.cacheList(...place, 'today', [made], '5');
  assert.deepEqual(await store.tasks.readList(...place, 'today'), [made]);
  assert.deepEqual((await shownOf(store)).titles, ['Made', 'Theirs']);

  // The device keeps what it had, for a person who can write later.
  const lost = await store.tasks.lost(...place);
  assert.deepEqual(
    lost.map(({ task, completions }) => [
      task.title,
      completions.map(({ id }) => id),
    ]),
    [
      ['made', []],
      ['Water later', ['two', 'one']],
    ],
  );
  await settle(
    store,
    { taskId: 'made', result: 'returned', task: taskOf('made') },
    { taskId: 'water', result: 'returned', task: { ...water, revision: 6 } },
  );
  assert.deepEqual((await shownOf(store)).titles, ['Water later', 'made']);
});

await test('a command gets a new request when the answer can come from a loss', async (t) => {
  const { store } = await openDevice(t);
  await takeSnapshot(store, '9', [itemOf(taskOf('call', { revision: 7 }))]);
  await store.tasks.enqueue(...place, edit('name', 'call', 7, { title: 'A' }));
  await store.tasks.enqueue(...place, edit('undo', 'call', 8, {}), 'name');
  const read = async () => {
    const [entry, undo] = await store.tasks.list(...place);
    assert.ok(entry && undo);
    return { entry, undo };
  };
  const { entry } = await read();
  const unchanged = (revision: number) => ({
    kind: 'unchanged' as const,
    task: taskOf('call', { revision }),
    conflicts: [],
  });
  const asks = (answer: Parameters<typeof store.tasks.askAgain>[3]) =>
    store.tasks.askAgain(...place, entry, answer);
  assert.equal(await asks(unchanged(7)), false);
  assert.deepEqual((await read()).entry, entry);
  assert.equal(await asks(unchanged(5)), true);
  const { entry: next, undo } = await read();
  assert.equal(next.mutationId, 'name');
  assert.equal(undo.follows, 'name');
  assert.notEqual(next.command.body.mutationId, 'name');
  assert.notEqual(next.digest, entry.digest);
  // The answer to the first request comes too late for the new one.
  assert.equal(await asks({ kind: 'refused', reason: 'invalid' }), false);
  assert.equal(
    await store.tasks.askAgain(...place, next, {
      kind: 'refused',
      reason: 'invalid',
    }),
    true,
  );
});
