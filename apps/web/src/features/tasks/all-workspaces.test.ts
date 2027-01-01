/** The lists of the other workspaces, while a change waits for the server. */
import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { Window } from 'happy-dom';
import { configureClient, type Workspace } from '@tidynotebook/api-client';
import {
  completeTask,
  floatingTimeAt,
  type Task,
  type TaskCompletion,
} from '@tidynotebook/core';
import type {
  LocalChange,
  LocalStore,
  TaskQueueEntry,
} from '@tidynotebook/sync';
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

/** Watches a list of the other workspace offline, after a move to tomorrow. */
function watchOffline(
  t: TestContext,
  list: RemoteList & keyof typeof kept,
  refusal: string | null = null,
  answer?: () => Response,
) {
  t.mock.method(globalThis, 'fetch', () =>
    answer ? Promise.resolve(answer()) : Promise.reject(new TypeError()),
  );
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
  let queue = [move];
  let stored = [...kept.today, ...kept.upcoming];
  let completions: readonly TaskCompletion[] = [];
  let cursor = 0;
  let isSynced = false;
  let last: readonly Task[] = [];
  const listeners = new Set<(change: LocalChange) => void>();
  const fake: unknown = {
    subscribe: (listener: (change: LocalChange) => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    readCursor: () => Promise.resolve(String(isSynced ? cursor++ : cursor)),
    tasks: {
      cacheList: () => Promise.resolve(),
      readView: (_account: string, _workspace: string, of?: typeof list) =>
        Promise.resolve({
          tasks: of ? kept[of] : stored,
          completions: of ? [] : completions,
          queue,
          source: 'synced',
        }),
    },
  };
  assert.ok(isStore(fake));
  const store = fake;
  const stop = new AbortController();
  t.after(() => stop.abort());
  let shown = (_tasks: readonly Task[]): void => undefined;
  const next = async () => {
    const tasks = await new Promise<readonly Task[]>((resolve) => {
      shown = resolve;
    });
    return tasks
      .filter(({ state }) => state === 'open')
      .map(({ title, due }) => [title, due?.date]);
  };
  const first = next();
  watchAllWorkspaces({
    store,
    accountId: me,
    workspaceId: 'alpha',
    spaces: workspaces,
    list,
    zoneOf: () => 'UTC',
    signal: stop.signal,
    show: (page) => {
      last = page.tasks;
      shown(last);
    },
  });
  return {
    first,
    /** What shows after all answers, when a sync moves the cursor or not. */
    settle: async (isMoving: boolean) => {
      isSynced = isMoving;
      window.dispatchEvent(new window.Event('focus'));
      await new Promise((resolve) => setTimeout(resolve, 30));
      return last.map(({ title }) => title);
    },
    /** The store has other tasks and changes, but the same lists. */
    change: (
      tasks: readonly Task[],
      done: readonly TaskCompletion[] = [],
      waiting: TaskQueueEntry[] = [],
    ) => {
      queue = waiting;
      stored = [...tasks];
      completions = done;
      const after = next();
      for (const listener of listeners)
        listener({
          accountId: me,
          workspaceId: 'beta',
          fileId: null,
          kind: 'task',
        });
      return after;
    },
  };
}

await test('a task that moved offline is in its new list', async (t) => {
  assert.deepEqual(await watchOffline(t, 'upcoming').first, [
    ['Later', day(3)],
    ['Late', day(1)],
  ]);
});

await test('a task with a waiting change is in its old list one time', async (t) => {
  assert.deepEqual(await watchOffline(t, 'today').first, [
    ['Late', day(1)],
    ['Now', day(0)],
  ]);
});

await test('a change that the server refused moves no task', async (t) => {
  assert.deepEqual(await watchOffline(t, 'upcoming', 'conflict').first, [
    ['Later', day(3)],
  ]);
});

await test('a task that moved stays in its new list until the server lists it', async (t) => {
  const list = watchOffline(t, 'upcoming');
  await list.first;
  assert.deepEqual(await list.change([taskOf('Late', day(1), late)]), [
    ['Later', day(3)],
    ['Late', day(1)],
  ]);
});

await test('a completion that the person undoes offline gives its row back', async (t) => {
  const undo: unknown = {
    mutationId: 'undo',
    sequence: 1,
    refusal: null,
    accepted: null,
    createdAt: new Date().toISOString(),
    command: {
      operation: 'reopenTask',
      taskId: late,
      body: {
        deviceId: 'device',
        mutationId: 'undo',
        seenRevision: 2,
        completionId: 'done',
      },
    },
  };
  assert.ok(isEntry(undo));
  const task = taskOf('Late', day(-1), late);
  const done = completeTask(task, {
    completionId: 'done',
    occurrenceId: task.occurrenceId,
    accountId: me,
    role: 'owner',
    at: new Date().toISOString(),
    today: day(0),
  });
  assert.ok(done.kind === 'completed');
  const list = watchOffline(t, 'upcoming');
  await list.first;
  assert.deepEqual(await list.change([done.task], [done.completion], [undo]), [
    ['Later', day(3)],
    ['Late', day(-1)],
  ]);
});

await test('a task that moved stays when the list of the server was not kept', async (t) => {
  const list = watchOffline(t, 'upcoming', null, () =>
    Response.json({ tasks: [], nextCursor: null }),
  );
  await list.first;
  await list.change([taskOf('Late', day(1), late)]);
  assert.deepEqual(await list.settle(true), ['Later', 'Late']);
  assert.deepEqual(await list.settle(false), ['Later']);
});
