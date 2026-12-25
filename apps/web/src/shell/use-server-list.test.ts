import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { Window } from 'happy-dom';
import { act, createElement, useContext, type ReactNode } from 'react';
import type { LocalStore } from '@tidynotebook/sync';
import { WorkspaceContext } from '../app/workspace-context.ts';
import { useServerList } from './use-server-list.ts';

const page = new Window({ url: 'https://notes.example.test/' });
for (const [name, value] of Object.entries({
  window: page,
  document: page.document,
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, name, { value, configurable: true });
const { createRoot } = await import('react-dom/client');

const isStore = (store: unknown): store is LocalStore =>
  typeof store === 'object' && store !== null && 'readCurrentAt' in store;

/** The page after its first list, and the reads that each return makes. */
async function openPage(t: TestContext, storeIsOpen = true) {
  let now = Date.parse('2026-01-05T10:00:00.000Z');
  t.mock.method(Date, 'now', () => now);
  const sorts: (string | null)[] = [];
  let status = 200;
  let workspaceReads = 0;
  t.mock.method(globalThis, 'fetch', async (request: Request) => {
    sorts.push(/[?&]sort=(\w+)/.exec(request.url)?.[1] ?? null);
    return status === 200
      ? Response.json({ files: [], nextCursor: null })
      : Response.json({ status, title: 'Refused' }, { status });
  });
  const fake: unknown = {
    readCurrentAt: async () => new Date(now).toISOString(),
    readCursor: async () => '1',
    readWorkspaceFiles: async () => ({
      files: [],
      heldPaths: [],
      synced: true,
    }),
  };
  assert.ok(isStore(fake));
  const store = storeIsOpen ? fake : null;
  let reload = (): void => {};
  function Page(): ReactNode {
    ({ reload } = useServerList(store, 'me', 'area'));
    return null;
  }
  function App(): ReactNode {
    const value = {
      ...useContext(WorkspaceContext),
      reload: () => {
        workspaceReads += 1;
      },
    };
    return createElement(
      WorkspaceContext.Provider,
      { value },
      createElement(Page),
    );
  }
  const root = createRoot(document.createElement('div'));
  t.after(() => act(async () => root.unmount()));
  const settle = async (run: () => void): Promise<(string | null)[]> => {
    await act(async () => {
      run();
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    return sorts.splice(0);
  };
  assert.deepEqual(await settle(() => root.render(createElement(App))), [
    'path',
  ]);
  return {
    returnAfter: (minutes: number) => {
      now += minutes * 60_000;
      return settle(() => page.dispatchEvent(new page.Event('focus')));
    },
    reload: () => settle(() => reload()),
    workspaceReadsAfter: async (answer: number) => {
      status = answer;
      workspaceReads = 0;
      await settle(() => reload());
      return workspaceReads;
    },
  };
}

await test('a return to the page does not read the full list while the feed is current', async (t) => {
  const { returnAfter, reload } = await openPage(t);
  assert.deepEqual(await returnAfter(1), []);
  assert.deepEqual(await returnAfter(45), []);
  assert.deepEqual(await returnAfter(30), ['path']);
  assert.deepEqual(await returnAfter(1), []);
  assert.deepEqual(await reload(), ['path']);
});

await test('a return reads the full list when the storage is not open', async (t) => {
  const { returnAfter } = await openPage(t, false);
  assert.deepEqual(await returnAfter(1), ['path']);
});

await test('a refused list asks for the workspaces at once, and a failed one does not', async (t) => {
  const { workspaceReadsAfter } = await openPage(t);
  assert.equal(await workspaceReadsAfter(404), 1);
  assert.equal(await workspaceReadsAfter(403), 1);
  assert.equal(await workspaceReadsAfter(500), 0);
  assert.equal(await workspaceReadsAfter(200), 0);
});
