/** The forms of a task that stay open while the day changes. */
import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { Window } from 'happy-dom';
import { act, createElement, type ReactNode } from 'react';
import { MemoryRouter } from 'react-router';
import type { CreateTaskInput } from '@tidynotebook/api-client';
import type { Task } from '@tidynotebook/core';
import { TaskDeadline } from './deadline.tsx';
import { TaskComposer } from './editor.tsx';
import { openNewTask } from './kept-row-draft.ts';
import { prepareTaskParser } from './parser.ts';
import { TaskReminders } from './reminders.tsx';
import { TaskDatePicker } from './task-date-picker.tsx';

const page = new Window({ url: 'https://notes.example/w/a/tasks/inbox' });
for (const [name, value] of Object.entries({
  setInterval: (run: () => void, ms: number) => setInterval(run, ms),
  clearInterval: (id: ReturnType<typeof setInterval>) => clearInterval(id),
}))
  Object.defineProperty(page, name, { value });
for (const [name, value] of Object.entries({
  window: page,
  document: page.document,
  navigator: page.navigator,
  localStorage: page.localStorage,
  sessionStorage: page.sessionStorage,
  Event: page.Event,
  Node: page.Node,
  Element: page.Element,
  HTMLElement: page.HTMLElement,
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

const evening = Date.parse('2027-01-13T23:50:00Z');
const minute = 60_000;

/** Draws a form at 23:50, with a clock that the test moves. */
function open(t: TestContext, form: ReactNode) {
  t.mock.timers.enable({ apis: ['Date', 'setInterval'], now: evening });
  const root = createRoot(
    document.body.appendChild(document.createElement('div')),
  );
  t.after(() => {
    act(() => root.unmount());
    document.body.replaceChildren();
    localStorage.clear();
  });
  act(() => root.render(createElement(MemoryRouter, null, form)));
  const button = (name: string) =>
    [...document.querySelectorAll('button')].find((found) =>
      (found.getAttribute('aria-label') ?? found.textContent).startsWith(name),
    );
  return {
    text: (name: string) => {
      const found = button(name);
      return found?.getAttribute('aria-label') ?? found?.textContent;
    },
    press: (name: string) =>
      act(() => {
        const found = button(name);
        assert.ok(found, name);
        found.click();
      }),
    type: (selector: string, words: string) =>
      act(() => {
        const field = document.querySelector<HTMLTextAreaElement>(selector);
        assert.ok(field, selector);
        Object.getOwnPropertyDescriptor(
          Object.getPrototypeOf(field),
          'value',
        )?.set?.call(field, words);
        field.dispatchEvent(new Event('input', { bubbles: true }));
      }),
    /** The computer is awake, so the clock of the page steps. */
    wait: (minutes: number) => act(() => t.mock.timers.tick(minutes * minute)),
    /** The computer sleeps, and the person comes back. */
    sleep: (minutes: number) =>
      act(() => {
        t.mock.timers.setTime(evening + minutes * minute);
        document.dispatchEvent(new Event('visibilitychange'));
      }),
  };
}

function openLine(
  t: TestContext,
  initialDate = '',
  workspaces: readonly { id: string; name: string }[] = [],
) {
  const saved: { body: CreateTaskInput; instant: number }[] = [];
  const form = open(
    t,
    createElement(TaskComposer, {
      editorKey: 0,
      addedTo: null,
      failed: null,
      accountId: 'me',
      deviceId: 'device',
      self: { accountId: 'me', name: 'Mia', timeZone: 'UTC' },
      zone: 'UTC',
      initialDate: () => initialDate,
      workspaces,
      save: (_workspace, body, _words, instant) =>
        saved.push({ body, instant }),
      keep: () => Promise.resolve(),
      close: () => undefined,
      draft: openNewTask({
        workspaceId: 'a',
        workspaceIds: ['a'],
        offered: { title: '', description: '' },
        day: initialDate,
        isFirst: true,
      }),
    }),
  );
  return {
    ...form,
    type: (words: string) => form.type('#task-title', words),
    add: () => {
      form.press('Add task');
      return saved.at(-1);
    },
  };
}

await test('words that wait over midnight show and save the new day', (t) => {
  const line = openLine(t);
  line.type('Call Ann tomorrow');
  line.wait(20);
  assert.equal(line.text('Deadline'), 'Deadline, Tomorrow');
  const saved = line.add();
  assert.equal(saved?.body.title, 'Call Ann');
  assert.equal(saved.body.due?.date, '2027-01-15');
});

await test('words that wait while the computer sleeps move to the new day', (t) => {
  const line = openLine(t);
  line.type('Water the plants every day');
  assert.equal(line.text('Deadline'), 'Deadline, Today');
  line.sleep(3 * 24 * 60);
  assert.equal(line.text('Deadline'), 'Deadline, Today');
  const saved = line.add();
  assert.equal(saved?.body.due?.date, '2027-01-16');
  assert.equal(saved.body.repeat?.anchor, '2027-01-16');
});

await test('words that start after midnight count from the new day', (t) => {
  const line = openLine(t);
  line.wait(20);
  line.type('Call Ann today');
  assert.equal(line.text('Deadline'), 'Deadline, Today');
  assert.equal(line.add()?.body.due?.date, '2027-01-14');
});

await test('Enter before the clock of the form steps saves the day that it shows', (t) => {
  const line = openLine(t);
  line.type('Call Ann tomorrow');
  t.mock.timers.setTime(Date.parse('2027-01-14T00:00:05Z'));
  assert.equal(line.text('Deadline'), 'Deadline, Tomorrow');
  const saved = line.add();
  assert.equal(saved?.body.due?.date, '2027-01-14');
  assert.equal(saved.instant, evening);
});

await test('words with a number of hours keep their moment', (t) => {
  const line = openLine(t);
  line.type('Check the oven in 2 hours');
  line.wait(20);
  assert.deepEqual(line.add()?.body.due, { date: '2027-01-14', time: '01:50' });
});

await test('a date that the person picked stays the same over midnight', (t) => {
  const line = openLine(t);
  line.type('Call Ann');
  line.press('Deadline');
  line.press('Tomorrow');
  line.press('Done');
  assert.equal(line.text('Deadline'), 'Deadline, Tomorrow');
  line.wait(20);
  assert.equal(line.text('Deadline'), 'Deadline, Today');
  assert.equal(line.add()?.body.due?.date, '2027-01-14');
});

await test('the deadline form reads its words and quick dates on the new day', (t) => {
  const saved: (string | undefined)[] = [];
  const form = open(
    t,
    createElement(TaskDeadline, {
      due: null,
      repeat: null,
      zone: 'UTC',
      displayZone: 'UTC',
      now: evening,
      change: ({ due }) => saved.push(due?.date),
    }),
  );
  form.press('Deadline');
  form.type('[id$=-phrase]', 'tomorrow');
  form.wait(20);
  form.press('Done');
  form.press('Deadline');
  form.sleep(2 * 24 * 60);
  form.press('Tomorrow');
  form.press('Done');
  assert.deepEqual(saved, ['2027-01-15', '2027-01-16']);
});

await test('Reschedule offers the days of the new day', (t) => {
  const saved: (string | null)[] = [];
  const form = open(
    t,
    createElement(TaskDatePicker, {
      request: { tasks: [], opener: null, Picker: TaskDatePicker },
      zone: 'UTC',
      close: () => undefined,
      choose: (date) => saved.push(date),
    }),
  );
  form.press('Tomorrow');
  form.wait(20);
  form.press('Tomorrow');
  assert.deepEqual(saved, ['2027-01-14', '2027-01-15']);
});

const water: Task = {
  id: 'water',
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
  due: { date: '2027-01-14', time: '01:00' },
  repeat: null,
  priority: 4,
  reminders: [],
  source: null,
  trashedAt: null,
  trashToken: null,
};

await test('Add reminder says that a time ended while the form was open', (t) => {
  const form = open(
    t,
    createElement(TaskReminders, {
      task: water,
      zone: 'UTC',
      now: evening,
      automaticMinutes: null,
      readOnly: false,
      write: () => Promise.resolve(true),
    }),
  );
  const today = () =>
    document.querySelector('[aria-current=date]')?.getAttribute('aria-label');
  const isOver = () => document.body.textContent.includes('This time is over');
  form.press('Add reminder');
  assert.equal(isOver(), false);
  form.press('At a time');
  const before = today();
  assert.ok(before);
  form.sleep(20);
  assert.notEqual(today(), before);
  form.press('Before deadline');
  assert.equal(isOver(), true);
});

await test('a form with a lost workspace keeps its words', (t) => {
  const line = openLine(t, '', [{ id: 'b', name: 'Beta' }]);
  line.type('Plan the garden');
  assert.equal(line.add(), undefined);
  assert.match(
    document.body.textContent,
    /You cannot add a task to this workspace\. Choose another one\./,
  );
  assert.equal(
    document.querySelector<HTMLTextAreaElement>('#task-title')?.value,
    'Plan the garden',
  );
});
