import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import type { CreateTaskInput } from '@tidynotebook/api-client';
import type { AddTaskEvent } from './add-task.ts';
import { strandTask, strandedTask } from './coming-task.ts';
import { newTaskBody } from './input.ts';
import { saveTask, type LivePage } from './new-tasks.ts';
import type { TaskListModel } from './use-task-list.ts';

/** A list whose saves end when the test says so. */
function list() {
  const ends: ((failure?: Error) => void)[] = [];
  const tries: CreateTaskInput[] = [];
  const events: AddTaskEvent[] = [];
  const lastRead = { current: Promise.resolve() };
  const page = {
    accountId: 'me',
    workspaceId: 'workspace',
    list: { id: 'inbox' },
    scope: { all: false },
    view: { zone: 'UTC', zoneOf: () => 'UTC', lastRead },
    selection: { show: () => undefined },
    add: { open: true, send: (event: AddTaskEvent) => events.push(event) },
    commands: {
      create: (_: string, body: CreateTaskInput) => {
        tries.push(body);
        return new Promise((resolve, reject) => {
          ends.push((failure) => {
            if (failure) reject(failure);
            else resolve('owner');
          });
        });
      },
    },
  } as unknown as TaskListModel;
  const live: LivePage = { current: page };
  return {
    page,
    live,
    tries,
    events,
    lastRead,
    add(line: string, saved?: () => void) {
      const body = newTaskBody({
        deviceId: 'device',
        occurrenceId: 'occurrence',
        title: line,
        description: '',
        due: null,
        repeat: null,
        priority: 4,
        assigneeId: 'me',
      });
      saveTask(page, live, 'workspace', body, { line, description: '' }, saved);
    },
    async end(failure?: Error) {
      await settled();
      const next = ends.shift();
      assert.ok(next, 'a save runs');
      next(failure);
      await settled();
    },
  };
}
const settled = () => new Promise((resolve) => setTimeout(resolve, 0));
const names = (tries: readonly CreateTaskInput[]) =>
  tries.map(({ title }) => title);

beforeEach(() => strandTask(''));

await test('tasks save one after the other', async () => {
  const { add, end, tries, events } = list();
  add('Alpha');
  add('Bravo');
  await settled();
  assert.deepEqual(names(tries), ['Alpha']);
  await end();
  assert.deepEqual(names(tries), ['Alpha', 'Bravo']);
  assert.deepEqual(events, []);
  await end();
  assert.deepEqual(
    events.map(({ type }) => type),
    ['saved'],
  );
});

await test('a failed task stays beside the field and saves again as the same task', async () => {
  const { add, end, tries, events } = list();
  let saves = 0;
  add('Alpha', () => {
    saves += 1;
  });
  add('Bravo');
  await end(new Error('Full'));
  await end();
  assert.deepEqual(names(tries), ['Alpha', 'Bravo']);
  const [failed] = events;
  assert.equal(failed?.type, 'failed');
  if (failed?.type !== 'failed') return;
  assert.equal(failed.task.line, 'Alpha');
  assert.equal(saves, 0);
  failed.task.again();
  await end();
  assert.equal(tries[2], tries[0]);
  assert.equal(saves, 1);
  assert.equal(strandedTask(), '');
});

await test('a task that fails after the person left waits for the next line', async () => {
  const { add, end, live } = list();
  add('Alpha');
  live.current = null;
  await end(new Error('Full'));
  assert.equal(strandedTask(), 'Alpha\n');
});

await test('a slow read of the list does not hold the next save', async () => {
  const { add, end, tries, lastRead } = list();
  lastRead.current = new Promise(() => undefined);
  add('Alpha');
  await end();
  add('Bravo');
  await settled();
  assert.deepEqual(names(tries), ['Alpha', 'Bravo']);
  await end();
});
