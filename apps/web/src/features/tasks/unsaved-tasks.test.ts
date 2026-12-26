import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { Window } from 'happy-dom';
import type { Task } from '@tidynotebook/core';
import { recordKey } from '../../lib/task-words.ts';
import { syncTabKey } from '../../pwa/sync-tab.ts';
import {
  keepTasksHere,
  linesId,
  linesSlot,
  restoreLines,
} from './kept-tasks.ts';
import {
  dropStrandedTasks,
  holdTask,
  keepTasksOf,
  settleTask,
  strandTask,
  strandedTasks,
} from './unsaved-tasks.ts';

const page = new Window({ url: 'https://notes.example/w/a/tasks/inbox' });
for (const [name, value] of Object.entries({
  window: page,
  localStorage: page.localStorage,
  sessionStorage: page.sessionStorage,
}))
  Object.defineProperty(globalThis, name, { value, configurable: true });

const place = { accountId: 'me', workspaceId: 'a' };
const milk = {
  ...place,
  line: 'Buy milk',
  description: 'two litres',
  ended: { instant: 5, day: '2026-12-28', saved: undefined },
};
const call = { ...place, line: 'Call Bob', description: '' };
const edit = { ...call, id: 'task-1', isEdit: true };

const start: Task = {
  id: 'task-1',
  title: 'Call',
  description: '',
  workspaceId: 'private',
  position: 'b',
  occurrenceId: 'occurrence',
  revision: 1,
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
};

const nothingSaved = () => Promise.resolve(() => false);

const signIn = (accountId: string): void =>
  page.localStorage.setItem(
    'notesapp.cached-account',
    JSON.stringify({ accountId }),
  );

/** Ends this page: its record goes to a closed one, and its memory goes away. */
function closePage(): void {
  const record = page.localStorage.getItem(
    recordKey('me', 'a', linesSlot, linesId),
  );
  assert.ok(record);
  keepTasksOf('');
  page.localStorage.clear();
  signIn('me');
  page.localStorage.setItem(recordKey('me', 'a', linesSlot, 'closed'), record);
  keepTasksOf('me');
}

/** Whether the browser asks before the page closes. */
function asks(): boolean {
  const event = new page.Event('beforeunload', { cancelable: true });
  page.dispatchEvent(event);
  return event.defaultPrevented;
}

await test('the page asks until its code can keep the tasks', () => {
  signIn('me');
  keepTasksOf('me');
  holdTask(call);
  assert.equal(asks(), true);
  keepTasksHere();
  assert.equal(asks(), false);
  settleTask(call);
});

beforeEach(() => {
  keepTasksOf('');
  page.localStorage.clear();
  signIn('me');
  page.sessionStorage.setItem(syncTabKey, 'one');
  keepTasksOf('me');
});

await test('a task that no save took comes back on the next page of its workspace', async () => {
  holdTask(milk);
  holdTask(call);
  settleTask(call);
  closePage();
  await restoreLines({ ...place, workspaceId: 'b' }, nothingSaved);
  assert.deepEqual(strandedTasks(), []);
  await restoreLines(place, nothingSaved);
  assert.deepEqual(strandedTasks(), [milk]);
  assert.equal(page.localStorage.length, 2);
});

await test('a task that the list has does not come back, but its edit does', async () => {
  holdTask({ ...milk, id: 'task-1' });
  holdTask(edit);
  closePage();
  await restoreLines(place, () => Promise.resolve(({ isEdit }) => !isEdit));
  assert.deepEqual(strandedTasks(), [edit]);
});

await test('words of a message stay until the person takes or closes it', async () => {
  strandTask(call);
  closePage();
  await restoreLines(place, nothingSaved);
  assert.deepEqual(strandedTasks(), [call]);
  dropStrandedTasks(strandedTasks());
  await restoreLines(place, nothingSaved);
  assert.deepEqual(strandedTasks(), []);
  assert.equal(page.localStorage.length, 1);
});

await test('a full device keeps the record of the closed page, and the page asks', async (t) => {
  holdTask(milk);
  assert.equal(asks(), false);
  closePage();
  t.mock.method(window.localStorage, 'setItem', () => {
    throw new Error('Full');
  });
  await restoreLines(place, nothingSaved);
  assert.deepEqual(strandedTasks(), [milk]);
  assert.equal(page.localStorage.length, 2);
  assert.equal(asks(), true);
  dropStrandedTasks(strandedTasks());
  assert.equal(asks(), false);
});

await test('a look for closed pages does not take the tasks of this page', async () => {
  holdTask(milk);
  await restoreLines(place, nothingSaved);
  assert.deepEqual(strandedTasks(), []);
  assert.equal(page.localStorage.length, 2);
  settleTask(milk);
  assert.equal(page.localStorage.length, 1);
});

await test('another account gets no words, and its page writes none', async () => {
  holdTask(milk);
  closePage();
  signIn('mia');
  keepTasksOf('mia');
  await restoreLines(place, nothingSaved);
  assert.deepEqual(strandedTasks(), []);
  strandTask(call);
  assert.deepEqual(strandedTasks(), []);
  assert.equal(page.localStorage.length, 2);
});

await test('a task comes back when its account signs in again on the same page', async () => {
  holdTask(milk);
  signIn('mia');
  keepTasksOf('mia');
  signIn('me');
  keepTasksOf('me');
  await restoreLines(place, nothingSaved);
  assert.deepEqual(strandedTasks(), [milk]);
});

await test('a task for another workspace is looked for there', async () => {
  holdTask({ ...milk, id: 'task-1', target: 'private' });
  closePage();
  const asked: string[] = [];
  await restoreLines(place, (workspaceId) => {
    asked.push(workspaceId);
    return Promise.resolve(() => true);
  });
  assert.deepEqual(asked, ['private']);
  assert.deepEqual(strandedTasks(), []);
});

await test('an edit with its fields comes back only when its workspace does not have it', async () => {
  const renamed = { ...edit, start, fields: { title: 'Call Bob' } };
  for (const isSaved of [true, false]) {
    dropStrandedTasks(strandedTasks());
    holdTask(renamed);
    closePage();
    const asked: unknown[] = [];
    await restoreLines(place, (workspaceId) =>
      Promise.resolve((task) => {
        asked.push([workspaceId, task.fields]);
        return isSaved;
      }),
    );
    assert.deepEqual(asked, [['private', { title: 'Call Bob' }]]);
    assert.deepEqual(strandedTasks(), isSaved ? [] : [renamed]);
  }
});

await test('a record that this version cannot read stays', async () => {
  const key = recordKey('me', 'a', linesSlot, 'newer');
  page.localStorage.setItem(
    key,
    JSON.stringify({ at: 1, tab: null, value: [call, { words: 'Later' }] }),
  );
  await restoreLines(place, nothingSaved);
  assert.deepEqual(strandedTasks(), []);
  assert.ok(page.localStorage.getItem(key));
});
