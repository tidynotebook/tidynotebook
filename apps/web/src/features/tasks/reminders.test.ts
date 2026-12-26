import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Window } from 'happy-dom';
import { act, createElement } from 'react';
import type { Task, TaskReminder } from '@tidynotebook/core';

const page = new Window({ url: 'https://notes.example/w/a/tasks/inbox' });
for (const [name, value] of Object.entries({
  window: page,
  document: page.document,
  navigator: page.navigator,
  HTMLElement: page.HTMLElement,
  localStorage: page.localStorage,
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, name, { value, configurable: true });
const { createRoot } = await import('react-dom/client');
const { TaskReminders } = await import('./reminders.tsx');

const before = (minutes: number): TaskReminder => ({
  kind: 'relative',
  id: String(minutes),
  minutes,
});
const task: Task = {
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
  due: { date: '2099-12-28', time: '20:00' },
  repeat: null,
  priority: 4,
  reminders: [],
  source: null,
  trashedAt: null,
  trashToken: null,
};

const focused = () =>
  document.activeElement?.getAttribute('aria-label') ??
  document.activeElement?.textContent;

await test('the focus stays with the reminders after one is removed', async () => {
  let reminders = [before(10), before(60), before(1440)];
  const box = document.body.appendChild(document.createElement('div'));
  const root = createRoot(box);
  const render = () =>
    root.render(
      createElement(TaskReminders, {
        task: { ...task, reminders },
        zone: 'UTC',
        now: 0,
        automaticMinutes: 0,
        readOnly: false,
        write: (command) => {
          if (command.kind === 'removeReminder')
            reminders = reminders.filter(({ id }) => id !== command.id);
          render();
          return Promise.resolve(true);
        },
      }),
    );
  act(render);
  const remove = async (name: RegExp) => {
    const button = Array.from(box.querySelectorAll('button')).find((one) =>
      name.test(one.getAttribute('aria-label') ?? ''),
    );
    assert.ok(button);
    button.focus();
    await act(async () => {
      button.click();
      await Promise.resolve();
    });
  };
  await remove(/1 hour before/);
  assert.equal(focused(), 'Remove reminder, 19:50, 10 minutes before');
  await remove(/10 minutes before/);
  assert.equal(focused(), 'Add reminder');
  await remove(/1 day before/);
  assert.equal(focused(), 'Add reminder');
  act(() => root.unmount());
});
