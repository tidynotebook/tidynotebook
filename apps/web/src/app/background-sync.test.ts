import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { Window } from 'happy-dom';
import { act, createElement, type ReactNode } from 'react';
import type { LeaseStore, LocalStore, LocalChange } from '@tidynotebook/sync';
import { startTabNotices, type TabNotices } from '../pwa/notices.ts';
import { createSyncSession } from '../pwa/sync-session.ts';
import { useBackgroundSync } from './background-sync.ts';

const page = new Window();
for (const [name, value] of Object.entries({
  window: page,
  document: page.document,
  navigator: page.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, name, { value, configurable: true });
const { createRoot } = await import('react-dom/client');

const account = '00000000-0000-4000-8000-0000000000a1';
const otherAccount = '00000000-0000-4000-8000-0000000000a2';
const notes = '00000000-0000-4000-8000-0000000000b1';
const other = '00000000-0000-4000-8000-0000000000b2';

function isStore(value: unknown): value is LocalStore {
  return typeof value === 'object';
}

/** The hook in one tab, with the workspaces that its engines serve now. */
async function openTab(
  t: TestContext,
  queued: readonly string[],
  holdsLease = false,
  opened: string | null = null,
) {
  const listeners = new Set<(message: unknown) => void>();
  let owner: string | null = null;
  const lease: LeaseStore = {
    acquireLease: async (ownerId) => (owner ??= ownerId) === ownerId,
    releaseLease: async () => {
      owner = null;
    },
    readLeaseState: async () => null,
  };
  const real = startTabNotices({
    store: lease,
    accountId: account,
    tabId: 'tab-a',
    isOpen: undefined,
    channel: () => ({
      post: () => {},
      onMessage: (listener) => listeners.add(listener),
      close: () => {},
    }),
    loadStream: () => new Promise(() => {}),
    streamLoadFailed: () => {},
    schedule: () => () => {},
    clock: () => 0,
    random: () => 0,
  });
  const engines: string[] = [];
  const watchers = new Set<(change: LocalChange) => void>();
  let asks = 0;
  let suspends = 0;
  const notices: TabNotices = {
    ...real,
    suspend: async () => {
      suspends += 1;
    },
    // An engine that holds no lease sends nothing and waits.
    gate: {
      hold: async () => {
        asks += 1;
        return holdsLease;
      },
      release: async () => {},
    },
    register: (workspaceId) => {
      engines.push(workspaceId);
      return () => {
        engines.splice(engines.indexOf(workspaceId), 1);
      };
    },
  };
  // The hook reads only these two members before an engine holds the lease.
  const fake: unknown = {
    queuedWorkspaces: async () => queued,
    subscribe: (watcher: (change: LocalChange) => void) => {
      watchers.add(watcher);
      return () => watchers.delete(watcher);
    },
  };
  assert.ok(isStore(fake));
  const store = fake;
  notices.open(opened);
  const session = createSyncSession('tab-a');
  const recheck = (): void => {};
  const mayWrite = (): boolean => true;
  function Tab(): ReactNode {
    useBackgroundSync(store, account, session, notices, recheck, mayWrite);
    return null;
  }
  const root = createRoot(document.createElement('div'));
  t.after(async () => {
    await act(async () => root.unmount());
    await real.stop();
  });
  await act(async () => root.render(createElement(Tab)));
  return {
    engines: () => [...engines].sort(),
    suspends: () => suspends,
    /** How many times an engine asked for the lease, once for each pass. */
    asks: () => asks,
    /** The engines after the shell opened a workspace, before a render. */
    enginesAtOpen: async (workspaceId: string) => {
      let running: readonly string[] = [];
      await act(async () => {
        notices.open(workspaceId);
        await new Promise((resolve) => setImmediate(resolve));
        running = [...engines].sort();
      });
      return running;
    },
    queueChanges: (accountId: string, workspaceId: string, more = {}) =>
      act(async () => {
        for (const watcher of [...watchers])
          watcher({
            accountId,
            workspaceId,
            fileId: null,
            kind: 'queue',
            ...more,
          });
        await new Promise((resolve) => setImmediate(resolve));
      }),
    open: (workspaceId: string | null) =>
      act(async () => notices.open(workspaceId)),
    otherTabOpens: (workspaceId: string) =>
      act(async () => {
        for (const listener of listeners)
          listener({ kind: 'interest', tabId: 'tab-b', workspaceId });
      }),
  };
}

await test('a tab with no shell and queued work serves the workspace of another tab', async (t) => {
  const tab = await openTab(t, [other]);
  assert.deepEqual(tab.engines(), [other]);
  await tab.otherTabOpens(notes);
  assert.deepEqual(tab.engines(), [notes, other]);
});

await test('a tab with no shell sends the queue of every workspace', async (t) => {
  const tab = await openTab(t, [notes, other]);
  assert.deepEqual(tab.engines(), [notes, other]);
});

await test('the workspace of the shell gets no second engine', async (t) => {
  const tab = await openTab(t, [notes, other]);
  await tab.open(notes);
  await tab.otherTabOpens(notes);
  assert.deepEqual(tab.engines(), [other]);
  await tab.open(null);
  assert.deepEqual(tab.engines(), [notes, other]);
});

await test('the engine of a workspace stops before the shell renders it', async (t) => {
  const tab = await openTab(t, [notes, other]);
  assert.deepEqual(await tab.enginesAtOpen(notes), [other]);
});

await test('a save of another tab wakes the engine of its workspace', async (t) => {
  const tab = await openTab(t, [notes]);
  const before = tab.asks();
  await tab.queueChanges(account, notes);
  assert.equal(tab.asks(), before + 1);
});

await test('a save of another account or workspace wakes no engine', async (t) => {
  const tab = await openTab(t, [notes]);
  const before = tab.asks();
  await tab.queueChanges(otherAccount, notes);
  await tab.queueChanges(account, other);
  assert.equal(tab.asks(), before);
});

await test('a save that is on its way wakes no engine', async (t) => {
  const tab = await openTab(t, [notes]);
  const before = tab.asks();
  await tab.queueChanges(account, notes, { sending: true });
  assert.equal(tab.asks(), before);
});

for (const [page, opened, suspends] of [
  ['no shell', null, 1],
  ['a shell', other, 0],
] as const)
  await test(`an ended session suspends a tab with ${page}: ${suspends}`, async (t) => {
    t.mock.method(globalThis, 'fetch', async () =>
      Response.json({ code: 'unauthenticated', status: 401 }, { status: 401 }),
    );
    const tab = await openTab(t, [notes], true, opened);
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
    assert.equal(tab.suspends(), suspends);
  });
