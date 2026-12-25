/**
 * Task changes that the server fails to process, with the real queue and the
 * real rules of the server.
 */
import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import {
  applyTaskCommand,
  completeTask,
  completionFields,
  generateUUID,
  mergeReturnedTask,
  reopenTask,
  type Task,
  type TaskCompletion,
  type TaskEditField,
  type TaskFeedRecord,
  type TaskReturnResult,
} from '@tidynotebook/core';
import { openLocalStore } from '@tidynotebook/storage-browser';
import {
  pushTaskQueue,
  type LostTask,
  type QueuedTaskCommand,
  type TaskAnswer,
} from '@tidynotebook/sync';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { applyTaskAgain } from '../attention/apply-task-again.ts';
import { taskKey } from './completion-feedback.ts';
import { currentTasks } from './current-tasks.ts';
import type { ShownTask } from './pending.ts';
import { createTaskCommands } from './task-commands.ts';
import { saveEdits, undoEdits, type SavedEdit } from './task-edits.ts';

const area = ['me', 'workspace'] as const;
const hour = 3_600_000;
const fieldNames = [
  'title',
  'description',
  'priority',
  'due',
  'assigneeId',
  'repeat',
] as const;
type Command = Extract<
  QueuedTaskCommand,
  { operation: 'updateTask' }
>['body']['command'];
type Fields = Pick<
  Extract<Command, { kind: 'edit' }>['fields'],
  (typeof fieldNames)[number]
>;
const editOf = (fields: Fields) => ({
  kind: 'edit' as const,
  fields,
  ...(fields.due !== undefined && { nextOccurrenceId: generateUUID() }),
});
/** `stores` keeps the change and still answers with an error. */
type Fault = 'fails' | 'stores';

