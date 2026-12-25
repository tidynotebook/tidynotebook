import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { Window } from 'happy-dom';
import { act, createElement, type ReactNode } from 'react';
import type { LocalChange, LocalStore, SyncNotice } from '@tidynotebook/sync';
import type { TabNotices } from '../pwa/notices.ts';
import { NoticesContext } from './sync-context.ts';
import { useWaitingWords } from './waiting-words.ts';
import { WorkspaceContext, type WorkspaceState } from './workspace-context.ts';

const page = new Window();
for (const [name, value] of Object.entries({
  window: page,
  document: page.document,
  navigator: page.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, name, { value, configurable: true });
const { createRoot } = await import('react-dom/client');

type Role = 'owner' | 'editor' | 'viewer';

function isStore(value: unknown): value is LocalStore {
  return typeof value === 'object';
}

function isNotices(value: unknown): value is TabNotices {
  return typeof value === 'object';
}

/** The job of one tab. `asked` counts the notes that it tries to save. */
async function openTab(
  t: TestContext,
  first: { role: Role | null; holds: boolean },
) {
  let { holds } = first;
  let asked = 0;
  let announced = 0;
  let full = 0;
  const { promise: jobEnded, resolve: endJob } = Promise.withResolvers<void>();
  const listeners = new Set<(change: LocalChange) => void>();
  // The lock of an open note is not free, so the job stops at each note.
  Object.defineProperty(globalThis.navigator, 'locks', {
    configurable: true,
    value: {
      request: async () => {
        asked += 1;
      },
    },
  });
  const fake: unknown = {
    subscribe: (listener: (change: LocalChange) => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    waitingWords: async (
      _account: string,
      _workspace: string,
      fileIds: readonly string[] = ['note'],
    ) => fileIds.map((fileId) => ({ fileId, sendsAtStart: true })),
    // The last step of the job.
    unlistedNotes: async () => {
      full += 1;
      endJob();
      return [];
    },
  };
  let whileHeld = (): void => {};
  const hold = async (): Promise<boolean> => {
    whileHeld();
    return holds;
  };
  const notices: unknown = { gate: { hold } };
  assert.ok(isStore(fake) && isNotices(notices));
  const store = fake;
  let announce: (notice: SyncNotice) => void = () => {};
  const engine = new AbortController();
  function Tab(): ReactNode {
    const wrap = useWaitingWords(store, 'me', 'area');
    announce = wrap(() => {
      announced += 1;
    }, engine.signal);
    return null;
  }
  const root = createRoot(document.createElement('div'));
  t.after(() => act(async () => root.unmount()));
  const none = (): void => {};
  const show = (role: Role | null) => {
    const state: WorkspaceState = {
      status: 'ready',
      workspaceId: 'area',
      workspaces:
        role === null
          ? []
          : [{ workspaceId: 'area', name: 'Area', role, personal: false }],
      revision: 1,
      serverRevision: 1,
      failure: null,
    };
    const value = {
      state,
      reload: none,
      remember: none,
      adopt: none,
      forget: none,
    };
    return act(async () =>
      root.render(
        createElement(
          WorkspaceContext.Provider,
          { value },
          createElement(
            NoticesContext.Provider,
            { value: notices },
            createElement(Tab),
          ),
        ),
      ),
    );
  };
  await show(first.role);
  const settled = () => new Promise((resolve) => setTimeout(resolve, 20));
  return {
    show,
    engine,
    hold: (next: boolean) => {
      holds = next;
    },
    current: async () => {
      announce({ kind: 'current' });
      await jobEnded;
    },
    /** Tells the engine and waits until the job, if there is one, ends. */
    tell: async (notice: SyncNotice) => {
      announce(notice);
      await settled();
    },
    restore: (fileId: string, workspaceId = 'area') => {
      for (const listener of listeners)
        listener({
          accountId: 'me',
          workspaceId,
          fileId,
          kind: 'file',
          restored: true,
        });
    },
    listeners,
    fullJobs: () => full,
    /** Runs `event` while the job waits for the right to send. */
    during: (event: () => void) => {
      whileHeld = event;
    },
    counts: () => [announced, asked],
  };
}

await test('the first current notice of an engine starts one job', async (t) => {
  const tab = await openTab(t, { role: 'editor', holds: true });
  await tab.current();
  assert.deepEqual(tab.counts(), [1, 1]);
  await tab.current();
  assert.deepEqual(tab.counts(), [2, 1]);
});

for (const role of ['viewer', null] as const)
  await test(`a person ${role === null ? 'that the workspace removed' : 'who can only read'} sends nothing`, async (t) => {
    const tab = await openTab(t, { role, holds: true });
    await tab.current();
    assert.deepEqual(tab.counts(), [1, 0]);
  });

await test('a tab with no right to send, or with an engine that ended, sends nothing', async (t) => {
  const reader = await openTab(t, { role: 'owner', holds: false });
  await reader.current();
  assert.deepEqual(reader.counts(), [1, 0]);
  const ended = await openTab(t, { role: 'owner', holds: true });
  ended.engine.abort();
  await ended.current();
  assert.deepEqual(ended.counts(), [1, 0]);
});

await test('an engine that ends while the job waits for the right to send, sends nothing', async (t) => {
  const tab = await openTab(t, { role: 'owner', holds: true });
  tab.during(() => tab.engine.abort());
  await tab.current();
  assert.deepEqual(tab.counts(), [1, 0]);
});

await test('a role that changes after the job was made counts', async (t) => {
  const tab = await openTab(t, { role: 'owner', holds: true });
  await tab.show('viewer');
  await tab.current();
  assert.deepEqual(tab.counts(), [1, 0]);
});

await test('the words of a note that came back from Trash go after the next read of the feed', async (t) => {
  const tab = await openTab(t, { role: 'editor', holds: true });
  await tab.current();
  tab.restore('one');
  tab.restore('two');
  tab.restore('other', 'other area');
  assert.deepEqual(tab.counts(), [1, 1]);
  await tab.tell({ kind: 'current' });
  assert.deepEqual(tab.counts(), [2, 3]);
  await tab.tell({ kind: 'current' });
  assert.deepEqual(tab.counts(), [3, 3]);
  assert.equal(tab.fullJobs(), 1);
  tab.engine.abort();
  assert.equal(tab.listeners.size, 0);
});

await test('a full download starts the job again', async (t) => {
  const tab = await openTab(t, { role: 'editor', holds: true });
  await tab.current();
  await tab.tell({ kind: 'snapshot-activated', count: 1 });
  assert.equal(tab.fullJobs(), 1);
  await tab.tell({ kind: 'current' });
  assert.equal(tab.fullJobs(), 2);
});
