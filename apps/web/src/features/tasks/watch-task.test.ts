/** The open task of another workspace, as this device and the server have it. */
import assert from 'node:assert/strict';
import test from 'node:test';
import type { Task } from '@tidynotebook/core';
import type { LocalChange, LocalStore } from '@tidynotebook/sync';
import { watchTask } from './all-workspaces.ts';

const isStore = (store: unknown): store is LocalStore =>
  typeof store === 'object' && store !== null && 'tasks' in store;
const copy = (revision: number, title: string): Task => ({
  id: 'berry',
  title,
  description: '',
  workspaceId: 'beta',
  position: 'a0',
  occurrenceId: '4a39f077-7946-4cf4-a19b-42b76605a729',
  revision,
  state: 'open',
  assigneeId: null,
  createdBy: 'me',
  createdByGrant: null,
  due: null,
  repeat: null,
  priority: 4,
  reminders: [],
  source: null,
  trashedAt: null,
  trashToken: null,
});

await test('the newest copy shows, also after a change of the store', async (t) => {
  let stored = copy(2, 'Device');
  let listener: (change: LocalChange) => void = () => undefined;
  const fake: unknown = {
    subscribe: (hear: typeof listener) => {
      listener = hear;
      return () => undefined;
    },
    tasks: {
      readView: () =>
        Promise.resolve({ tasks: [stored], completions: [], queue: [] }),
    },
  };
  assert.ok(isStore(fake));
  const store = fake;
  const stop = new AbortController();
  t.after(() => stop.abort());
  const titles: (string | undefined)[] = [];
  const settled = () => new Promise((resolve) => setImmediate(resolve));
  const watch = (served: Task) =>
    watchTask({
      store,
      accountId: 'me',
      workspaceId: 'beta',
      role: 'owner',
      taskId: 'berry',
      served,
      zoneOf: () => 'UTC',
      signal: stop.signal,
      show: ({ task }) => titles.push(task?.title),
    });
  watch(copy(1, 'Old answer'));
  await settled();
  watch(copy(3, 'New answer'));
  await settled();
  stored = copy(4, 'Changed device');
  listener({
    accountId: 'me',
    workspaceId: 'beta',
    fileId: null,
    kind: 'task',
  });
  await settled();
  assert.deepEqual(titles, ['Device', 'New answer', 'Changed device']);
});
