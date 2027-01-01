/** Where the focus goes after an edit that moves the task to another list. */
import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { Window } from 'happy-dom';
import { act, createElement, useState, type ReactNode } from 'react';
import { MemoryRouter } from 'react-router';
import type { Task } from '@tidynotebook/core';
import { TaskInlineEditor } from './editor.tsx';
import { openRowDraft } from './kept-row-draft.ts';
import { prepareTaskParser } from './parser.ts';

const page = new Window({ url: 'https://notes.example/w/a/tasks/today' });
for (const [name, value] of Object.entries({
  window: page,
  document: page.document,
  navigator: page.navigator,
  localStorage: page.localStorage,
  sessionStorage: page.sessionStorage,
  CSS: page.CSS,
  Event: page.Event,
  Node: page.Node,
  Element: page.Element,
  HTMLElement: page.HTMLElement,
  HTMLButtonElement: page.HTMLButtonElement,
  HTMLInputElement: page.HTMLInputElement,
  HTMLTextAreaElement: page.HTMLTextAreaElement,
  MutationObserver: page.MutationObserver,
  ResizeObserver: page.ResizeObserver,
  getComputedStyle: page.getComputedStyle.bind(page),
  matchMedia: page.matchMedia.bind(page),
  requestAnimationFrame: page.requestAnimationFrame.bind(page),
  cancelAnimationFrame: page.cancelAnimationFrame.bind(page),
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, name, { value, configurable: true });
const { createRoot } = await import('react-dom/client');
await prepareTaskParser();

const task: Task = {
  id: 'Water',
  title: 'Water',
  description: '',
  workspaceId: 'a',
  position: 'b',
  occurrenceId: 'one',
  revision: 1,
  state: 'open',
  assigneeId: 'me',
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

/** Saves an edit of Water between these rows, and names what has the focus. */
async function focusAfterEdit(
  t: TestContext,
  before: readonly string[],
  after: readonly string[],
  stays = false,
) {
  const row = (id: string) =>
    createElement(
      'div',
      { key: id, tabIndex: -1, 'data-task-row': `a${id}` },
      id,
    );
  function List(): ReactNode {
    const [isOpen, setOpen] = useState(true);
    const [draft] = useState(() => openRowDraft(task, { current: null }));
    const editor = createElement(TaskInlineEditor, {
      key: 'editor',
      accountId: 'me',
      deviceId: 'device',
      self: { accountId: 'me', name: 'Mia', timeZone: 'UTC' },
      zone: 'UTC',
      taskZone: 'UTC',
      task,
      workspace: undefined,
      overdueGroup: false,
      draft,
      write: () => Promise.resolve(true),
      destinationOf: () => (stays ? null : { label: 'Upcoming' }),
      moved: () => undefined,
      close: () => setOpen(false),
      complete: () => undefined,
      addButton: () => document.querySelector<HTMLElement>('#add'),
      openPanel: undefined,
      moreDetails: false,
      focusTitle: true,
      selected: false,
      isDone: undefined,
    });
    return createElement(
      'main',
      null,
      createElement('h1', null, 'Today'),
      createElement('button', { id: 'add' }, 'Add task'),
      before.map(row),
      isOpen ? editor : stays && row('Water'),
      after.map(row),
    );
  }
  const root = createRoot(
    document.body.appendChild(document.createElement('div')),
  );
  t.after(() => {
    act(() => root.unmount());
    document.body.replaceChildren();
    localStorage.clear();
  });
  act(() =>
    root.render(createElement(MemoryRouter, null, createElement(List))),
  );
  const title = document.querySelector<HTMLTextAreaElement>('#task-edit-title');
  assert.ok(title);
  title.focus();
  act(() => {
    Object.getOwnPropertyDescriptor(
      Object.getPrototypeOf(title),
      'value',
    )?.set?.call(title, 'Water tomorrow');
    title.dispatchEvent(new Event('input', { bubbles: true }));
  });
  const save = [...document.querySelectorAll('button')].find(
    ({ textContent }) => textContent === 'Save',
  );
  assert.ok(save);
  await act(async () => {
    save.click();
    await new Promise((resolve) => setImmediate(resolve));
  });
  assert.ok(document.getElementById('task-edit-title') === null);
  return document.activeElement?.textContent;
}

await test('the row after a task that left has the focus', async (t) => {
  assert.equal(await focusAfterEdit(t, ['Apple'], ['Berry', 'Cake']), 'Berry');
});

await test('the row before the last task that left has the focus', async (t) => {
  assert.equal(await focusAfterEdit(t, ['Apple', 'Berry'], []), 'Berry');
});

await test('Add task has the focus when no task is left', async (t) => {
  assert.equal(await focusAfterEdit(t, [], []), 'Add task');
});

await test('a task that stays in the list has the focus', async (t) => {
  assert.equal(await focusAfterEdit(t, ['Apple'], ['Berry'], true), 'Water');
});
