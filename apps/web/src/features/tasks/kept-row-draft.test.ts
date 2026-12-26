import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import type { Task } from '@tidynotebook/core';
import { Window } from 'happy-dom';
import { syncTabKey } from '../../pwa/sync-tab.ts';
import { openNewTask, openRowDraft } from './kept-row-draft.ts';

const page = new Window({ url: 'https://notes.example/w/a/tasks/inbox' });
for (const [name, value] of Object.entries({
  window: page,
  localStorage: page.localStorage,
  sessionStorage: page.sessionStorage,
}))
  Object.defineProperty(globalThis, name, { value, configurable: true });

const nothing = { title: '', description: '' };
const open = (options: Partial<Parameters<typeof openNewTask>[0]> = {}) =>
  openNewTask({
    workspaceId: 'a',
    workspaceIds: ['a'],
    offered: nothing,
    day: '',
    isFirst: true,
    ...options,
  });

const task: Task = {
  id: 'task',
  title: 'Buy milk',
  description: '',
  workspaceId: 'a',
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

beforeEach(() => {
  page.localStorage.clear();
  page.localStorage.setItem(
    'notesapp.cached-account',
    JSON.stringify({ accountId: 'me' }),
  );
  page.sessionStorage.setItem(syncTabKey, 'one');
});

await test('the next add line has the words and the choices', () => {
  const draft = open();
  assert.equal(draft.isKept(), false);
  draft.type('Buy', '');
  draft.write({ ...draft.read(), line: 'Buy milk', priority: 1 });
  const next = open();
  assert.equal(next.isKept(), true);
  assert.equal(next.read().line, 'Buy milk');
  assert.equal(next.read().priority, 1);
  next.end();
  assert.equal(open().isKept(), false);
});

await test('the task after a save starts empty', () => {
  open().type('Buy milk', '');
  assert.equal(open({ isFirst: false }).read().line, '');
  assert.equal(open().read().line, 'Buy milk');
});

await test('an emptied field keeps nothing', () => {
  const draft = open();
  draft.type('Buy milk', '');
  draft.type(' ', '');
  assert.equal(open().isKept(), false);
});

await test('a new start leaves the kept words for a later line', () => {
  open().type('Buy milk', '');
  const next = open();
  next.restart();
  assert.equal(next.isKept(), false);
  assert.equal(next.read().line, '');
  next.type('Call Bob', '');
  next.end();
  next.type('Late', '');
  assert.equal(open().read().line, 'Buy milk');
});

await test('a field from before the draft gets the kept words only when it is unchanged', (t) => {
  t.mock.timers.enable({ apis: ['Date'] });
  open().type('Buy milk', 'two litres');
  assert.equal(open().join('', '').description, 'two litres');
  t.mock.timers.tick(1);
  const typed = open();
  assert.equal(typed.join('Call Bob', '').line, 'Call Bob');
  assert.equal(open().read().line, 'Call Bob');
  typed.end();
  assert.equal(open().read().line, 'Buy milk');
});

await test('only the full editor adds a task with kept options', () => {
  const draft = open();
  draft.type('Buy milk', '');
  assert.equal(open().hasOptions(), false);
  draft.write({ ...draft.read(), priority: 1 });
  assert.equal(open().hasOptions(), true);
});

await test('words of a share do not mix with a kept draft', () => {
  open().type('Buy milk', '');
  const offered = { title: 'A page', description: 'https://example.com' };
  const share = open({ offered });
  assert.equal(share.isKept(), false);
  assert.equal(share.read().line, 'A page');
  share.type('A page to read', 'https://example.com');
  assert.equal(open({ offered }).read().line, 'A page to read');
});

await test('the day of the list stays with the words', () => {
  open({ day: '2026-12-28' }).type('Buy milk', '');
  assert.equal(open({ day: '2026-12-29' }).read().date, null);
  assert.equal(open().read().date, '2026-12-28');
});

await test('only a list of all workspaces shows a draft of another one', () => {
  open({ workspaceId: 'b', workspaceIds: ['b'] }).type('Buy milk', '');
  assert.equal(open().isKept(), false);
  const all = open({ workspaceIds: ['a', 'b'] });
  assert.equal(all.read().workspaceId, 'b');
});

await test('a changed task has its words again, an unchanged one keeps nothing', () => {
  const description = { current: null };
  const draft = openRowDraft(task, description);
  draft.type('Buy milk and tea', '');
  const newer = { ...task, revision: 2, description: 'two litres' };
  const next = openRowDraft(newer, description);
  assert.equal(next.read().line, 'Buy milk and tea');
  assert.equal(next.read().original?.revision, 1);
  next.type('Buy milk', '');
  assert.equal(openRowDraft(newer, description).isKept(), false);
});

const records = () =>
  Object.keys(page.localStorage).filter((key) => key.includes(':edit:task:'));
const editor = (at: Task) => openRowDraft(at, { current: null });

await test('a draft that the task has already does not start the next edit', () => {
  const due = { date: '2026-12-26', time: '09:00' };
  editor(task).write({
    ...editor(task).read(),
    line: 'Buy tea ',
    date: due.date,
    time: due.time,
    assignee: 'me',
    priority: 1,
  });
  const saved: Task = {
    ...task,
    revision: 2,
    title: 'Buy tea',
    due,
    assigneeId: 'me',
    priority: 1,
  };
  const next = editor(saved);
  assert.equal(next.isKept(), false);
  assert.equal(next.read().original?.revision, 2);
  assert.deepEqual(records(), []);
  next.type('Buy tea and milk', '');
  assert.equal(editor(saved).read().line, 'Buy tea and milk');
});

await test('a draft stays with its start when the task does not have all of it', () => {
  const saved = { ...task, revision: 2, title: 'Buy tea' };
  const words = { ...editor(task).read(), line: 'Buy tea' };
  for (const [draft, now] of [
    [{ ...words, description: 'two litres' }, saved],
    [{ ...words, date: '2026-12-26' }, saved],
    [{ ...words, time: '09:00' }, saved],
    [{ ...words, assignee: 'me' }, saved],
    [{ ...words, priority: 1 }, saved],
    [{ ...words, repeat: null }, saved],
    [words, { ...saved, title: 'Buy coffee' }],
    [words, { ...saved, revision: 1 }],
  ] as const) {
    page.localStorage.clear();
    page.localStorage.setItem(
      'notesapp.cached-account',
      JSON.stringify({ accountId: 'me' }),
    );
    editor(task).write(draft);
    const next = editor(now);
    assert.equal(next.isKept(), true);
    assert.equal(next.read().original?.revision, 1);
    assert.equal(records().length, 1);
  }
});

await test('a draft of another open tab stays, also when the task has its words', () => {
  page.sessionStorage.setItem(syncTabKey, 'two');
  const other = editor(task);
  other.type('Buy tea', '');
  const [key] = records();
  page.sessionStorage.setItem(syncTabKey, 'one');
  assert.equal(
    editor({ ...task, revision: 2, title: 'Buy tea' }).isKept(),
    false,
  );
  assert.deepEqual(records(), [key]);
  other.type('Buy tea and milk', '');
  assert.match(page.localStorage.getItem(key ?? '') ?? '', /tea and milk/);
});
