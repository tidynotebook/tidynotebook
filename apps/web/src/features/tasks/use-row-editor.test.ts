import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { Window } from 'happy-dom';
import { act, createElement } from 'react';
import type { Task } from '@tidynotebook/core';
import { hasTaskWords } from '../../lib/task-words.ts';
import { syncTabKey } from '../../pwa/sync-tab.ts';
import { keepTasksHere, restoreLines } from './kept-tasks.ts';
import * as drafts from './task-drafts.ts';
import {
  dropStrandedTasks,
  keepTasksOf,
  strandedTasks,
} from './unsaved-tasks.ts';
import { useRowEditor } from './use-row-editor.ts';

const page = new Window({ url: 'https://notes.example/w/a/tasks/inbox' });
for (const [name, value] of Object.entries({
  window: page,
  document: page.document,
  localStorage: page.localStorage,
  sessionStorage: page.sessionStorage,
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, name, { value, configurable: true });
const { createRoot } = await import('react-dom/client');

const place = { accountId: 'me', workspaceId: 'a' };
const water: Task = {
  id: 'water',
  title: 'Water',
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
const changed = { ...water, revision: 2, description: 'Words of Mia' };
const nothingSaved = () => Promise.resolve(new Set<string>());

/** A list with the row editor. The code of the full editor does not come. */
function openList(hasDrafts = true) {
  let editor: ReturnType<typeof useRowEditor> | undefined;
  let code = hasDrafts ? drafts : null;
  function List() {
    editor = useRowEditor(
      [],
      {
        editors: null,
        drafts: code,
        loadDrafts: () => Promise.resolve(null),
        load: () => Promise.resolve(null),
      },
      place,
      () => true,
    );
    return null;
  }
  const root = createRoot(document.createElement('div'));
  const render = () => act(() => root.render(createElement(List)));
  render();
  const now = () => {
    assert.ok(editor);
    return editor;
  };
  return {
    edit: () => now().edit,
    start: (task: Task) => act(() => now().start(task)),
    done: (line: string) => act(() => now().done({ line, description: '' })),
    loadDrafts: () => {
      code = drafts;
      render();
    },
    leave: () => act(() => root.unmount()),
  };
}

/** Closes the page. Its records stay on the device. */
function closePage(list: ReturnType<typeof openList>) {
  const records = Array.from(
    { length: page.localStorage.length },
    (_, at) => page.localStorage.key(at) ?? '',
  ).map((key): [string, string] => [key, page.localStorage.getItem(key) ?? '']);
  list.leave();
  keepTasksOf('');
  page.localStorage.clear();
  for (const [key, value] of records) page.localStorage.setItem(key, value);
  keepTasksOf('me');
}

beforeEach(() => {
  keepTasksOf('');
  page.localStorage.clear();
  page.localStorage.setItem(
    'notesapp.cached-account',
    JSON.stringify({ accountId: 'me' }),
  );
  page.sessionStorage.setItem(syncTabKey, 'one');
  keepTasksOf('me');
  keepTasksHere();
  dropStrandedTasks(strandedTasks());
});

for (const [name, hasDrafts, closes] of [
  ['another list opens', true, false],
  ['another list opens before the code of the drafts', false, false],
  ['the page closes', true, true],
  ['the page closes before the code of the drafts', false, true],
] as const)
  await test(`an ended edit keeps the task that it started from: ${name}`, async () => {
    const first = openList(hasDrafts);
    first.start(water);
    if (hasDrafts) act(() => first.edit()?.draft?.type('Water plants', ''));
    first.done('Water plants');
    if (closes) {
      closePage(first);
      await restoreLines(place, nothingSaved);
    } else first.leave();
    const next = openList();
    next.start(changed);
    const { lost, draft } = next.edit() ?? {};
    assert.equal(lost?.line, 'Water plants');
    assert.equal(draft?.read().line, 'Water plants');
    assert.deepEqual(draft?.read().original, water);
    draft?.end();
    next.leave();
    assert.equal(hasTaskWords('me'), false, 'no older words stay');
  });

await test('an ended edit that opens before the code keeps its start too', () => {
  const first = openList(false);
  first.start(water);
  first.done('Water plants');
  first.leave();
  const next = openList(false);
  next.start(changed);
  next.loadDrafts();
  next.edit()?.draft?.join('Water plants well', '');
  assert.equal(next.edit()?.draft?.read().line, 'Water plants well');
  assert.deepEqual(next.edit()?.draft?.read().original, water);
  next.leave();
});
