import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { Window } from 'happy-dom';
import { act, createElement, type ReactNode } from 'react';
import { startDocument } from '@tidynotebook/storage-browser';
import type { LocalChange, LocalStore, SyncNotice } from '@tidynotebook/sync';
import type { TabNotices } from '../pwa/notices.ts';
import { NoticesContext } from './sync-context.ts';
import { noteReturn, returnedWordsWait } from '../lib/returned-notes.ts';
import { savesWaitingWords } from './saves-waiting-words.ts';
import { useWaitingWords } from './waiting-words.ts';
import { WorkspaceContext, type WorkspaceState } from './workspace-context.ts';

const page = new Window({ url: 'https://notes.example.test' });
for (const [name, value] of Object.entries({
  window: page,
  document: page.document,
  navigator: page.navigator,
  Event: page.Event,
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
  let waiting: readonly string[] = ['note'];
  const { promise: jobEnded, resolve: endJob } = Promise.withResolvers<void>();
  const listeners = new Set<(change: LocalChange) => void>();
  const settled = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms));
  let editor: PromiseWithResolvers<void> | null = null;
  Object.defineProperty(globalThis.navigator, 'locks', {
    configurable: true,
    value: {
      request: async (
        _name: string,
        { ifAvailable }: LockOptions,
        run: (lock: object | null) => unknown,
      ) => {
        if (!ifAvailable) await editor?.promise;
        else asked += 1;
        await run(ifAvailable && editor ? null : {});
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
      fileIds: readonly string[] = waiting,
    ) => fileIds.map((fileId) => ({ fileId, sendsAtStart: true })),
    readCachedNote: async (
      _account: string,
      _workspace: string,
      fileId: string,
    ) =>
      fileId.startsWith('saved')
        ? {
            text: 'Text',
            document: { bytes: startDocument('Text'), epoch: 1 },
            path: `${fileId}.md`,
          }
        : null,
    listHeldPaths: async () => [],
    checkpoint: async () => ({}),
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
    }, engine.signal).announce;
    return null;
  }
  const background = savesWaitingWords(
    store,
    { accountId: 'me', workspaceId: 'area' },
    {
      gate: notices.gate,
      mayWrite: () => true,
      signal: engine.signal,
      isOpen: false,
    },
  );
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
  return {
    show,
    engine,
    hold: (next: boolean) => {
      holds = next;
    },
    current: async () => {
      announce({ kind: 'current' });
      await jobEnded;
      await settled();
    },
    returns: () => {
      noteReturn({ accountId: 'me', workspaceId: 'area' }, 1);
      announce({ kind: 'work-returns', count: 1 });
    },
    /** One round of the engine of a workspace that is not open. */
    inBackground: async (...kinds: ('returns' | 'current')[]) => {
      for (const kind of kinds)
        if (kind === 'current') background({ kind });
        else {
          noteReturn({ accountId: 'me', workspaceId: 'area' }, 1);
          background({ kind: 'work-returns', count: 1 });
        }
      await new Promise((resolve) => setTimeout(resolve, 100));
      return asked;
    },
    /** Opens the note in an editor. The answer closes it. */
    edit: () => {
      const open = (editor = Promise.withResolvers<void>());
      return async (): Promise<void> => {
        editor = null;
        open.resolve();
        await settled();
      };
    },
    /** Tells the engine and waits until the job, if there is one, ends. */
    tell: async (notice: SyncNotice) => {
      announce(notice);
      await settled(20);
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
    /** The notes whose words the device finds. */
    find: (fileIds: readonly string[]) => {
      waiting = fileIds;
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

await test('work that the server lost starts one more job', async (t) => {
  const tab = await openTab(t, { role: 'editor', holds: true });
  await tab.current();
  tab.returns();
  assert.deepEqual(tab.counts(), [2, 1]);
  await tab.current();
  assert.deepEqual(tab.counts(), [3, 2]);
  await tab.current();
  assert.deepEqual(tab.counts(), [4, 2]);
  assert.equal(
    returnedWordsWait({ accountId: 'me', workspaceId: 'area' }),
    false,
  );
});

await test('a workspace that is not open sends only the words that a server lost', async (t) => {
  const tab = await openTab(t, { role: 'owner', holds: true });
  assert.equal(await tab.inBackground('current', 'current'), 0);
  assert.equal(await tab.inBackground('returns', 'current'), 1);
  assert.equal(await tab.inBackground('current'), 1);
});

await test('returned words of an open note go when it closes', async (t) => {
  const tab = await openTab(t, { role: 'owner', holds: true });
  const place = { accountId: 'me', workspaceId: 'area' };
  const close = tab.edit();
  assert.equal(await tab.inBackground('returns', 'current'), 1);
  assert.equal(await tab.inBackground('current'), 1);
  assert.equal(returnedWordsWait(place), true);
  await close();
  assert.equal(await tab.inBackground('current'), 2);
  assert.equal(returnedWordsWait(place), false);
});

await test('returned words wait for a tab that has the right to send', async (t) => {
  const tab = await openTab(t, { role: 'owner', holds: false });
  assert.equal(await tab.inBackground('returns', 'current'), 0);
  assert.equal(
    returnedWordsWait({ accountId: 'me', workspaceId: 'area' }),
    true,
  );
  // The next engine finds them, also when nothing tells of a loss again.
  const next = await openTab(t, { role: 'owner', holds: true });
  assert.equal(await next.inBackground('current'), 1);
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

await test('restored notes above the limit of one run go in the next run', async (t) => {
  const tab = await openTab(t, { role: 'editor', holds: true });
  await tab.current();
  for (let count = 1; count <= 21; count += 1) tab.restore(`saved ${count}`);
  await tab.tell({ kind: 'current' });
  assert.deepEqual(tab.counts(), [2, 21]);
  await tab.tell({ kind: 'current' });
  assert.deepEqual(tab.counts(), [3, 22]);
  await tab.tell({ kind: 'current' });
  assert.deepEqual(tab.counts(), [4, 22]);
});

await test('words above the limit of one run go in the next run after a full download', async (t) => {
  const tab = await openTab(t, { role: 'editor', holds: true });
  await tab.current();
  tab.find(Array.from({ length: 21 }, (_none, at) => `saved ${at}`));
  await tab.tell({ kind: 'snapshot-activated', count: 21 });
  await tab.tell({ kind: 'current' });
  assert.deepEqual(tab.counts(), [3, 21]);
  await tab.tell({ kind: 'current' });
  assert.deepEqual(tab.counts(), [4, 22]);
});

await test('a restored note waits until the tab has the right to send', async (t) => {
  const tab = await openTab(t, { role: 'editor', holds: true });
  await tab.current();
  tab.hold(false);
  tab.restore('one');
  await tab.tell({ kind: 'current' });
  assert.deepEqual(tab.counts(), [2, 1]);
  tab.hold(true);
  await tab.tell({ kind: 'current' });
  assert.deepEqual(tab.counts(), [3, 2]);
});

await test('a full download starts the job again', async (t) => {
  const tab = await openTab(t, { role: 'editor', holds: true });
  await tab.current();
  await tab.tell({ kind: 'snapshot-activated', count: 1 });
  assert.equal(tab.fullJobs(), 1);
  await tab.tell({ kind: 'current' });
  assert.equal(tab.fullJobs(), 2);
});

await test('a restored note goes in the same round as the words that a server lost', async (t) => {
  const tab = await openTab(t, { role: 'editor', holds: true });
  await tab.current();
  tab.restore('one');
  tab.returns();
  await tab.tell({ kind: 'current' });
  // The words that the server lost come from all notes, and that includes it.
  assert.deepEqual(tab.counts(), [3, 2]);
  const close = tab.edit();
  tab.returns();
  await tab.tell({ kind: 'current' });
  tab.restore('one');
  await tab.tell({ kind: 'current' });
  assert.deepEqual(tab.counts(), [6, 5]);
  await close();
});
