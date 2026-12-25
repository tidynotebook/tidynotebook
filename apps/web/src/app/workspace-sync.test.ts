import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { Window } from 'happy-dom';
import { act, createElement, type ReactNode } from 'react';
import type { LocalChange, LocalStore, SyncNotice } from '@tidynotebook/sync';
import type { TabNotices } from '../pwa/notices.ts';
import { createSyncSession } from '../pwa/sync-session.ts';
import {
  NoticesContext,
  SyncLoadFailedContext,
  SyncSessionContext,
  type SyncValue,
} from './sync-context.ts';
import { SessionContext, type SessionValue } from './session-context.ts';
import { useWorkspaceSync } from './workspace-sync.ts';

const page = new Window();
for (const [name, value] of Object.entries({
  window: page,
  document: page.document,
  navigator: page.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, name, { value, configurable: true });
const { createRoot } = await import('react-dom/client');

const start = Date.parse('2026-05-02T12:00:00.000Z');
const twoDaysBefore = '2026-04-30T12:00:00.000Z';

function isStore(value: unknown): value is LocalStore {
  return typeof value === 'object';
}

function isNotices(value: unknown): value is TabNotices {
  return typeof value === 'object';
}

/** A tab that opens a copy of two days ago while no engine is there yet. */
function openTab(t: TestContext) {
  t.mock.timers.enable({
    apis: ['setTimeout', 'setInterval', 'Date'],
    now: start,
  });
  Object.defineProperty(page, 'setTimeout', {
    configurable: true,
    value: setTimeout,
  });
  const listeners = new Set<(change: LocalChange) => void>();
  let wakes = 0;
  let reads = 0;
  const store: unknown = {
    readCurrentAt: async () => twoDaysBefore,
    pending: async () => {
      reads += 1;
      return [];
    },
    tasks: { list: async () => [] },
    subscribe: (listener: (change: LocalChange) => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
  const engine = {
    run: () => new Promise<void>(() => {}),
    requestSync: () => {
      wakes += 1;
    },
    stop: () => {},
  };
  let announce: (notice: SyncNotice) => void = () => {};
  const notices: unknown = {
    createEngine: (
      ...args: [unknown, unknown, unknown, { announce: typeof announce }]
    ) => {
      announce = args[3].announce;
      return engine;
    },
    gate: {},
    interval: () => 60_000,
    register: () => () => {},
    open: () => {},
    requestPull: () => {},
    suspend: async () => {},
  };
  assert.ok(isStore(store) && isNotices(notices));
  const localStore = store;
  const session = createSyncSession('tab');
  let value: SyncValue | null = null;
  let rechecks = 0;
  function Tab(): ReactNode {
    value = useWorkspaceSync(localStore, 'me', 'area');
    return null;
  }
  const recheck = (): void => {
    rechecks += 1;
  };
  const sessionOf = (confirmed: boolean): SessionValue => ({
    status: 'signed-in',
    account: null,
    error: null,
    confirmed,
    ended: false,
    refresh: () => {},
    recheck,
    signOut: () => Promise.resolve(),
    adoptPreferences: () => {},
    adoptProfileName: () => {},
  });
  const root = createRoot(document.createElement('div'));
  t.after(() => act(async () => root.unmount()));
  return {
    rechecks: () => rechecks,
    counts: () => ({ wakes, reads }),
    queueChanges: (more = {}) =>
      act(async () => {
        for (const listener of listeners)
          listener({
            accountId: 'me',
            workspaceId: 'area',
            fileId: null,
            kind: 'queue',
            ...more,
          });
      }),
    announce: (notice: SyncNotice) => act(async () => announce(notice)),
    show: (tab: {
      engine: boolean;
      loadFailed: boolean;
      confirmed?: boolean;
    }) =>
      act(async () =>
        root.render(
          createElement(
            SyncSessionContext.Provider,
            { value: session },
            createElement(
              NoticesContext.Provider,
              { value: tab.engine ? notices : null },
              createElement(
                SyncLoadFailedContext.Provider,
                { value: tab.loadFailed },
                createElement(
                  SessionContext.Provider,
                  { value: sessionOf(tab.confirmed ?? true) },
                  createElement(Tab),
                ),
              ),
            ),
          ),
        ),
      ),
    pass: (ms: number) => act(async () => t.mock.timers.tick(ms)),
    connection: (online: boolean) =>
      act(async () => {
        Object.defineProperty(page.navigator, 'onLine', {
          configurable: true,
          value: online,
        });
        page.dispatchEvent(new page.Event(online ? 'online' : 'offline'));
      }),
    value: (): SyncValue => {
      assert.ok(value);
      return value;
    },
  };
}

await test('an old copy says that it updates before the engine loads, and the engine keeps its deadline', async (t) => {
  const tab = openTab(t);
  await tab.show({ engine: false, loadFailed: false });
  await tab.pass(1_000);
  assert.deepEqual(tab.value().freshness, { kind: 'checking', since: start });
  await tab.pass(9_000);
  await tab.show({ engine: true, loadFailed: false });
  assert.deepEqual(tab.value().freshness, { kind: 'checking', since: start });
  await tab.pass(5_000);
  assert.equal(tab.value().freshness.kind, 'stale');
});

await test('an old copy does not look current when the engine never loads', async (t) => {
  const tab = openTab(t);
  await tab.show({ engine: false, loadFailed: false });
  await tab.pass(15_000);
  assert.deepEqual(tab.value().freshness, {
    kind: 'stale',
    currentAt: twoDaysBefore,
    syncing: true,
  });
});

await test('a failed load of the engine is a state of its own, but not with no connection', async (t) => {
  const tab = openTab(t);
  await tab.show({ engine: false, loadFailed: true });
  await tab.pass(1_000);
  assert.deepEqual(tab.value().state, { kind: 'not-loaded' });
  assert.equal(tab.value().freshness.kind, 'stale');
  await tab.connection(false);
  assert.deepEqual(tab.value().state, { kind: 'starting' });
  await tab.connection(true);
  assert.deepEqual(tab.value().state, { kind: 'not-loaded' });
  await tab.show({ engine: true, loadFailed: false });
  assert.notEqual(tab.value().state.kind, 'not-loaded');
});

await test('a connection that returns before the engine loads counts', async (t) => {
  const tab = openTab(t);
  await tab.connection(false);
  await tab.show({ engine: false, loadFailed: false });
  await tab.pass(1_000);
  assert.deepEqual(tab.value().freshness, {
    kind: 'stale',
    currentAt: twoDaysBefore,
    syncing: false,
  });
  await tab.connection(true);
  assert.equal(tab.value().freshness.kind, 'checking');
});

await test('an ended session of a page that opened from the device reads the account again', async (t) => {
  const tab = openTab(t);
  await tab.show({ engine: true, loadFailed: false, confirmed: false });
  await tab.announce({ kind: 'paused', reason: 'session' });
  assert.equal(tab.rechecks(), 1);
});

await test('a save that is on its way is read again and does not wake the engine', async (t) => {
  const tab = openTab(t);
  await tab.show({ engine: true, loadFailed: false });
  const { wakes, reads } = tab.counts();
  await tab.queueChanges({ sending: true });
  await tab.pass(1_000);
  assert.deepEqual(tab.counts(), { wakes, reads: reads + 1 });
  await tab.queueChanges();
  assert.equal(tab.counts().wakes, wakes + 1);
});
