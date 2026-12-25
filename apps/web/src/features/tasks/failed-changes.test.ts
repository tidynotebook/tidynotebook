/**
 * Task changes that the server fails to process, with the real queue and the
 * real rules of the server.
 */
import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import {
  applyTaskCommand,
  type Task,
  type TaskEditField,
} from '@tidynotebook/core';
import { openLocalStore } from '@tidynotebook/storage-browser';
import {
  pushTaskQueue,
  type QueuedTaskCommand,
  type TaskAnswer,
} from '@tidynotebook/sync';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { applyTaskAgain } from '../attention/apply-task-again.ts';
import { currentTasks } from './current-tasks.ts';
import type { ShownTask } from './pending.ts';

const area = ['me', 'workspace'] as const;
const hour = 3_600_000;
type Fields = Partial<Pick<Task, 'title' | 'description' | 'priority'>>;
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
  due: null,
  repeat: null,
  priority: 4,
  reminders: [],
  source: null,
  trashedAt: null,
  trashToken: null,
};

/** One task on a server that keeps the revision of each field. */
function serverOf(faults: ReadonlyMap<string, Fault>) {
  let task = first;
  const fieldRevisions: Partial<Record<TaskEditField, number>> = {};
  const answers = new Map<string, TaskAnswer>();
  const bodies = new Map<string, string>();
  const write = (fields: Fields, seenRevision?: number): TaskAnswer => {
    const outcome = applyTaskCommand(
      task,
      { kind: 'edit', fields, seenRevision },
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
    for (const field of outcome.changed)
      Object.assign(fieldRevisions, { [field]: task.revision });
    return outcome;
  };
  return {
    get task() {
      return task;
    },
    write,
    answers,
    fieldRevisions,
    /** The answer to one request, or `null` for an error. */
    receive({ operation, body }: QueuedTaskCommand): TaskAnswer | null {
      assert.ok(operation === 'updateTask' && body.command.kind === 'edit');
      const fault = faults.get(body.mutationId);
      const known = answers.get(body.mutationId);
      const text = JSON.stringify(body);
      assert.equal(bodies.get(body.mutationId) ?? text, text, 'another body');
      bodies.set(body.mutationId, text);
      if (fault === 'fails') return null;
      const answer = known ?? write(body.command.fields, body.seenRevision);
      answers.set(body.mutationId, answer);
      return fault === 'stores' ? null : answer;
    },
  };
}

async function setUp(
  t: TestContext,
  onAnswer?: (command: QueuedTaskCommand, answer: TaskAnswer | null) => void,
) {
  const store = await openLocalStore('https://notes.example.test', {
    indexedDB: new IDBFactory(),
    IDBKeyRange,
  });
  t.after(() => store.close());
  await store.tasks.cacheOpenTasks(...area, [first]);
  const faults = new Map<string, Fault>();
  const server = serverOf(faults);
  let now = 0;
  let cursor = 0;
  const broken: unknown[] = [];
  const seen = async (): Promise<ShownTask> => {
    const [task] = await currentTasks({
      store,
      accountId: 'me',
      workspaceId: 'workspace',
      role: 'owner',
      zoneOf: () => 'UTC',
    });
    assert.ok(task);
    return task;
  };
  const list = async () =>
    (await store.tasks.list(...area)).filter(
      ({ command }) => 'taskId' in command && command.taskId === 'task',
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
          command: { kind: 'edit', fields },
        },
      },
      follows,
      task.counted,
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
            answer = server.receive(command);
            onAnswer?.(command, answer);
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
    server,
    faults,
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
      return applyTaskAgain(store, ...area, 'owner', row);
    },
    discard: (mutationId: string) =>
      store.tasks.resolve(...area, mutationId, null),
    /** The feed brings the task of the server to this device. */
    feed: () => {
      const previous = cursor === 0 ? null : String(cursor);
      cursor += 1;
      return store.applyRemoteChanges(
        ...area,
        [
          {
            file: null,
            purgedFileId: null,
            taskRecord: { kind: 'task', task: server.task },
          },
        ],
        String(cursor),
        previous,
        2,
      );
    },
    refusals: async () =>
      (await list())
        .filter(({ refusal }) => refusal !== null)
        .map(({ mutationId, refusal }) => [mutationId, refusal]),
  };
}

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
  readonly fields: Fields;
  /** The task before the change, for an undo. */
  readonly before: Task;
  /** The last revision that this device had read. */
  known: number;
  readonly follows?: string;
  /** Whether an editor that was open for some time wrote it. */
  readonly isOpen?: true;
};

