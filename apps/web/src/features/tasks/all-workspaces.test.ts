/** The lists of the other workspaces, while a change waits for the server. */
import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { Window } from 'happy-dom';
import { configureClient, type Workspace } from '@tidynotebook/api-client';
import { floatingTimeAt, type Task } from '@tidynotebook/core';
import type { LocalStore, TaskQueueEntry } from '@tidynotebook/sync';
import { watchAllWorkspaces, type RemoteList } from './all-workspaces.ts';

Object.defineProperty(globalThis, 'window', {
  value: new Window({ url: 'https://notes.example.test/' }),
  configurable: true,
});
const isStore = (store: unknown): store is LocalStore =>
  typeof store === 'object' && store !== null && 'tasks' in store;
const isEntry = (entry: unknown): entry is TaskQueueEntry =>
  typeof entry === 'object' && entry !== null && 'command' in entry;

const day = (from: number) =>
  floatingTimeAt(Date.now() + from * 86_400_000, 'UTC').date;
const me = '00000000-0000-4000-8000-000000000001';
const late = '00000000-0000-4000-8000-000000000002';
const taskOf = (title: string, date: string, id: string): Task => ({
  id,
  title,
  description: '',
  workspaceId: 'beta',
  position: 'a0',
  occurrenceId: id,
  revision: 1,
  state: 'open',
  assigneeId: me,
  createdBy: me,
  createdByGrant: null,
  due: { date },
  repeat: null,
  priority: 4,
  reminders: [],
  source: null,
  trashedAt: null,
  trashToken: null,
});
const kept = {
  today: [
    taskOf('Late', day(-1), late),
    taskOf('Now', day(0), '00000000-0000-4000-8000-000000000003'),
  ],
  upcoming: [taskOf('Later', day(3), '00000000-0000-4000-8000-000000000004')],
};
const workspaces: Workspace[] = ['alpha', 'beta'].map((workspaceId) => ({
  workspaceId,
  name: workspaceId,
  role: 'owner',
  personal: false,
}));

/** Reads a list of the other workspace offline, after a move to tomorrow. */
async function readOffline(
  t: TestContext,
  list: RemoteList & keyof typeof kept,
  refusal: string | null = null,
) {
  t.mock.method(globalThis, 'fetch', () => Promise.reject(new TypeError()));
  configureClient('https://notes.example.test', undefined);
  const move: unknown = {
    mutationId: 'move',
    sequence: 1,
    refusal,
    accepted: null,
    createdAt: new Date().toISOString(),
    command: {
      operation: 'updateTask',
      taskId: late,
      body: {
        deviceId: 'device',
        mutationId: 'move',
        seenRevision: 1,
        command: {
          kind: 'edit',
          fields: { due: { date: day(1) } },
        },
      },
    },
  };
  assert.ok(isEntry(move));
  const queue = [move];
  const fake: unknown = {
    subscribe: () => () => undefined,
    readCursor: () => Promise.resolve(null),
    tasks: {
      readView: (_account: string, _workspace: string, of?: typeof list) =>
        Promise.resolve({
          tasks: of ? kept[of] : [...kept.today, ...kept.upcoming],
          completions: [],
          queue,
          source: 'synced',
        }),
    },
  };
  assert.ok(isStore(fake));
  const store = fake;
  const stop = new AbortController();
  t.after(() => stop.abort());
  const tasks = await new Promise<readonly Task[]>((resolve) =>
    watchAllWorkspaces({
      store,
      accountId: me,
      workspaceId: 'alpha',
      spaces: workspaces,
      list,
      zoneOf: () => 'UTC',
      signal: stop.signal,
      show: (page) => resolve(page.tasks),
    }),
  );
  return tasks.map(({ title, due }) => [title, due?.date]);
}

await test('a task that moved offline is in its new list', async (t) => {
  assert.deepEqual(await readOffline(t, 'upcoming'), [
    ['Later', day(3)],
    ['Late', day(1)],
  ]);
});

await test('a task with a waiting change is in its old list one time', async (t) => {
  assert.deepEqual(await readOffline(t, 'today'), [
    ['Late', day(1)],
    ['Now', day(0)],
  ]);
});

await test('a change that the server refused moves no task', async (t) => {
  assert.deepEqual(await readOffline(t, 'upcoming', 'conflict'), [
    ['Later', day(3)],
  ]);
});