const first: Task = {
  id: 'task',
  title: 'Old title',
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

const taskIds = ['task', 'second', 'third'] as const;

/** One task on a server that keeps the revision of each field. */
function serverOf(
  faults: ReadonlyMap<string, Fault>,
  id: string,
  start: Task = first,
  tick: () => number = () => 0,
) {
  let task: Task = { ...start, id };
  /** The completions that no reopen took back, with their revisions. */
  const done: { completion: TaskCompletion; revision: number }[] = [];
  const edited = { due: 0, description: 0 };
  /** What the feed tells of the completions after its last page. */
  const news: TaskFeedRecord[] = [];
  let fieldRevisions: Partial<Record<TaskEditField, number>> = {};
  let answers = new Map<string, TaskAnswer>();
  let bodies = new Map<string, string>();
  /** When each revision came, and what the device of a return knew. */
  let times = new Map<number, number>();
  let returns = new Map<number, number>();
  const write = (fields: Fields, seenRevision?: number): TaskAnswer => {
    const outcome = applyTaskCommand(
      task,
      { ...editOf(fields), seenRevision },
      {
        role: 'owner',
        at: '2026-12-25T10:00:00Z',
        automaticId: null,
        member: () => true,
        fieldRevisions,
      },
    );
    if (outcome.kind === 'unchanged') return { ...outcome, task };
    if (outcome.kind !== 'applied')
      return { kind: 'refused', reason: 'invalid' };
    task = outcome.task;
    times.set(task.revision, tick());
    for (const field of outcome.changed) {
      Object.assign(fieldRevisions, { [field]: task.revision });
      if (field === 'due' || field === 'description')
        edited[field] = task.revision;
    }
    return outcome;
  };
  const check = (
    command: Extract<
      QueuedTaskCommand,
      { operation: 'completeTask' | 'reopenTask' }
    >,
  ): TaskAnswer => {
    const latest = done.at(-1);
    const outcome =
      command.operation === 'completeTask'
        ? completeTask(task, {
            ...command.body,
            accountId: 'me',
            role: 'owner',
            at: '2026-12-25T10:00:00Z',
            today: '2026-12-25',
          })
        : reopenTask(
            task,
            latest?.completion ?? null,
            command.body.completionId,
            'owner',
            {
              due: edited.due > (latest?.revision ?? 0),
              description: edited.description > (latest?.revision ?? 0),
            },
          );
    if (outcome.kind === 'unchanged')
      return { ...outcome, task, conflicts: [] };
    if (outcome.kind === 'refused') {
      assert.ok(outcome.reason !== 'permission');
      return { kind: 'refused', reason: outcome.reason };
    }
    for (const field of completionFields(task, outcome.task))
      Object.assign(fieldRevisions, { [field]: outcome.task.revision });
    task = outcome.task;
    if (outcome.kind === 'completed') {
      const { completion } = outcome;
      done.push({ completion, revision: task.revision });
      news.push({ kind: 'task_completion', completion });
    } else {
      done.pop();
      const { occurrenceId } = task;
      const { completionId } = outcome;
      news.push({
        kind: 'task_reopen',
        taskId: id,
        occurrenceId,
        completionId,
      });
    }
    return outcome;
  };
  return {
    get task() {
      return task;
    },
    page: (): readonly TaskFeedRecord[] => [
      { kind: 'task', task },
      ...news.splice(0),
    ],
    write,
    get answers() {
      return answers;
    },
    get fieldRevisions() {
      return fieldRevisions;
    },
    /** Keeps the state of now. The answer brings the server back to it. */
    backup() {
      const kept = { task, fieldRevisions: { ...fieldRevisions } };
      const maps = [
        new Map(answers),
        new Map(bodies),
        new Map(times),
        new Map(returns),
      ] as const;
      return () => {
        task = kept.task;
        fieldRevisions = { ...kept.fieldRevisions };
        answers = new Map(maps[0]);
        bodies = new Map(maps[1]);
        times = new Map(maps[2]);
        returns = new Map(maps[3]);
        return task.revision;
      };
    },
    /** Takes the state of the device back, as the server does it. */
    takeBack(sent: LostTask): TaskReturnResult & { readonly task: Task } {
      const since = sent.knownAt === null ? 0 : Date.parse(sent.knownAt);
      const merge = mergeReturnedTask(
        { ...sent.task, completions: [], reopened: [], knownFor: 0 },
        {
          task,
          completions: [],
          changes: Object.fromEntries(
            Object.entries(fieldRevisions).map(([field, revision]) => [
              field,
              {
                isLater: (times.get(revision) ?? 0) > since,
                knownRevision: returns.get(revision) ?? null,
              },
            ]),
          ),
          isForked: [...times].some(
            ([revision, at]) => revision <= sent.task.revision && at > since,
          ),
          knownRevision: Math.max(0, ...returns.values()),
          returnedCompletions: new Set(),
        },
        {
          workspaceId: 'workspace',
          accountId: 'me',
          member: () => true,
          ownApp: () => true,
          keyIsFree: true,
          now: new Date(tick()),
        },
      );
      assert.ok(merge.kind === 'merged');
      // The server keeps no receipt of a request that failed.
      for (const request of bodies.keys())
        if (!answers.has(request)) bodies.delete(request);
      if (merge.isRecorded) {
        task = merge.task;
        for (const field of merge.changed)
          Object.assign(fieldRevisions, { [field]: task.revision });
        times.set(task.revision, tick());
        returns.set(task.revision, sent.task.revision);
      }
      return {
        taskId: id,
        result: merge.isRecorded ? 'returned' : 'unchanged',
        task,
        completionIds: [],
        ...(merge.conflicts.length > 0 && { conflicts: merge.conflicts }),
      };
    },
    /** The answer to one request, or `null` for an error. */
    receive(command: QueuedTaskCommand, row: string): TaskAnswer | null {
      const { operation, body } = command;
      const fault = faults.get(row);
      const known = answers.get(body.mutationId);
      const text = JSON.stringify(body);
      assert.equal(bodies.get(body.mutationId) ?? text, text, 'another body');
      bodies.set(body.mutationId, text);
      if (fault === 'fails') return null;
      const answerNow = () => {
        if (operation === 'completeTask' || operation === 'reopenTask')
          return check(command);
        assert.ok(operation === 'updateTask' && body.command.kind === 'edit');
        return write(body.command.fields, body.seenRevision);
      };
      const answer = known ?? answerNow();
      answers.set(body.mutationId, answer);
      return fault === 'stores' ? null : answer;
    },
  };
}

async function setUp(
  t: TestContext,
  onAnswer?: (
    command: QueuedTaskCommand,
    answer: TaskAnswer | null,
    row: string,
  ) => void,
  start: Task = first,
) {
  let time = Date.UTC(2026, 11, 25);
  const store = await openLocalStore('https://notes.example.test', {
    indexedDB: new IDBFactory(),
    IDBKeyRange,
    now: () => time,
  });
  t.after(() => store.close());
  await store.tasks.cacheOpenTasks(
    ...area,
    taskIds.map((id) => ({ ...start, id })),
  );
  const faults = new Map<string, Fault>();
  const servers = new Map<string, ReturnType<typeof serverOf>>(
    taskIds.map((id) => [id, serverOf(faults, id, start, () => (time += 1))]),
  );
  const serverFor = (id: string) => {
    const found = servers.get(id);
    assert.ok(found);
    return found;
  };
  const server = serverFor('task');
  let now = 0;
  let cursor = 0;
  /** The changes whose request got another ID. */
  const renewed = new Map<string, string>();
  const broken: unknown[] = [];
  const shown = (): Promise<readonly ShownTask[]> =>
    currentTasks({
      store,
      accountId: 'me',
      workspaceId: 'workspace',
      role: 'owner',
      zoneOf: () => 'UTC',
    });
  const seen = async (id = 'task'): Promise<ShownTask> => {
    const task = (await shown()).find((candidate) => candidate.id === id);
    assert.ok(task);
    return task;
  };
  const list = async () =>
    (await store.tasks.list(...area)).filter(
      ({ command }) => 'taskId' in command && servers.has(command.taskId),
    );
  const edit = async (
    mutationId: string,
    fields: Fields,
    follows?: string,
    from?: ShownTask,
  ) => {
    const task = from ?? (await seen());
    await store.tasks.enqueue(
      ...area,
      {
        operation: 'updateTask',
        taskId: 'task',
        body: {
          deviceId: 'device',
          mutationId,
          seenRevision: task.revision,
          command: editOf(fields),
        },
      },
      follows,
      task.counted ?? [],
    );
  };
  /** One pass, in which the server also accepts a change of another task. */
  const push = async () => {
    const proof = `proof-${String(now)}`;
    await store.tasks.enqueue(...area, {
      operation: 'purgeTask',
      taskId: proof,
      body: { deviceId: 'device', mutationId: proof, seenRevision: 1 },
    });
    await pushTaskQueue(
      store.tasks,
      ...area,
      async (command) => {
        let answer: TaskAnswer | null = null;
        // The queue reads an error of the sender as a lost connection.
        try {
          if (command.operation === 'purgeTask')
            answer = { kind: 'purged', taskId: command.taskId };
          else {
            assert.ok('taskId' in command);
            const request = command.body.mutationId;
            const row = renewed.get(request) ?? request;
            answer = serverFor(command.taskId).receive(command, row);
            onAnswer?.(command, answer, row);
          }
        } catch (error) {
          broken.push(error);
        }
        return answer === null
          ? {
              ok: false,
              problem: { status: 500, code: 'internal_error', fileIds: [] },
            }
          : { ok: true, value: answer };
      },
      {
        signal: new AbortController().signal,
        clock: () => now,
        random: () => 0,
        id: () => 'id',
        sleep: async () => {},
        announce: () => {},
      },
      async () => 'done',
    );
    if (broken.length > 0) throw broken[0];
    now += hour;
  };
  return {
    store,
    server,
    serverFor,
    faults,
    shown,
    seen,
    list,
    edit,
    push,
    /** Sends until the change waits in Needs attention. */
    park: async (mutationId: string, fault: Fault = 'fails') => {
      faults.set(mutationId, fault);
      for (let pass = 0; pass < 6; pass += 1) await push();
      const row = (await list()).find(
        (entry) => entry.mutationId === mutationId,
      );
      assert.equal(row?.refusal, 'internal_error');
    },
    applyAgain: async (mutationId: string) => {
      const row = (await list()).find(
        (entry) => entry.mutationId === mutationId,
      );
      assert.ok(row);
      faults.delete(mutationId);
      const again = await applyTaskAgain(store, ...area, 'owner', row);
      return again.mutationId;
    },
    discard: (mutationId: string) =>
      store.tasks.resolve(...area, mutationId, null),
    /** The feed brings the task of the server to this device. */
    feed: () => {
      const previous = cursor === 0 ? null : String(cursor);
      cursor += 1;
      return store.applyRemoteChanges(
        ...area,
        [...servers.values()].flatMap(({ page }) =>
          page().map((taskRecord) => ({
            file: null,
            purgedFileId: null,
            taskRecord,
          })),
        ),
        String(cursor),
        previous,
        2,
      );
    },
    /** An empty page tells the device that it has the newest state. */
    proveCurrent: () =>
      store.applyRemoteChanges(
        ...area,
        [],
        String(cursor),
        cursor === 0 ? null : String(cursor),
        2,
      ),
    /** The device reads a server that lost work, and gives its state back. */
    readRestored: async () => {
      const base = await store.readCursor(...area);
      const answers = (await store.tasks.list(...area)).filter(
        ({ accepted }) => accepted !== undefined,
      );
      const token = `snapshot-${String((cursor += 1))}`;
      await store.stageSnapshot(
        ...area,
        token,
        [],
        String(cursor),
        base,
        'engine',
        [...servers.values()].map(({ task }) => ({
          kind: 'task',
          task,
          completions: [],
        })),
        2,
      );
      await store.activateSnapshot(token, answers, { isRestored: true });
      const lost = await store.tasks.lost(...area);
      const results = lost.map((sent) =>
        serverFor(sent.task.id).takeBack(sent),
      );
      await store.tasks.settleLost(...area, lost, results);
      assert.deepEqual(await store.tasks.lost(...area), []);
      for (const { mutationId, command } of await list())
        renewed.set(command.body.mutationId, mutationId);
      return lost.map(({ task }, index) => ({
        device: task,
        result: results[index]?.result,
      }));
    },
    refusals: async () =>
      (await list())
        .filter(({ refusal }) => refusal !== null)
        .map(({ mutationId, refusal }) => [mutationId, refusal]),
  };
}

for (const isRead of [true, false])
  await test(`a save from a screen that ${isRead ? 'showed' : 'did not show'} the stored words of a failed change`, async (t) => {
    const app = await setUp(t);
    const older = await app.seen();
    await app.edit('one', { title: 'one' });
    await app.park('one', 'stores');
    await app.feed();
    const editor = isRead ? await app.seen() : older;
    assert.equal(editor.title, isRead ? 'one' : 'Old title');
    await app.applyAgain('one');
    await app.edit('two', { title: 'two' }, undefined, editor);
    for (let pass = 0; pass < 3; pass += 1) await app.push();
    assert.equal(app.server.task.title, isRead ? 'two' : 'one');
    assert.deepEqual(
      await app.refusals(),
      isRead ? [] : [['two', 'field_conflict']],
    );
  });

await test('an open editor replaces a change that was applied again under the words that it shows', async (t) => {
  const app = await setUp(t);
  await app.edit('one', { title: 'one' });
  await app.park('one');
  await app.edit('two', { title: 'two', description: 'two' });
  const editor = await app.seen();
  await app.applyAgain('one');
  // The words that were typed over the failed change stay on the screen.
  assert.equal((await app.seen()).title, 'two');
  app.server.write({ description: 'other device' });
  await app.push();
  assert.equal(app.server.task.title, 'one');
  await app.edit('three', { title: 'three' }, undefined, editor);
  await app.push();
  assert.equal(app.server.task.title, 'three');
  assert.equal(app.server.task.description, 'other device');
  assert.deepEqual(await app.refusals(), [['two', 'field_conflict']]);
});

await test('words that wait behind a parked change stay on the screen', async (t) => {
  const { edit, park, seen, server, discard, push, refusals } = await setUp(t);
  await edit('one', { title: 'one' });
  await edit('two', { title: 'two' });
  await park('one');
  assert.equal((await seen()).title, 'two');
  await discard('one');
  await push();
  assert.equal(server.task.title, 'two');
  assert.deepEqual(await refusals(), []);
});

for (const next of ['Discard', 'Apply again'] as const)
  await test(`words typed after the parking get no false conflict: ${next}`, async (t) => {
    const app = await setUp(t);
    await app.edit('one', { title: 'one' });
    await app.edit('two', { title: 'two' });
    await app.park('one');
    await app.edit('three', { title: 'three' });
    await (next === 'Discard' ? app.discard('one') : app.applyAgain('one'));
    await app.edit('four', { description: 'four' });
    await app.push();
    assert.equal(app.server.task.title, 'three');
    assert.equal(app.server.task.description, 'four');
    assert.deepEqual(await app.refusals(), []);
  });

await test('Apply again with a change of another device between keeps the unseen words', async (t) => {
  const app = await setUp(t);
  await app.edit('one', { title: 'one' });
  await app.edit('two', { title: 'two' });
  await app.edit('three', { description: 'three' });
  await app.park('one');
  app.server.write({ description: 'other device' });
  await app.applyAgain('one');
  await app.push();
  assert.equal(app.server.task.title, 'two');
  assert.equal(app.server.task.description, 'other device');
  assert.deepEqual(await app.refusals(), [['three', 'field_conflict']]);
});

await test('a change that is parked two times counts each later change one time', async (t) => {
  const app = await setUp(t);
  await app.edit('one', { title: 'one' });
  await app.edit('two', { title: 'two' });
  await app.park('one');
  await app.applyAgain('one');
  await app.edit('three', { title: 'three' });
  await app.park('one');
  assert.equal((await app.seen()).title, 'three');
  await app.discard('one');
  await app.push();
  assert.equal(app.server.task.title, 'three');
  assert.deepEqual(await app.refusals(), []);
});

await test('Discard of a change with an undo does not replace unseen words', async (t) => {
  for (const isChanged of [true, false]) {
    const app = await setUp(t);
    await app.edit('one', { title: 'one' });
    await app.edit('undo', { title: 'Old title' }, 'one', first);
    await app.edit('later', { title: 'later' });
    await app.park('one');
    if (isChanged) app.server.write({ title: 'other device' });
    await app.discard('one');
    assert.deepEqual(
      (await app.list()).map(({ mutationId }) => mutationId),
      ['later'],
    );
    await app.push();
    assert.equal(app.server.task.title, isChanged ? 'other device' : 'later');
    assert.deepEqual(
      await app.refusals(),
      isChanged ? [['later', 'field_conflict']] : [],
    );
  }
});

await test('the undo goes when the server stored the change that it called a failure', async (t) => {
  const app = await setUp(t);
  await app.edit('one', { title: 'one' });
  await app.edit('undo', { title: 'Old title' }, 'one', first);
  await app.park('one', 'stores');
  assert.equal(app.server.task.title, 'one');
  await app.feed();
  await app.discard('one');
  await app.push();
  assert.equal(app.server.task.title, 'Old title');
  assert.deepEqual(await app.refusals(), []);
});

await test('a failed undo counts its first try, which has the answered revision', async (t) => {
  const app = await setUp(t);
  await app.edit('one', { title: 'one' });
  await app.edit('undo', { title: 'Old title' }, 'one', first);
  app.faults.set('undo', 'fails');
  await app.push();
  const undo = (await app.list()).find(
    ({ mutationId }) => mutationId === 'undo',
  );
  assert.equal(undo?.follows, undefined);
  assert.equal(undo?.failed?.count, 1);
});

await test('a change that failed one time and is then refused is no longer a failed one', async (t) => {
  const app = await setUp(t);
  await app.edit('one', { title: 'one' });
  app.faults.set('one', 'fails');
  await app.push();
  app.faults.delete('one');
  app.server.write({ title: 'other device' });
  await app.push();
  const [row] = await app.list();
  assert.equal(row?.refusal, 'field_conflict');
  assert.equal(row?.failed, undefined);
  await app.feed();
  assert.notEqual(await app.applyAgain('one'), 'one');
  await app.push();
  assert.equal(app.server.task.title, 'one');
});

for (const [name, happens] of [
  [
    'a refused change',
    async (app: Awaited<ReturnType<typeof setUp>>) => {
      await app.park('one');
      app.server.write({ description: 'other device' });
    },
  ],
  [
    'an accepted change',
    async (app: Awaited<ReturnType<typeof setUp>>) => {
      app.server.write({ description: 'other device' });
      await app.push();
    },
  ],
] as const)
  for (const isRead of [true, false])
    await test(`an open editor that counts ${name} keeps unseen words: feed ${isRead ? 'before' : 'after'} the save`, async (t) => {
      const app = await setUp(t);
      await app.edit('one', { title: 'one' });
      const open = await app.seen();
      assert.deepEqual([open.revision, open.counted], [6, ['one']]);
      await happens(app);
      if (isRead) await app.feed();
      await app.edit('two', { description: 'two' }, undefined, open);
      await app.discard('one');
      await app.push();
      assert.equal(app.server.task.description, 'other device');
      assert.deepEqual(await app.refusals(), [['two', 'field_conflict']]);
    });

await test('an open editor counts a change that still waits or that came through', async (t) => {
  for (const isSent of [true, false]) {
    const app = await setUp(t);
    await app.edit('one', { title: 'one' });
    const open = await app.seen();
    if (isSent) await app.push();
    await app.edit('two', { title: 'two' }, undefined, open);
    await app.push();
    assert.equal(app.server.task.title, 'two');
    assert.deepEqual(await app.refusals(), []);
  }
});

await test('an open editor does not count the same change of another device as its own', async (t) => {
  const app = await setUp(t);
  await app.edit('one', { title: 'one' });
  const open = await app.seen();
  await app.park('one');
  app.server.write({ title: 'one', description: 'other device' });
  await app.feed();
  await app.discard('one');
  await app.edit('two', { description: 'two' }, undefined, open);
  await app.push();
  assert.equal(app.server.task.description, 'other device');
  assert.deepEqual(await app.refusals(), [['two', 'field_conflict']]);
});

await test('an open editor does not count the undo of a parked change', async (t) => {
  const app = await setUp(t);
  await app.edit('one', { title: 'one' });
  await app.edit('undo', { title: 'Old title' }, 'one', first);
  const open = await app.seen();
  await app.park('one');
  app.server.write({ description: 'other device' });
  await app.edit('two', { description: 'two' }, undefined, open);
  await app.applyAgain('one');
  await app.push();
  assert.equal(app.server.task.description, 'other device');
  assert.deepEqual(await app.refusals(), [['two', 'field_conflict']]);
});

for (const isUndone of [false, true])
  await test(`Apply again keeps its words before a save of an older screen: ${isUndone ? 'with' : 'without'} an undo`, async (t) => {
    const app = await setUp(t);
    const open = await app.seen();
    app.server.write({ description: 'other device' });
    await app.feed();
    const read = await app.seen();
    await app.edit('one', { description: 'other device, one' });
    if (isUndone)
      await app.edit('undo', { description: 'other device' }, 'one', read);
    await app.park('one');
    await app.edit('two', { description: 'two' }, undefined, open);
    await app.applyAgain('one');
    await app.push();
    assert.equal(
      app.server.task.description,
      isUndone ? 'other device' : 'other device, one',
    );
    assert.deepEqual(await app.refusals(), [['two', 'field_conflict']]);
  });

await test('a save after a kept change gets no conflict for no reason', async (t) => {
  for (const next of ['applyAgain', 'discard'] as const) {
    const old = await setUp(t);
    const open = await old.seen();
    await old.edit('one', { description: 'one' });
    await old.park('one');
    await old.edit('two', { description: 'two' }, undefined, open);
    await old[next]('one');
    await old.push();
    assert.equal(old.server.task.description, 'two');
    assert.deepEqual(await old.refusals(), []);

    const recent = await setUp(t);
    await recent.edit('one', { description: 'one' });
    await recent.park('one');
    recent.server.write({ title: 'other device' });
    await recent.edit('two', { description: 'two' });
    await recent[next]('one');
    await recent.push();
    assert.equal(recent.server.task.description, 'two');
    assert.deepEqual(await recent.refusals(), []);
  }
});

/** The mulberry32 generator, so a failing case repeats from its seed. */
function randomOf(seed: number) {
  let state = seed >>> 0;
  const next = (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = Math.imul(state ^ (state >>> 15), state | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 2 ** 32;
  };
  return {
    chance: (probability: number) => next() < probability,
    pick: <T>(values: readonly T[]): T | undefined =>
      values[Math.floor(next() * values.length)],
  };
}

type Typed = {
  readonly taskId: string;
  readonly fields: Fields;
  /** The task before the change, for an undo. */
  readonly before: Task;
  /** The last revision that this device had read, for each edited field. */
  readonly known: Partial<Record<keyof Fields, number>>;
  readonly follows?: string;
  /** Whether an editor that was open for some time wrote it. */
  readonly isOpen?: true;
  /** The changes of this device that an open editor did not show. */
  readonly unseen?: ReadonlySet<string>;
  /** The waiting changes that an open editor showed. */
  readonly shown?: readonly string[];
  /** The changes on the screen or in Needs attention when it was typed. */
  readonly over?: ReadonlySet<string>;
  /**
   * Whether it is on top of a waiting change of such an editor, or on a state
   * from before the one that the device gave back.
   */
  readonly isOnOpen?: boolean;
  /** A restore moved the task after a newer change than this one. */
  readonly isBehind?: boolean;
  /** Whether it is a part of one change of many tasks. */
  readonly isOfMany?: boolean;
  /** Whether it completes the task or takes a completion back. */
  readonly isCheck?: boolean;
};

/** What the test knows about one task. */
type Known = {
  /** The last revision that this device has read. */
  known: number;
  /** The newest state that the server gave to this device. */
  state: Task;
  /** What the other device wrote, by the revision of the server. */
  readonly foreign: Map<number, Fields>;
  /** The changes of this device, by the revision that they gave the task. */
  readonly own: Map<number, readonly OwnChange[]>;
  /**
   * The changes of this device that the server answered, with the revision
   * that the person knows of each field since then.
   */
  readonly answered: Map<string, Typed['known']>;
  /** The changes that the server stored and answered with an error. */
  readonly stored: Set<string>;
  /** The revisions of changes that the server took only in part. */
  readonly partial: Set<number>;
  writes: Partial<Record<TaskEditField, number>>;
  /** The task on the server. */
  held: Task;
};

type OwnChange = {
  readonly id: string;
  /** Empty for a completion, which can change any field. */
  readonly fields: Fields;
  readonly isCheck?: boolean;
};

const sameRevision = (revision: number): Typed['known'] =>
  Object.fromEntries(fieldNames.map((field) => [field, revision]));

const pickFields = (
  fields: Fields,
  isPicked: (field: (typeof fieldNames)[number]) => boolean,
): Fields =>
  Object.fromEntries(
    fieldNames.flatMap((field) =>
      fields[field] !== undefined && isPicked(field)
        ? [[field, fields[field]]]
        : [],
    ),
  );

/** A repeating task with steps, which a completion moves and unchecks. */
const daily: Task = {
  ...first,
  description: '- [x] first step',
  due: { date: '2099-01-01' },
  repeat: {
    pattern: { frequency: 'daily' },
    interval: 1,
    anchor: '2026-12-25',
  },
};

/**
 * One person who types while the server fails, and another device. A wide day
 * changes all fields. In a day with checks, the person also completes the task
 * and takes that back, with an open editor beside it. In a day with a restore,
 * the server also goes back to an earlier state.
 */
async function randomDay(
  t: TestContext,
  seed: number,
  isWide = false,
  hasChecks = false,
  hasRestore = false,
) {
  const random = randomOf(seed);
  const typed = new Map<string, Typed>();
  const gone = new Set<string>();
  const byTask = new Map<string, Known>(
    taskIds.map((id) => [
      id,
      {
        known: first.revision,
        state: { ...(hasChecks ? daily : first), id },
        foreign: new Map(),
        own: new Map(),
        answered: new Map(),
        stored: new Set(),
        partial: new Set(),
        writes: {},
        held: first,
      },
    ]),
  );
  const of = (id: string): Known => {
    const found = byTask.get(id);
    assert.ok(found);
    return found;
  };
  /**
   * The last revision that the person can know of each field. A waiting change
   * hides the newer values of its fields. An open editor can know less than an
   * earlier change, but the person knows what both showed.
   */
  const knownOf = ({ id, counted = [] }: ShownTask): Typed['known'] => {
    const { known } = of(id);
    const hidden: Typed['known'] = {};
    for (const change of counted)
      for (const field of fieldNames) {
        const last = typed.get(change)?.known[field];
        if (last !== undefined)
          hidden[field] = Math.max(hidden[field] ?? 0, last);
      }
    return {
      ...Object.fromEntries(fieldNames.map((field) => [field, known])),
      ...hidden,
    };
  };
  const only = (known: Typed['known'], fields: Fields): Typed['known'] =>
    Object.fromEntries(
      Object.entries(known).filter(([field]) => field in fields),
    );
  const isOnOpen = ({ counted = [] }: ShownTask, fields: Fields) =>
    counted.some((id) => {
      const change = typed.get(id);
      return (
        !!(change?.isOpen || change?.isOnOpen) &&
        Object.keys(fields).some((field) => field in change.fields)
      );
    });
  let count = 0;
  const word = () => `word ${String((count += 1))}`;
  const words = () => (hasChecks ? `- [x] ${word()}` : word());
  /** A new value of a field that is not a text. */
  const choice = (): Fields => {
    const next = (count += 1);
    return (
      random.pick<Fields>([
        { due: { date: `${String(2030 + next)}-01-01` } },
        { assigneeId: `member-${String(next)}` },
        {
          repeat: {
            pattern: { frequency: 'daily' },
            interval: next,
            anchor: '2026-12-25',
          },
        },
      ]) ?? {}
    );
  };
  /** The same words as always, and in a wide day often other fields too. */
  const more = (fields: Fields): Fields =>
    !isWide || random.chance(0.4)
      ? fields
      : random.chance(0.7)
        ? choice()
        : { ...fields, ...choice() };
  const app = await setUp(
    t,
    (command, answer, row) => {
      assert.ok('taskId' in command);
      const task = of(command.taskId);
      const { foreign, partial, writes: before, held } = task;
      const server = app.serverFor(command.taskId);
      const { answers, fieldRevisions } = server;
      const isForeign = (revision: number, field: keyof Fields) =>
        foreign.get(revision)?.[field] !== undefined;
      const ownAt = (revision: number, field: keyof Fields) =>
        task.own
          .get(revision)
          ?.find(
            ({ fields, isCheck }) => isCheck || fields[field] !== undefined,
          );
      const writes = { ...fieldRevisions };
      task.writes = writes;
      task.held = server.task;
      const own = typed.get(row);
      assert.ok(own);
      if (answer === null && app.faults.get(row) === 'stores')
        task.stored.add(row);
      if (answer === null || !('kind' in answer)) return;
      assert.notDeepEqual(answer, { kind: 'refused', reason: 'invalid' });
      if (!('task' in answer)) return;
      task.answered.set(row, sameRevision(answer.task.revision));
      const seen = (field: keyof Fields) =>
        own.follows === undefined
          ? (own.known[field] ?? 0)
          : (task.answered.get(own.follows)?.[field] ??
            revisionOf(answers.get(own.follows)));
      const fields = fieldNames.filter(
        (field) => own.fields[field] !== undefined,
      );
      const isConflict = 'conflicts' in answer && answer.conflicts.length > 0;
      // The queue keeps the whole change when a part of it is in conflict.
      if (!isConflict && answer.task.revision > task.state.revision)
        task.state = answer.task;
      if (isConflict)
        assert.ok(
          own.isOpen ||
            own.isOnOpen ||
            [...foreign.keys(), ...partial].some((revision) =>
              fields.some((field) => revision > seen(field)),
            ) ||
            [...gone].some((id) => answers.has(id) || task.stored.has(id)),
          'a conflict with no change of another device',
        );
      else if (answer.kind === 'applied' && writes !== before)
        for (const field of fields) {
          const last = before[field] ?? 0;
          if (last !== writes[field])
            assert.ok(
              !(isForeign(last, field) && last > seen(field)),
              'unseen words were replaced',
            );
          // A completion changes a value and does not hold it.
          const holder = Math.max(
            0,
            ...[
              ...foreign,
              ...[...task.own].flatMap(([at, changes]) =>
                changes.map((change) => [at, change.fields] as const),
              ),
            ]
              .filter(([, held]) => held[field] !== undefined)
              .map(([at]) => at),
          );
          if (last !== writes[field])
            assert.ok(
              !(isForeign(holder, field) && holder > seen(field)),
              'unseen words that a completion changed were replaced',
            );
          if (last !== writes[field])
            assert.ok(
              ![...foreign].some(
                ([revision, other]) =>
                  other[field] !== undefined &&
                  revision > seen(field) &&
                  revision <=
                    (typed.get(ownAt(last, field)?.id ?? '')?.known[field] ??
                      0),
              ),
              'a change from an older screen replaced newer words',
            );
        }
      if (answer.kind === 'applied' && writes !== before)
        for (const field of fields) {
          const hidden = ownAt(before[field] ?? 0, field);
          // A failed change can be on the server, and then the editor showed
          // the value of it with no waiting change. A completion also writes
          // values that are not its fields.
          const isValueShown: boolean =
            JSON.stringify(own.before[field]) === JSON.stringify(held[field]);
          // The person knew the hidden words, and typed over them the words that
          // the editor showed. "Apply again" keeps the older words behind those,
          // and the screen continues to show the later ones.
          const isTypedOver: boolean | undefined = own.shown?.some((id) => {
            const later = typed.get(id);
            return (
              hidden !== undefined &&
              later?.fields[field] !== undefined &&
              later.over?.has(hidden.id) === true
            );
          });
          assert.ok(
            before[field] === writes[field] ||
              !hidden ||
              !own.unseen?.has(hidden.id) ||
              isTypedOver ||
              isValueShown,
            'an older screen replaced own words that it did not show',
          );
        }
      if (answer.kind !== 'unchanged')
        task.own.set(answer.task.revision, [
          { id: row, fields: own.fields, isCheck: own.isCheck === true },
        ]);
      if (isConflict && answer.kind === 'applied')
        partial.add(answer.task.revision);
      // The screen does not take the task of a refused change.
      if (!isConflict) task.known = Math.max(task.known, answer.task.revision);
    },
    hasChecks ? daily : first,
  );

  const addFault = (id: string) => {
    if (random.chance(0.35))
      app.faults.set(id, random.chance(0.5) ? 'fails' : 'stores');
  };
  const type = async () => {
    const before = await app.seen();
    const typedNow = random.pick<Fields>([
      { title: word() },
      { description: words() },
      { title: word(), description: words() },
    ]);
    assert.ok(typedNow);
    const fields = more(typedNow);
    const id = `edit-${String(count)}`;
    typed.set(id, {
      taskId: 'task',
      fields,
      before,
      known: only(knownOf(before), fields),
      isOnOpen: isOnOpen(before, fields),
      over: new Set([
        ...(before.counted ?? []),
        ...(await app.list()).flatMap(({ mutationId, refusal }) =>
          refusal === null ? [] : [mutationId],
        ),
      ]),
    });
    addFault(id);
    await app.edit(id, fields);
  };
  let editor: {
    readonly task: ShownTask;
    readonly known: Typed['known'];
    readonly read: ReadonlySet<string>;
  } | null = null;
  const openEditor = async () => {
    if (editor !== null) return;
    const task = await app.seen();
    editor = {
      task,
      known: knownOf(task),
      read: new Set(of('task').answered.keys()),
    };
  };
  const saveEditor = async () => {
    if (editor === null) return;
    const { task, known, read } = editor;
    editor = null;
    const fields = more(
      random.chance(0.5) ? { title: word() } : { description: words() },
    );
    const id = `editor-${String(count)}`;
    const waiting = (await app.shown()).find((one) => one.id === 'task');
    const shown = new Set([...(task.counted ?? []), ...read]);
    const unseen = new Set(
      [...(waiting?.counted ?? []), ...of('task').answered.keys()].filter(
        (change) => !shown.has(change),
      ),
    );
    typed.set(id, {
      taskId: 'task',
      fields,
      before: task,
      known: only(known, fields),
      isOpen: true,
      unseen,
      shown: task.counted ?? [],
    });
    await app.edit(id, fields, undefined, task);
  };
  const undo = async () => {
    const [id, last] = [...typed].at(-1) ?? [];
    if (!id || !last || last.follows !== undefined || gone.has(id)) return;
    if (last.isOpen || last.isOfMany || last.isCheck) return;
    const now = await app.seen();
    if (
      Object.entries(last.fields).some(
        ([f, v]) => JSON.stringify(Reflect.get(now, f)) !== JSON.stringify(v),
      )
    )
      return;
    const fields = Object.fromEntries(
      Object.keys(last.fields).map((f) => [f, Reflect.get(last.before, f)]),
    );
    typed.set(`undo-${id}`, {
      taskId: 'task',
      fields,
      before: now,
      known: only(knownOf(now), fields),
      isOnOpen: last.isBehind === true || isOnOpen(now, fields),
      follows: id,
    });
    await app.edit(`undo-${id}`, fields, id, last.before);
  };
  const commands = createTaskCommands({
    deviceId: 'device',
    roles: new Map([['workspace', 'owner']]),
    enqueue: async (_workspace, command, follows, counted) => {
      if (command.operation !== 'updateTask') {
        await app.store.tasks.enqueue(...area, command, follows, counted);
        return;
      }
      assert.ok(command.body.command.kind === 'edit');
      const { mutationId } = command.body;
      const { taskId } = command;
      const { fields } = command.body.command;
      const shown = await app.seen(taskId);
      typed.set(mutationId, {
        taskId,
        fields,
        before: first,
        known: only(knownOf(shown), fields),
        isOnOpen:
          typed.get(follows ?? '')?.isBehind === true ||
          isOnOpen(shown, fields),
        ...(follows !== undefined && { follows }),
        isOfMany: true,
      });
      if (follows === undefined) addFault(mutationId);
      await app.store.tasks.enqueue(...area, command, follows, counted);
    },
  });
  let completionId: string | null = null;
  const check = async () => {
    const before = await app.seen();
    const id = `check-${String((count += 1))}`;
    typed.set(id, {
      taskId: 'task',
      fields: {},
      before,
      known: {},
      isCheck: true,
    });
    addFault(id);
    if (completionId !== null && random.chance(0.6)) {
      await commands.reopen(before, completionId, id);
      completionId = null;
      return;
    }
    completionId = `done-${String(count)}`;
    await commands.complete(before, completionId, id);
  };
  let changed: readonly SavedEdit[] = [];
  const changeMany = async () => {
    // The other device uses 1 and 2. The queue reads the value of a failed
    // change in the feed as proof that the server stored that change.
    const priority = random.pick<Task['priority']>([3, 4]) ?? 3;
    const edits = (await app.shown())
      .filter((task) => task.priority !== priority)
      .map((task) => ({ task, fields: { priority } }));
    changed = (await saveEdits(commands, edits)).saved;
  };
  const undoMany = async () => {
    const saved = changed;
    changed = [];
    const now = await app.shown();
    const { failed } = await undoEdits(
      commands,
      saved,
      new Map(now.map((task) => [taskKey(task), task])),
    );
    assert.equal(failed, false);
  };
  const decide = async (row: string) => {
    const old = typed.get(row);
    assert.ok(old);
    const refusal = (await app.refusals()).find(([id]) => id === row)?.[1];
    // A check of an occurrence that is gone stays refused.
    const isOver = old.isCheck && refusal !== 'internal_error';
    if (isOver || random.chance(0.5)) {
      gone.add(row);
      await app.discard(row);
      return;
    }
    const shown = await app.seen(old.taskId);
    const id = await app.applyAgain(row);
    if (id === row) return;
    gone.add(row);
    const { taskId, fields, before, isOfMany = false } = old;
    typed.set(id, {
      taskId,
      fields,
      before,
      known: only(knownOf(shown), fields),
      isOnOpen: isOnOpen(shown, fields),
      isOfMany,
    });
  };
  const read = async () => {
    await app.feed();
    if (hasRestore) await app.proveCurrent();
    for (const id of taskIds) {
      const { task } = app.serverFor(id);
      of(id).known = Math.max(of(id).known, task.revision);
      of(id).state = task;
    }
  };
  const writeForeign = (id: string) => {
    const server = app.serverFor(id);
    const { revision, priority } = server.task;
    const written = random.pick<Fields>([
      { title: word() },
      { description: words() },
      { priority: priority === 1 ? 2 : 1 },
    ]);
    assert.ok(written);
    const fields = more(written);
    server.write(fields);
    assert.equal(server.task.revision, revision + 1);
    of(id).writes = { ...server.fieldRevisions };
    of(id).held = server.task;
    return [server.task.revision, fields] as const;
  };
  let backups: readonly (() => number)[] = [];
  const backup = async () => {
    backups = taskIds.map((id) => app.serverFor(id).backup());
  };
  /**
   * What the test knows, in the revisions of the server after a return. A field
   * that the server kept has a value that the person never saw.
   */
  const followReturn = (
    id: string,
    device: Task,
    isRecorded: boolean,
    restored: number,
    fresh: ReadonlyMap<number, Fields>,
  ) => {
    const task = of(id);
    const { task: stored, fieldRevisions } = app.serverFor(id);
    task.held = stored;
    // The person knows the own words that the server stored with no answer.
    const isOwn = (field: string) =>
      [...task.stored].some((row) => {
        const fields = typed.get(row)?.fields ?? {};
        return (
          field in fields &&
          JSON.stringify(Reflect.get(fields, field)) ===
            JSON.stringify(Reflect.get(stored, field))
        );
      });
    const isKept = (field: string) =>
      !isOwn(field) &&
      JSON.stringify(Reflect.get(device, field)) !==
        JSON.stringify(Reflect.get(stored, field));
    const isBack = (field: (typeof fieldNames)[number]) =>
      isRecorded && fieldRevisions[field] === stored.revision;
    const lastForeign = (field: string) =>
      Math.max(
        0,
        ...[...task.foreign].flatMap(([revision, fields]) =>
          revision <= device.revision && field in fields ? [revision] : [],
        ),
      );
    const moved = (known: Typed['known']): Typed['known'] =>
      Object.fromEntries(
        Object.entries(known).map(([field, revision]) => [
          field,
          isKept(field)
            ? 0
            : revision >= lastForeign(field)
              ? stored.revision
              : Math.min(revision, stored.revision - 1),
        ]),
      );
    for (const [change, one] of typed)
      if (one.taskId === id)
        typed.set(change, {
          ...one,
          known: moved(one.known),
          // The device cannot tell what a change on an older state saw.
          ...(Object.values(one.known).some((at) => at < device.revision) && {
            isOnOpen: true,
          }),
        });
    for (const [change, known] of task.answered) {
      const one = typed.get(change);
      if (one && Object.values(known).some((at) => at < device.revision))
        typed.set(change, { ...one, isBehind: true });
      task.answered.set(change, moved(known));
    }
    // The undo of such a change, and what waits on top of it.
    const unsure = new Set<string>();
    for (const [change, one] of typed) {
      if (one.taskId !== id || task.answered.has(change)) continue;
      const fields = Object.keys(one.fields);
      if (
        !typed.get(one.follows ?? '')?.isBehind &&
        !fields.some((field) => unsure.has(field))
      )
        continue;
      for (const field of fields) unsure.add(field);
      typed.set(change, { ...one, isOnOpen: true });
    }
    if (editor !== null && id === 'task')
      editor = { ...editor, known: moved(editor.known) };
    const stays = (revision: number) => (field: (typeof fieldNames)[number]) =>
      revision <= (isBack(field) ? device.revision : restored);
    const back = new Map(
      fieldNames.filter(isBack).map((field) => {
        const last = Math.max(
          0,
          ...[
            ...task.foreign,
            ...[...task.own].flatMap(([at, changes]) =>
              changes.map(({ fields }) => [at, fields] as const),
            ),
          ].flatMap(([at, fields]) =>
            at <= device.revision && fields[field] !== undefined ? [at] : [],
          ),
        );
        return [field, last] as const;
      }),
    );
    const foreign = new Map<number, Fields>();
    const add = (revision: number, fields: Fields) => {
      if (Object.keys(fields).length > 0)
        foreign.set(revision, { ...foreign.get(revision), ...fields });
    };
    for (const [revision, fields] of task.foreign) {
      add(revision, pickFields(fields, stays(revision)));
      add(
        stored.revision,
        pickFields(fields, (field) => back.get(field) === revision),
      );
    }
    for (const [revision, fields] of fresh) add(revision, fields);
    const own = new Map<number, readonly OwnChange[]>();
    const addOwn = (revision: number, change: OwnChange) => {
      if (Object.keys(change.fields).length > 0)
        own.set(revision, [...(own.get(revision) ?? []), change]);
    };
    for (const [revision, changes] of task.own)
      for (const change of changes) {
        const { fields } = change;
        addOwn(revision, {
          ...change,
          fields: pickFields(fields, stays(revision)),
        });
        addOwn(stored.revision, {
          ...change,
          fields: pickFields(fields, (field) => back.get(field) === revision),
        });
      }
    byTask.set(id, {
      ...task,
      known: stored.revision,
      state: stored,
      foreign,
      own,
      writes: { ...fieldRevisions },
    });
  };
  /**
   * The server goes back to its backup, and the other device can write before
   * this one reads it.
   */
  const restore = async () => {
    if (backups.length === 0) return;
    const restored = backups.map((goBack) => goBack());
    backups = [];
    const fresh = taskIds.map(() => new Map<number, Fields>());
    for (const [index, id] of taskIds.entries())
      while (random.chance(0.35)) fresh[index]?.set(...writeForeign(id));
    const served = taskIds.map((id) => app.serverFor(id).task);
    const lost = await app.readRestored();
    for (const [index, id] of taskIds.entries()) {
      const back = lost.find(({ device }) => device.id === id);
      const { state } = of(id);
      assert.deepEqual(back?.device ?? served[index], state, 'lost state');
      followReturn(
        id,
        state,
        back?.result === 'returned',
        restored[index] ?? 0,
        fresh[index] ?? new Map(),
      );
    }
    // The device keeps its words that a later change on the server replaced.
    for (const { mutationId, command } of await app.list())
      if (!typed.has(mutationId)) {
        assert.ok(command.operation === 'updateTask');
        assert.ok(command.body.command.kind === 'edit');
        const { fields } = command.body.command;
        typed.set(mutationId, {
          taskId: command.taskId,
          fields,
          before: of(command.taskId).state,
          known: only(sameRevision(0), fields),
        });
      }
  };
  const step = async () => {
    const [refused] = (await app.refusals()).map(([id]) => id);
    const action = random.pick([
      ...[type, type, type, undo, app.push, app.push],
      ...[openEditor, saveEditor, changeMany, undoMany],
      ...(hasChecks ? [check, check, openEditor, saveEditor] : []),
      ...(hasRestore ? [backup, restore] : []),
      async () => {
        const id = random.pick(taskIds) ?? 'task';
        of(id).foreign.set(...writeForeign(id));
      },
      async () => {
        await read();
      },
      async () => {
        for (let pass = 0; pass < 6; pass += 1) await app.push();
      },
      async () => {
        app.faults.clear();
      },
      async () => {
        if (refused) await decide(refused);
      },
    ]);
    await action?.();
  };
  /** Each typed word is on the server, waits, or was discarded. */
  const verify = async () => {
    const rows = await app.list();
    for (const [id, { taskId, follows, isCheck }] of typed)
      assert.ok(
        gone.has(id) ||
          follows !== undefined ||
          // The end of a completion also ends the reopen of it.
          isCheck ||
          rows.some(({ mutationId }) => mutationId === id) ||
          of(taskId).answered.has(id) ||
          app.serverFor(taskId).answers.has(id),
        `${id} is lost`,
      );
    const waiting = rows.filter(
      ({ refusal, accepted }) => refusal === null && !accepted,
    );
    const refused = new Set(
      rows.flatMap((row) => (row.refusal === null ? [] : [row.mutationId])),
    );
    for (const task of await app.shown()) {
      const own = waiting.flatMap(({ mutationId }) => {
        const change = typed.get(mutationId);
        // The undo of a refused change has nothing to take back yet.
        return change?.taskId === task.id && !refused.has(change.follows ?? '')
          ? [{ mutationId, fields: change.fields, isCheck: change.isCheck }]
          : [];
      });
      assert.deepEqual(
        task.counted ?? [],
        own.map(({ mutationId }) => mutationId),
        'the revision on the screen counts other changes',
      );
      const checked = own.findLastIndex(({ isCheck }) => isCheck);
      for (const field of fieldNames) {
        const isMoved = field === 'due' || field === 'description';
        const last = own
          .slice(isMoved ? checked + 1 : 0)
          .map(({ fields }) => fields[field])
          .findLast((value) => value !== undefined);
        if (last !== undefined)
          assert.deepEqual(
            task[field],
            last,
            'a waiting change is not on the screen',
          );
      }
    }
  };
  for (let index = 0; index < 40; index += 1) {
    await step();
    await verify();
  }
  app.faults.clear();
  for (let round = 0; round < 12; round += 1) {
    for (const [id] of await app.refusals()) if (id) await decide(id);
    await app.push();
    await read();
    await verify();
  }
  assert.deepEqual(await app.list(), []);
}

const revisionOf = (answer?: TaskAnswer): number =>
  answer && 'task' in answer ? answer.task.revision : 0;

await test('random work with failures loses and replaces no words', async (t) => {
  const seeds = Number(process.env['SEEDS'] ?? 20);
  // Each day closes its store, so the memory does not grow with the days.
  // The last days replaced unseen values in earlier versions.
  for (const seed of [
    ...Array.from({ length: seeds }, (_, day) => day + 1),
    ...[5208, 10484, 20495, 50300, 50417, 51703],
  ])
    await t.test(`seed ${String(seed)}`, (day) => randomDay(day, seed));
  for (const seed of [
    ...Array.from({ length: seeds }, (_, day) => day + 1),
    ...[202978, 216414],
  ])
    await t.test(`seed ${String(seed)} with all fields`, (day) =>
      randomDay(day, seed, true),
    );
  for (const seed of [
    ...Array.from({ length: seeds }, (_, day) => day + 1),
    228675,
  ])
    await t.test(`seed ${String(seed)} with completions`, (day) =>
      randomDay(day, seed, true, true),
    );
});

await test('random work with a restored server loses and replaces no words', async (t) => {
  const seeds = Number(process.env['SEEDS'] ?? 20);
  const from = Number(process.env['FROM'] ?? 0);
  for (let seed = from + 1; seed <= from + seeds; seed += 1)
    await t.test(`seed ${String(seed)}`, (day) =>
      randomDay(day, seed, seed % 2 === 0, false, true),
    );
});
