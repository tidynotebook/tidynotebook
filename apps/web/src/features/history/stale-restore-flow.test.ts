/** Restore of a version when the server got a newer one after the list was read. */
import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { Window } from 'happy-dom';
import { act, createElement, useContext, type ReactNode } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { configureClient } from '@tidynotebook/api-client';
import { SessionContext } from '../../app/session-context.ts';
import { WorkspaceContext } from '../../app/workspace-context.ts';
import { readCachedAccount } from '../../lib/cached-account.ts';
import { webLogger } from '../../logging.ts';

const page = new Window({ url: 'https://notes.example.test/' });
for (const [name, value] of Object.entries({
  window: page,
  self: { postMessage() {} },
  document: page.document,
  navigator: page.navigator,
  localStorage: page.localStorage,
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
const { HistoryView } = await import('./history.tsx');

const revision = (text: string, minute: number) => ({
  revisionId: text,
  fileId: 'note',
  path: 'Plan.md',
  deleted: false,
  parents: minute === 1 ? [] : ['before'],
  digest: text,
  size: text.length,
  actorAccountId: 'me',
  clientTime: `2026-01-05T10:0${minute}:00.000Z`,
  serverTime: `2026-01-05T10:0${minute}:00.000Z`,
  message: null,
  isCheckpoint: false,
  checkpointName: null,
  restoredFrom: null,
  text,
  objectId: null,
  merged: false,
});

/** Opens the oldest of three versions, from Show older versions. */
async function openOldest(t: TestContext) {
  t.mock.method(webLogger, 'emit', () => {});
  let versions = [
    revision('third', 3),
    revision('second', 2),
    revision('first', 1),
  ];
  let broken = '';
  const heads: unknown[] = [];
  const refuse = (status: number, code: string) =>
    Response.json(
      { type: 'about:blank', title: code, status, code, requestId: 'one' },
      { status },
    );
  t.mock.method(globalThis, 'fetch', async (request: Request) => {
    const [address = '', query = ''] = request.url.split('?');
    const [head] = versions;
    assert.ok(head);
    if (address.endsWith('/restore')) {
      const body: unknown = await request.json();
      assert.ok(body instanceof Object && 'expectedHead' in body);
      heads.push(body.expectedHead);
      if (body.expectedHead !== head.revisionId)
        return refuse(412, 'stale_head');
      const restored = { ...revision('restored', 9), text: 'first' };
      versions = [restored, ...versions];
      return Response.json({ revisions: [restored] });
    }
    if (address.endsWith('/history')) {
      if (broken === 'list') return refuse(500, 'internal_error');
      const isOlder = query.includes('cursor=');
      return Response.json({
        revisions: isOlder ? versions.slice(-1) : versions.slice(0, -1),
        nextCursor: isOlder ? null : 'older',
      });
    }
    if (broken === 'head') return refuse(500, 'internal_error');
    if (broken === 'note') return refuse(404, 'not_found');
    return Response.json({
      fileId: 'note',
      path: 'Plan.md',
      kind: 'note',
      headRevisionId: head.revisionId,
      createdAt: head.serverTime,
      updatedAt: head.serverTime,
      head: { ...head, text: broken === 'text' ? null : head.text },
    });
  });
  configureClient('https://notes.example.test', undefined);
  const account = readCachedAccount(
    JSON.stringify({ accountId: 'me', preferences: { appearance: 'system' } }),
  );
  assert.ok(account);
  function App(): ReactNode {
    const session = useContext(SessionContext);
    const spaces = useContext(WorkspaceContext);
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
          Routes,
          null,
          createElement(Route, {
            path: '/w/:workspaceId/notes/:fileId/history',
            element: createElement(HistoryView),
          }),
        ),
      ),
    );
  }
  const settled = async () => {
    for (let turn = 0; turn < 6; turn += 1)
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
        { initialEntries: ['/w/alpha/notes/note/history'] },
        createElement(App),
      ),
    );
    await settled();
  });
  const press = async (find: () => HTMLElement | undefined) => {
    const button = find();
    assert.ok(button);
    button.focus();
    await act(async () => {
      button.click();
      await settled();
    });
  };
  const named = (name: string) => () =>
    [...document.querySelectorAll('button')].find(
      (button) => button.textContent === name,
    );
  const toggles = () => [
    ...document.querySelectorAll<HTMLElement>('main button[aria-expanded]'),
  ];
  const restore = () =>
    press(() =>
      [...document.querySelectorAll('button')].findLast(
        (button) => button.textContent === 'Restore',
      ),
    );
  await press(named('Show older versions'));
  await press(() => toggles().at(-1));
  return {
    heads,
    restore,
    again: () => press(named('Try again')),
    change: (problem = '') => {
      versions = [revision('fourth', 4), ...versions];
      broken = problem;
    },
    repair: () => {
      broken = '';
    },
    screen: () => ({
      rows: toggles().length,
      open: toggles().findIndex(
        (row) => row.getAttribute('aria-expanded') === 'true',
      ),
      compared: ['third', 'fourth'].filter((text) =>
        document
          .querySelector('[aria-label="Line differences"]')
          ?.textContent.includes(text),
      ),
      message: document.querySelector('[data-toast-message]')?.textContent,
      focus: document.activeElement?.textContent,
    }),
  };
}

await test('after a newer version the comparison is new, and the second press sends its head', async (t) => {
  const view = await openOldest(t);
  assert.deepEqual(view.screen(), {
    rows: 3,
    open: 2,
    compared: ['third'],
    message: undefined,
    focus: view.screen().focus,
  });
  view.change();
  await view.restore();
  const { message, ...screen } = view.screen();
  assert.match(message ?? '', /select Restore again/);
  assert.deepEqual(screen, {
    rows: 4,
    open: 3,
    compared: ['fourth'],
    focus: 'Restore',
  });
  await view.restore();
  assert.deepEqual(view.heads, ['third', 'fourth']);
  assert.match(view.screen().message ?? '', /^Restored/);
});

for (const [part, reason] of [
  ['head', 'The server had a problem.'],
  ['text', 'The text of the newest version did not load.'],
  ['list', 'The server had a problem.'],
  ['note', 'The note is not in this workspace now. It can be in Trash.'],
] as const)
  await test(`Restore cannot replace a newer version whose ${part} did not load`, async (t) => {
    const view = await openOldest(t);
    view.change(part);
    await view.restore();
    const { message, ...screen } = view.screen();
    assert.ok(message?.startsWith(`Nothing was restored. ${reason}`), message);
    assert.doesNotMatch(message ?? '', /in the list/);
    assert.deepEqual(screen, {
      rows: 3,
      open: 2,
      compared: ['third'],
      focus: 'Restore',
    });
    await view.restore();
    assert.deepEqual(view.heads, ['third', 'third']);
    view.repair();
    await view.again();
    assert.equal(view.screen().rows, 4);
    assert.deepEqual(view.screen().compared, ['fourth']);
    await view.restore();
    assert.deepEqual(view.heads, ['third', 'third', 'fourth']);
  });
