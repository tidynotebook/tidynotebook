import assert from 'node:assert/strict';
import test from 'node:test';
import { Window } from 'happy-dom';
import { act, createElement } from 'react';
import { createTask } from '@tidynotebook/core';

await test('a click on a row selects it, a double click or a double tap edits it, and a press on its own controls does neither', async () => {
  const browser = new Window({ url: 'http://localhost/' });
  const values = {
    window: browser,
    document: browser.document,
    navigator: browser.navigator,
    HTMLElement: browser.HTMLElement,
    HTMLButtonElement: browser.HTMLButtonElement,
    Element: browser.Element,
    Node: browser.Node,
    MouseEvent: browser.MouseEvent,
    PointerEvent: browser.PointerEvent,
    KeyboardEvent: browser.KeyboardEvent,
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
  const task = {
    ...created.task,
    source: { url: 'https://example.com/issue', key: null, clientId: null },
  };
  const calls: string[] = [];
  const actions = {
    current: {
      focusTarget: () => null,
      complete: () => {
        calls.push('complete');
        return Promise.resolve(true);
      },
      select: () => calls.push('select'),
      edit: (_task: unknown, focusTitle?: boolean) =>
        calls.push(focusTitle === false ? 'edit with no keyboard' : 'edit'),
      panel: (_task: unknown, field: string) => calls.push('panel ' + field),
      focused: (key: string) => calls.push('focused ' + key),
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
          task,
          completion: undefined,
          actions,
          list: 'inbox',
          accountId: 'account',
          assignee: undefined,
          selected: false,
          tabStop: true,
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
    const row = container.querySelector<HTMLElement>('[data-task-row]');
    assert.ok(row);
    assert.equal(row.getAttribute('role'), 'listitem');
    assert.equal(row.tabIndex, 0);
    assert.equal(row.querySelector('button button'), null);
    const title = [...row.querySelectorAll('span')].find(
      (node) => node.textContent === 'Pack the compass',
    );
    assert.ok(title);
    const press = (target: Element, pointerType = 'mouse') =>
      act(async () => {
        target.dispatchEvent(
          new PointerEvent('pointerdown', { bubbles: true, pointerType }),
        );
        target.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      });
    const doublePress = (target: Element, pointerType = 'mouse') =>
      act(async () => {
        for (const detail of [1, 2]) {
          target.dispatchEvent(
            new PointerEvent('pointerdown', { bubbles: true, pointerType }),
          );
          target.dispatchEvent(
            new MouseEvent('click', { bubbles: true, detail }),
          );
        }
        target.dispatchEvent(
          new MouseEvent('dblclick', { bubbles: true, detail: 2 }),
        );
      });
    const named = (name: string) => {
      const found = [...row.querySelectorAll('button')].find((button) =>
        button.getAttribute('aria-label')?.startsWith(name),
      );
      assert.ok(found, name);
      return found;
    };

    await press(title);
    assert.deepEqual(calls, ['select']);

    calls.length = 0;
    await doublePress(title);
    assert.deepEqual(calls, ['select', 'select', 'edit']);

    calls.length = 0;
    await doublePress(title, 'touch');
    assert.deepEqual(calls, ['select', 'edit with no keyboard']);

    calls.length = 0;
    await press(named('Complete Pack the compass'));
    await press(named('Source, example.com'));
    await press(named('Actions for Pack the compass'));
    await act(async () => {
      named('Actions for Pack the compass').dispatchEvent(
        new MouseEvent('dblclick', { bubbles: true, detail: 2 }),
      );
    });
    assert.deepEqual(calls, ['complete', 'panel source']);

    calls.length = 0;
    const key = (name: string) =>
      act(async () => {
        row.focus();
        row.dispatchEvent(
          new KeyboardEvent('keydown', { key: name, bubbles: true }),
        );
      });
    await key('Enter');
    await key('F2');
    assert.deepEqual(calls, ['focused workspacetask', 'edit', 'edit']);
  } finally {
    await act(async () => root.unmount());
    for (const [key, descriptor] of originals)
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    await browser.happyDOM.close();
  }
});
