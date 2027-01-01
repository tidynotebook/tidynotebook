import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { Window } from 'happy-dom';
import { act, createElement, type ReactNode } from 'react';
import type { Account, Workspace } from '@tidynotebook/api-client';
import type { LocalStore } from '@tidynotebook/sync';
import { readCachedAccount } from '../lib/cached-account.ts';
import { workspaceListKey } from '../lib/workspace-choice.ts';
import { webLogger } from '../logging.ts';
import type { EarlyWorkspaces, WorkspaceRead } from './workspace-list.ts';
import { useWorkspaceLoader } from './workspace-loader.ts';

const page = new Window({ url: 'https://notes.example.test/' });
for (const [name, value] of Object.entries({
  window: page,
  document: page.document,
  localStorage: page.localStorage,
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, name, { value, configurable: true });
const { createRoot } = await import('react-dom/client');

const workspace = (workspaceId: string): Workspace => ({
  workspaceId,
  name: workspaceId,
  role: 'owner',
  personal: true,
});

/** The account as a start with no connection reads it. */
function accountOf(accountId: string): Account {
  const account = readCachedAccount(
    JSON.stringify({ accountId, preferences: { appearance: 'system' } }),
  );
  assert.ok(account);
  return account;
}

function isStore(value: unknown): value is LocalStore {
  return typeof value === 'object';
}

/** The list that the server gave to `accountId`, after a long wait. */
function lateList(
  accountId: string,
  answer: { readonly status: number; readonly workspaceId?: string },
): EarlyWorkspaces {
  const { status, workspaceId } = answer;
  const response = new Response(null, { status });
  const result: Awaited<WorkspaceRead['result']> =
    workspaceId === undefined
      ? {
          response,
          data: undefined,
          error: {
            type: 'about:blank',
            title: 'Refused',
            status,
            code: 'unauthenticated',
            requestId: 'one',
          },
        }
      : {
          response,
          data: { workspaces: [workspace(workspaceId)], nextCursor: null },
          error: undefined,
        };
  return {
    accountId,
    result: {
      askedAt: performance.now() - 10_000,
      result: Promise.resolve(result),
    },
  };
}

function openPage(t: TestContext, held?: object) {
  // The logger reads the build mode, which only the bundler sets.
  t.mock.method(webLogger, 'emit', () => {});
  page.localStorage.clear();
  page.localStorage.setItem(
    workspaceListKey('a'),
    JSON.stringify([workspace('of-a')]),
  );
  const calls: string[] = [];
  const store: unknown =
    held ??
    new Proxy(
      {},
      {
        get: (_, name) => () => {
          calls.push(String(name));
          return Promise.reject(new Error('The store is closed.'));
        },
      },
    );
  assert.ok(isStore(store));
  const localStore = store;
  const earlyList: { current: EarlyWorkspaces | null } = { current: null };
  let rechecks = 0;
  const recheck = (): void => {
    rechecks += 1;
  };
  let shown: readonly string[] | null = null;
  let adopt: (workspace: Workspace) => void = () => {};
  function Page({
    accountId,
    confirmed,
  }: {
    readonly accountId: string;
    readonly confirmed: boolean;
  }): ReactNode {
    const loader = useWorkspaceLoader(
      {
        account: accountOf(accountId),
        confirmed,
        status: 'signed-in',
        recheck,
      },
      0,
      localStore,
      earlyList,
    );
    const { state } = loader;
    adopt = loader.adopt;
    shown =
      state.status === 'ready'
        ? state.workspaces.map((entry) => entry.workspaceId)
        : null;
    return null;
  }
  const root = createRoot(document.createElement('div'));
  t.after(() => act(async () => root.unmount()));
  return {
    calls,
    rechecks: () => rechecks,
    shown: () => shown,
    adopt: (workspaceId: string) =>
      act(async () => adopt(workspace(workspaceId))),
    show: async (
      accountId: string,
      confirmed: boolean,
      list?: EarlyWorkspaces,
    ) => {
      if (list !== undefined) earlyList.current = list;
      await act(async () => {
        root.render(createElement(Page, { accountId, confirmed }));
        await new Promise((resolve) => setTimeout(resolve, 30));
      });
    },
  };
}

await test('a list that arrives before the account changes nothing of the kept account', async (t) => {
  const kept = page.localStorage;
  const tab = openPage(t);
  await tab.show('a', false, lateList('a', { status: 200, workspaceId: 'b1' }));
  assert.deepEqual(tab.shown(), ['of-a']);
  const listOfA = kept.getItem(workspaceListKey('a'));

  await tab.show('b', true, lateList('b', { status: 200, workspaceId: 'b1' }));
  assert.deepEqual(tab.shown(), ['b1']);
  assert.deepEqual(tab.calls, []);
  assert.equal(kept.getItem(workspaceListKey('a')), listOfA);
});

await test('the page asks for the list again when the server confirms the kept account', async (t) => {
  const tab = openPage(t);
  await tab.show('a', false, lateList('a', { status: 200, workspaceId: 'a2' }));
  assert.deepEqual(tab.shown(), ['of-a']);
  assert.deepEqual(tab.calls, []);
  await tab.show('a', true, lateList('a', { status: 200, workspaceId: 'a3' }));
  assert.deepEqual(tab.shown(), ['a3']);
  assert.notDeepEqual(tab.calls, []);
});

await test('an old list removes no workspace that another tab joined', async (t) => {
  const tab = openPage(t);
  await tab.show(
    'a',
    false,
    lateList('a', { status: 200, workspaceId: 'of-a' }),
  );
  const joined = JSON.stringify([workspace('of-a'), workspace('two')]);
  page.localStorage.setItem(workspaceListKey('a'), joined);
  const answer = lateList('a', { status: 200, workspaceId: 'of-a' });
  await tab.show('a', true, {
    ...answer,
    result: {
      ...answer.result,
      result: Promise.resolve({
        response: new Response(),
        data: {
          workspaces: [workspace('of-a'), workspace('two')],
          nextCursor: null,
        },
        error: undefined,
      }),
    },
  });
  assert.deepEqual(tab.shown(), ['of-a', 'two']);
  assert.deepEqual(tab.calls, []);
  assert.equal(page.localStorage.getItem(workspaceListKey('a')), joined);
});

for (const status of [200, 502])
  await test(`an early list answer ${status} asks for the ${status === 200 ? 'account' : 'list'} again`, async (t) => {
    const tab = openPage(t);
    await tab.show(
      'a',
      false,
      lateList(
        'a',
        status === 200 ? { status, workspaceId: 'of-a' } : { status },
      ),
    );
    assert.deepEqual(tab.shown(), ['of-a']);
    assert.equal(tab.rechecks(), status === 200 ? 1 : 0);
    await tab.show(
      'a',
      true,
      lateList('a', { status: 200, workspaceId: 'a3' }),
    );
    assert.deepEqual(tab.shown(), ['a3']);
  });

await test('a list answer that nobody can read opens the list of the device', async (t) => {
  const tab = openPage(t);
  await tab.show('a', true, lateList('a', { status: 200 }));
  assert.deepEqual(tab.shown(), ['of-a']);
});

await test('a session that ended reads the account again and keeps the list of the device', async (t) => {
  const tab = openPage(t);
  await tab.show('a', false, lateList('a', { status: 401 }));
  assert.equal(tab.rechecks(), 1);
  assert.deepEqual(tab.shown(), ['of-a']);
});

for (const { work, saves, tasks, cleared } of [
  { work: 'a save', saves: [{}], tasks: [], cleared: ['two'] },
  { work: 'a task change', saves: [], tasks: [{}], cleared: ['two'] },
  { work: 'no work', saves: [], tasks: [{ accepted: {} }], cleared: [] },
])
  await test(`a workspace that is only for reading and holds ${work} here`, async (t) => {
    const places: string[] = [];
    const tab = openPage(t, {
      pending: () => Promise.resolve(saves),
      tasks: { list: () => Promise.resolve(tasks) },
      workspaceAccessCopies: () => Promise.resolve([]),
      clearWorkspaceAccess: (
        _account: string,
        workspaceId: string,
        _copies: unknown,
        removed: boolean,
      ) => {
        assert.equal(removed, false);
        places.push(workspaceId);
        return Promise.resolve(true);
      },
    });
    const reader: Workspace = { ...workspace('two'), role: 'viewer' };
    const workspaces = [workspace('of-a'), reader];
    page.localStorage.setItem(
      workspaceListKey('a'),
      JSON.stringify(workspaces),
    );
    const answer = lateList('a', { status: 200, workspaceId: 'of-a' });
    await tab.show('a', true, {
      ...answer,
      result: {
        ...answer.result,
        result: Promise.resolve({
          response: new Response(),
          data: { workspaces, nextCursor: null },
          error: undefined,
        }),
      },
    });
    assert.deepEqual(tab.shown(), ['of-a', 'two']);
    assert.deepEqual(places, cleared);
  });

await test('a workspace that the person makes while the store reads the waiting work stays', async (t) => {
  let answer: (saves: readonly object[]) => void = () => {};
  const saves = new Promise<readonly object[]>((resolve) => {
    answer = resolve;
  });
  const tab = openPage(t, {
    pending: () => saves,
    tasks: { list: () => Promise.resolve([]) },
  });
  t.mock.method(globalThis, 'fetch', () =>
    Promise.reject(new Error('No connection.')),
  );
  const reader: Workspace = { ...workspace('two'), role: 'viewer' };
  const workspaces = [workspace('of-a'), reader];
  page.localStorage.setItem(workspaceListKey('a'), JSON.stringify(workspaces));
  const list = lateList('a', { status: 200, workspaceId: 'of-a' });
  await tab.show('a', false, list);
  await tab.show('a', true, {
    ...list,
    result: {
      ...list.result,
      result: Promise.resolve({
        response: new Response(),
        data: { workspaces, nextCursor: null },
        error: undefined,
      }),
    },
  });
  await tab.adopt('new');
  answer([]);
  await tab.show('a', true);
  assert.deepEqual(tab.shown(), ['of-a', 'two', 'new']);
  assert.match(page.localStorage.getItem(workspaceListKey('a')) ?? '', /new/);
});
