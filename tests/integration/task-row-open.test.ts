import assert from 'node:assert/strict';
import test from 'node:test';
import { Window } from 'happy-dom';
import { act, createElement } from 'react';
import { createTask } from '@notesapp/core';

await test('a row opens the sheet at once on a narrow screen and edits on a double click on a wide one', async () => {
  const browser = new Window({ url: 'http://localhost/' });
  const values = {
    window: browser,
    document: browser.document,
    navigator: browser.navigator,
    HTMLElement: browser.HTMLElement,
    Element: browser.Element,
    Node: browser.Node,
    IS_REACT_ACT_ENVIRONMENT: true,
  };
  const originals = new Map(
    Object.keys(values).map((key) => [
      key,
      Object.getOwnPropertyDescriptor(globalThis, key),
    ]),
  );
  for (const [key, value] of Object.entries(values))
    Object.defineProperty(globalThis, key, { value, configurable: true });
  const { createRoot } = await import('react-dom/client');
  const { TaskListRow } =
    await import('../../apps/web/dist/features/tasks/task-list-row.js');
  const created = createTask(
    {
      id: 'task',
      title: 'Pack the compass',
      occurrenceId: '4a39f077-7946-4cf4-a19b-42b76605a729',
      position: 'a',
      due: null,
    },
    {
      accountId: 'account',
      workspaceId: 'workspace',
      role: 'owner',
      member: () => true,
      automaticId: null,
      grantId: null,
      clientId: null,
    },
  );
  assert.equal(created.kind, 'created');
  const calls: string[] = [];
  let sheet = true;
  const actions = {
    current: {
      focusTarget: () => null,
      complete: () => Promise.resolve(true),
      open: () => calls.push('open'),
      opensSheet: () => sheet,
      edit: () => calls.push('edit'),
      copy: () => Promise.resolve(),
      trash: () => Promise.resolve(),
    },
  };
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  try {
    await act(async () => {
      root.render(
        createElement(TaskListRow, {
          task: created.task,
          completion: undefined,
          actions,
          list: 'inbox',
          accountId: 'account',
          assignee: undefined,
          selected: false,
          canComplete: true,
          checking: false,
          readOnly: false,
          now: Date.parse('2026-12-03T10:00:00Z'),
          zone: 'UTC',
          displayZone: 'UTC',
          overdueGroup: false,
          workspace: undefined,
          reportLink: () => undefined,
        }),
      );
    });
    const row = container.querySelector('[data-task-list-row]');
    assert.ok(row);
    const press = (detail: number) =>
      act(async () => {
        row.dispatchEvent(
          new browser.MouseEvent('click', { bubbles: true, detail }),
        );
        if (detail > 1)
          row.dispatchEvent(
            new browser.MouseEvent('dblclick', { bubbles: true, detail }),
          );
      });
    await press(1);
    assert.deepEqual(calls, ['open']);
    await press(2);
    assert.deepEqual(calls, ['open']);

    sheet = false;
    calls.length = 0;
    await press(1);
    await press(2);
    assert.deepEqual(calls, ['open', 'edit']);
  } finally {
    await act(async () => root.unmount());
    for (const [key, descriptor] of originals)
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    await browser.happyDOM.close();
  }
});
