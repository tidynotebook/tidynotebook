/** Where the focus goes in Trash after Restore of a task, also a failed one. */
import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { Window } from 'happy-dom';
import { act, createElement, useContext, type ReactNode } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { configureClient } from '@tidynotebook/api-client';
import type { Task } from '@tidynotebook/core';
import type { LocalStore, LocalChange } from '@tidynotebook/sync';
import { SessionContext } from '../../app/session-context.ts';
import { StoreContext } from '../../app/store-context.ts';
import { WorkspaceContext } from '../../app/workspace-context.ts';
import { readCachedAccount } from '../../lib/cached-account.ts';
import { TrashView } from './trash-page.tsx';

const page = new Window({ url: 'https://notes.example.test/' });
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

const isStore = (store: unknown): store is LocalStore =>
  typeof store === 'object' && store !== null && 'tasks' in store;
const taskOf = (id: string): Task => ({
  id,
  title: id,
  description: '',
  workspaceId: 'alpha',
  position: id,
  occurrenceId: `${id}-1`,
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
  trashedAt: '2026-01-05T10:00:00.000Z',
  trashToken: `${id}-token`,
});

async function openTrash(t: TestContext) {
  t.mock.method(globalThis, 'fetch', () =>
    Promise.resolve(Response.json({ files: [], nextCursor: null })),
  );
  configureClient('https://notes.example.test', undefined);
  let tasks = ['Apple', 'Berry', 'Cake'].map(taskOf);
  let broken = false;
  const listeners = new Set<(change: LocalChange) => void>();
  const leave = (gone: string, accountId = 'me', workspaceId = 'alpha') => {
    tasks = tasks.filter(({ id }) => id !== gone);
    for (const listener of listeners)
      listener({ accountId, workspaceId, fileId: null, kind: 'queue' });
  };
  const fake: unknown = {
    deviceId: 'device',
    subscribe: (listener: (change: LocalChange) => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    listLocalFiles: () => Promise.resolve([]),
    waitingWords: () => Promise.resolve([]),
    tasks: {
      readView: () =>
        Promise.resolve({
          tasks,
          completions: [],
          queue: [],
          source: 'synced',
        }),
      enqueue: (
        accountId: string,
        workspaceId: string,
        { taskId }: { taskId: string },
      ) => {
        if (broken) return Promise.reject(new Error('The disk is full.'));
        leave(taskId, accountId, workspaceId);
        return Promise.resolve();
      },
    },
  };
  assert.ok(isStore(fake));
  const store = fake;
  const account = readCachedAccount(
    JSON.stringify({ accountId: 'me', preferences: { appearance: 'system' } }),
  );
  assert.ok(account);
  function App(): ReactNode {
    const session = useContext(SessionContext);
    const spaces = useContext(WorkspaceContext);
    const local = useContext(StoreContext);
    return createElement(
      SessionContext.Provider,
      { value: { ...session, status: 'signed-in', account, confirmed: true } },
      createElement(
        WorkspaceContext.Provider,
        {
          value: {
            ...spaces,
            state: {
              status: 'ready',
              workspaceId: 'alpha',
              workspaces: [
                {
                  workspaceId: 'alpha',
                  name: 'alpha',
                  role: 'owner',
                  personal: false,
                },
              ],
              revision: 1,
              serverRevision: 1,
              failure: null,
            },
          },
        },
        createElement(
          StoreContext.Provider,
          { value: { ...local, store } },
          createElement(
            'main',
            null,
            createElement(
              Routes,
              null,
              createElement(Route, {
                path: '/w/:workspaceId/trash',
                element: createElement(TrashView),
              }),
            ),
          ),
        ),
      ),
    );
  }
  const settled = async () => {
    for (let turn = 0; turn < 4; turn += 1)
      await new Promise((resolve) => setTimeout(resolve, 10));
  };
  const root = createRoot(
    document.body.appendChild(document.createElement('div')),
  );
  t.after(() => act(async () => root.unmount()));
  await act(async () => {
    root.render(
      createElement(
        MemoryRouter,
        { initialEntries: ['/w/alpha/trash'] },
        createElement(App),
      ),
    );
    await settled();
  });
  const restore = async (title: string) => {
    const button = [...document.querySelectorAll('li')]
      .find((row) => row.textContent.startsWith(title))
      ?.querySelector('button');
    assert.ok(button, title);
    button.focus();
    await act(async () => {
      button.click();
      await settled();
    });
    const { activeElement } = document;
    return activeElement?.tagName === 'MAIN'
      ? 'the page'
      : [
          activeElement?.closest('li')?.querySelector('span')?.textContent,
          activeElement?.textContent,
        ];
  };
  return {
    restore,
    breakStore: () => {
      broken = true;
    },
    leaveElsewhere: (title: string) =>
      act(async () => {
        leave(title);
        await settled();
      }),
  };
}

await test('Restore gives the focus to the next task, then to the page', async (t) => {
  const { restore } = await openTrash(t);
  assert.deepEqual(await restore('Apple'), ['Berry', 'Restore']);
  assert.deepEqual(await restore('Cake'), ['Berry', 'Restore']);
  assert.equal(await restore('Berry'), 'the page');
});

await test('a failed Restore does not take the focus at a later change', async (t) => {
  const { restore, breakStore, leaveElsewhere } = await openTrash(t);
  breakStore();
  assert.deepEqual(await restore('Berry'), ['Berry', 'Restore']);
  assert.match(document.body.textContent, /The task could not be restored/);
  const { activeElement } = document;
  assert.ok(activeElement instanceof HTMLElement);
  activeElement.blur();
  await leaveElsewhere('Apple');
  assert.equal(document.querySelectorAll('li').length, 2);
  assert.ok(document.activeElement === document.body);
});
