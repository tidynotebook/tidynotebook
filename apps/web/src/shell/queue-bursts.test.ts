import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { Window } from 'happy-dom';
import { act, createElement } from 'react';
import type { LocalChange, LocalStore } from '@tidynotebook/sync';
import { useBackgroundSync } from '../app/background-sync.ts';
import {
  NoticesContext,
  SyncSessionContext,
  type SyncValue,
} from '../app/sync-context.ts';
import { useWorkspaceSync } from '../app/workspace-sync.ts';
import { useParkedSaves } from '../features/attention/use-parked-saves.ts';
import type { TabNotices } from '../pwa/notices.ts';
import { createSyncSession } from '../pwa/sync-session.ts';
import { useWaitingSaves } from './use-waiting-saves.ts';

const page = new Window();
for (const [name, value] of Object.entries({
  window: page,
  document: page.document,
  navigator: page.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, name, { value, configurable: true });
const { createRoot } = await import('react-dom/client');

const isStore = (value: unknown): value is LocalStore =>
  typeof value === 'object';
const isNotices = (value: unknown): value is TabNotices =>
  typeof value === 'object';

/** A device whose queue the hook under test reads, and what it counted. */
async function openPage(
  t: TestContext,
  use: (store: LocalStore, notices: TabNotices) => void,
) {
  let reads = 0;
  let waiting = 0;
  const listeners = new Set<(change: LocalChange) => void>();
  const later = <T>(answer: () => T): Promise<T> => {
    reads += 1;
    return new Promise((resolve) => setImmediate(() => resolve(answer())));
  };
  const store: unknown = {
    readCurrentAt: async () => null,
    pending: () =>
      later(() =>
        Array.from({ length: waiting }, () => ({
          state: 'pending',
          input: { revisions: [] },
        })),
      ),
    recover: () => later(() => []),
    queuedWorkspaces: () => later(() => []),
    tasks: { list: async () => [] },
    subscribe: (listener: (change: LocalChange) => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  const engine = {
    run: () => new Promise<void>(() => {}),
    requestSync: () => {},
    stop: () => {},
  };
  const notices: unknown = {
    createEngine: () => engine,
    gate: {},
    interval: () => 60_000,
    register: () => () => {},
    open: () => {},
    opened: () => 'area',
    onServed: () => () => {},
    served: () => [],
    queued: () => {},
    requestPull: () => {},
    suspend: async () => {},
  };
  assert.ok(isStore(store) && isNotices(notices));
  const device = store;
  const tab = notices;
  const session = createSyncSession('tab');
  function Screen(): null {
    use(device, tab);
    return null;
  }
  const settle = () =>
    act(async () => {
      for (let turn = 0; turn < 10; turn += 1)
        await new Promise((resolve) => setImmediate(resolve));
    });
  const root = createRoot(document.createElement('div'));
  t.after(() => act(async () => root.unmount()));
  await act(async () =>
    root.render(
      createElement(
        SyncSessionContext.Provider,
        { value: session },
        createElement(
          NoticesContext.Provider,
          { value: tab },
          createElement(Screen),
        ),
      ),
    ),
  );
  await settle();
  return {
    /** Moves a folder of `count` notes, and answers the reads of the queue. */
    move: async (count: number) => {
      const before = reads;
      await act(async () => {
        for (let note = 1; note <= count; note += 1) {
          waiting = note;
          for (const listener of [...listeners])
            listener({
              accountId: 'me',
              workspaceId: 'area',
              fileId: `note-${String(note)}`,
              kind: 'queue',
            });
        }
      });
      await settle();
      return reads - before;
    },
  };
}

await test('a move of a large folder reads the waiting saves two times', async (t) => {
  let shown = -1;
  const screen = await openPage(t, (store) => {
    shown = useWaitingSaves(store, 'me', 'area');
  });
  assert.equal(shown, 0);
  assert.equal(await screen.move(500), 2);
  assert.equal(shown, 500);
});

await test('a move of a large folder reads the kept work two times', async (t) => {
  const screen = await openPage(t, (store) => {
    useParkedSaves(store, 'me', 'area');
  });
  assert.equal(await screen.move(500), 2);
});

await test('a move of a large folder reads the queued workspaces two times', async (t) => {
  const session = createSyncSession('tab');
  const recheck = (): void => {};
  const screen = await openPage(t, (store, notices) => {
    useBackgroundSync(store, 'me', session, notices, recheck, () => true);
  });
  assert.equal(await screen.move(500), 2);
});

await test('a move of a large folder reads the sync state two times', async (t) => {
  let shown: SyncValue | undefined;
  const screen = await openPage(t, (store) => {
    shown = useWorkspaceSync(store, 'me', 'area');
  });
  assert.equal(await screen.move(500), 2);
  assert.equal(shown?.state.kind, 'sending');
});
