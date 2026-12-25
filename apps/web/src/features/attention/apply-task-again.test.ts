import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { openLocalStore } from '@tidynotebook/storage-browser';
import type { Task } from '@tidynotebook/core';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { currentTasks } from '../tasks/current-tasks.ts';
import { createTaskCommands } from '../tasks/task-commands.ts';
import { applyTaskAgain } from './apply-task-again.ts';

const area = ['me', 'workspace'] as const;
const base = '- [ ] One\n- [ ] Two\n- [ ] Three';
const task: Task = {
  id: 'task',
  title: 'Plan the party',
  description: base,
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

/** A device whose changes all got a conflict with the words of `theirs`. */
async function setUp(
  t: TestContext,
  changes: readonly ((description: string) => string)[],
  theirs: string,
) {
  const store = await openLocalStore('https://notes.example.test', {
    indexedDB: new IDBFactory(),
    IDBKeyRange,
  });
  t.after(() => store.close());
  await store.tasks.cacheOpenTasks(...area, [task]);
  const commands = createTaskCommands({
    deviceId: 'device',
    roles: new Map([['workspace', 'owner']]),
    enqueue: (workspaceId, ...rest) =>
      store.tasks.enqueue('me', workspaceId, ...rest),
  });
  const shown = async () => {
    const [now] = await currentTasks({
      store,
      accountId: 'me',
      workspaceId: 'workspace',
      role: 'owner',
      zoneOf: () => 'UTC',
    });
    assert.ok(now);
    return now;
  };
  for (const change of changes) {
    const now = await shown();
    const description = change(now.description);
    await commands.update(now, { kind: 'edit', fields: { description } });
  }
  const newest = { ...task, description: theirs, revision: 9 };
  const refused = await store.tasks.list(...area);
  for (const { mutationId } of refused) {
    // An answer corrects the changes behind it, so each one is read again.
    const entry = (await store.tasks.list(...area)).find(
      (row) => row.mutationId === mutationId,
    );
    assert.ok(entry);
    await store.tasks.settle(...area, entry, {
      kind: 'unchanged',
      task: newest,
      conflicts: ['description'],
    });
  }
  await store.tasks.cacheOpenTasks(...area, [newest]);
  return {
    shown,
    list: () => store.tasks.list(...area),
    again: async (index: number) => {
      const entry = (await store.tasks.list(...area)).find(
        ({ mutationId }) => mutationId === refused[index]?.mutationId,
      );
      assert.ok(entry);
      return applyTaskAgain(store, ...area, 'owner', entry);
    },
  };
}

const check = (step: string) => (description: string) =>
  description.replace(`[ ] ${step}`, `[x] ${step}`);

await test('each check mark goes again alone, and the words of another person stay', async (t) => {
  const theirs = `Words of Mia\n${base}`;
  const two = check('Two')(theirs);
  const app = await setUp(
    t,
    [check('One'), check('Two'), check('Three')],
    theirs,
  );
  assert.equal((await app.shown()).description, theirs);
  await app.again(1);
  assert.equal((await app.shown()).description, two);
  await app.again(0);
  assert.equal((await app.shown()).description, check('One')(two));
  assert.deepEqual(
    (await app.list()).map(({ command, refusal }) => [
      command.operation === 'updateTask' && command.before,
      refusal,
    ]),
    [
      [check('Two')(check('One')(base)), 'field_conflict'],
      [theirs, null],
      [two, null],
    ],
  );
});

await test('a check mark for words that changed stays in Needs attention with a message', async (t) => {
  const theirs = base.replace('One', 'One by Mia');
  const app = await setUp(t, [check('One')], theirs);
  const { message } = await app.again(0);
  assert.match(message ?? '', /nothing was applied: "- \[ \] One"/);
  assert.equal((await app.shown()).description, theirs);
  assert.deepEqual(
    (await app.list()).map(({ refusal }) => refusal),
    ['field_conflict'],
  );
});

await test('new words go again beside the new words of another person', async (t) => {
  const app = await setUp(
    t,
    [(words) => words.replace('One', 'Mine')],
    base.replace('One', 'One by Mia'),
  );
  assert.equal((await app.again(0)).message, undefined);
  assert.equal(
    (await app.shown()).description,
    '- [ ] One by Mia\n- [ ] Mine\n- [ ] Two\n- [ ] Three',
  );
});