/** One person who types while the server fails, and another device. */
async function randomDay(t: TestContext, seed: number) {
  const random = randomOf(seed);
  const typed = new Map<string, Typed>();
  const gone = new Set<string>();
  /** The revisions of the server that the other device wrote. */
  const foreign = new Set<number>();
  /** The revisions of changes that the server took only in part. */
  const partial = new Set<number>();
  let known = first.revision;
  let count = 0;
  const word = () => `word ${String((count += 1))}`;
  let writes: Partial<Record<TaskEditField, number>> = {};
  const app = await setUp(t, (command, answer) => {
    const before = writes;
    writes = { ...app.server.fieldRevisions };
    const own = typed.get(command.body.mutationId);
    assert.ok(own);
    if (answer === null || !('kind' in answer)) return;
    assert.notDeepEqual(answer, { kind: 'refused', reason: 'invalid' });
    if (!('task' in answer)) return;
    const seen =
      own.follows === undefined
        ? own.known
        : revisionOf(app.server.answers.get(own.follows));
    const isUnseen = (revision?: number) =>
      revision !== undefined && revision > seen;
    const isConflict = 'conflicts' in answer && answer.conflicts.length > 0;
    if (isConflict)
      assert.ok(
        own.isOpen ||
          [...foreign, ...partial].some(isUnseen) ||
          [...gone].some((id) => app.server.answers.has(id)),
        'a conflict with no change of another device',
      );
    else if (answer.kind === 'applied' && writes !== before)
      for (const field of ['title', 'description'] as const)
        if (own.fields[field] !== undefined && before[field] !== writes[field])
          assert.ok(
            !(foreign.has(before[field] ?? 0) && isUnseen(before[field])),
            'unseen words were replaced',
          );
    if (isConflict && answer.kind === 'applied')
      partial.add(answer.task.revision);
    // The screen does not take the task of a refused change.
    if (!isConflict) known = Math.max(known, answer.task.revision);
  });

  const type = async () => {
    const before = await app.seen();
    const fields = random.pick<Fields>([
      { title: word() },
      { description: word() },
      { title: word(), description: word() },
    ]);
    assert.ok(fields);
    const id = `edit-${String(count)}`;
    typed.set(id, { fields, before, known });
    if (random.chance(0.35))
      app.faults.set(id, random.chance(0.5) ? 'fails' : 'stores');
    await app.edit(id, fields);
  };
  let editor: { readonly task: ShownTask; readonly known: number } | null =
    null;
  const openEditor = async () => {
    editor ??= { task: await app.seen(), known };
  };
  const saveEditor = async () => {
    if (editor === null) return;
    const { task, known: mirrored } = editor;
    editor = null;
    const fields = random.chance(0.5)
      ? { title: word() }
      : { description: word() };
    const id = `editor-${String(count)}`;
    typed.set(id, { fields, before: task, known: mirrored, isOpen: true });
    await app.edit(id, fields, undefined, task);
  };
  const undo = async () => {
    const [id, last] = [...typed].at(-1) ?? [];
    if (!id || !last || last.follows !== undefined || gone.has(id)) return;
    if (last.isOpen) return;
    const now = await app.seen();
    if (Object.entries(last.fields).some(([f, v]) => Reflect.get(now, f) !== v))
      return;
    const fields = Object.fromEntries(
      Object.keys(last.fields).map((f) => [f, Reflect.get(last.before, f)]),
    );
    typed.set(`undo-${id}`, { fields, before: now, known, follows: id });
    await app.edit(`undo-${id}`, fields, id, last.before);
  };
  const decide = async (row: string) => {
    const old = typed.get(row);
    assert.ok(old);
    if (random.chance(0.5)) {
      gone.add(row);
      await app.discard(row);
      return;
    }
    const mirrored = known;
    const id = await app.applyAgain(row);
    if (id === row) return;
    gone.add(row);
    typed.set(id, { fields: old.fields, before: old.before, known: mirrored });
  };
  const step = async () => {
    const [refused] = (await app.refusals()).map(([id]) => id);
    const action = random.pick([
      ...[type, type, type, undo, app.push, app.push],
      ...[openEditor, saveEditor],
      async () => {
        app.server.write(
          random.chance(0.5) ? { title: word() } : { description: word() },
        );
        foreign.add(app.server.task.revision);
        writes = { ...app.server.fieldRevisions };
      },
      async () => {
        await app.feed();
        known = Math.max(known, app.server.task.revision);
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
  const check = async () => {
    const rows = await app.list();
    for (const [id, { follows }] of typed)
      assert.ok(
        gone.has(id) ||
          follows !== undefined ||
          rows.some(({ mutationId }) => mutationId === id) ||
          app.server.answers.has(id),
        `${id} is lost`,
      );
    const waiting = rows.filter(
      ({ refusal, accepted }) => refusal === null && !accepted,
    );
    if (waiting.some(({ mutationId }) => typed.get(mutationId)?.follows))
      return;
    const task = await app.seen();
    for (const field of ['title', 'description'] as const) {
      const last = waiting
        .map(({ mutationId }) => typed.get(mutationId)?.fields[field])
        .findLast((value) => value !== undefined);
      if (last !== undefined)
        assert.equal(task[field], last, 'waiting words are not on the screen');
    }
  };
  for (let index = 0; index < 40; index += 1) {
    await step();
    await check();
  }
  app.faults.clear();
  for (let round = 0; round < 12; round += 1) {
    for (const [id] of await app.refusals()) if (id) await decide(id);
    await app.push();
    await app.feed();
    known = Math.max(known, app.server.task.revision);
    await check();
  }
  assert.deepEqual(await app.list(), []);
}

const revisionOf = (answer?: TaskAnswer): number =>
  answer && 'task' in answer ? answer.task.revision : 0;

await test('random work with failures loses and replaces no words', async (t) => {
  const seeds = Number(process.env['SEEDS'] ?? 20);
  // Each day closes its store, so the memory does not grow with the days.
  for (let seed = 1; seed <= seeds; seed += 1)
    await t.test(`seed ${String(seed)}`, (day) => randomDay(day, seed));
});
