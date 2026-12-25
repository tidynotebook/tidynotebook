import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { Window } from 'happy-dom';
import { act, createElement, useContext, type ReactNode } from 'react';
import type { LocalStore } from '@tidynotebook/sync';
import { WorkspaceContext } from '../app/workspace-context.ts';
import { useServerList } from './use-server-list.ts';
// The hook loads this module at the first return.
import '../lib/list-refresh.ts';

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

/** The clock of the page. A test moves it. */
function pageClock(t: TestContext) {
  let now = Date.parse('2026-01-05T10:00:00.000Z');
  let nextId = 0;
  const timers = new Map<number, { at: number; run: () => void }>();
  const after = (run: () => void, ms: number): number => {
    nextId += 1;
    timers.set(nextId, { at: now + ms, run });
    return nextId;
  };
  t.mock.method(Date, 'now', () => now);
  for (const [name, value] of Object.entries({
    setTimeout: after,
    clearTimeout: (id: number) => timers.delete(id),
  }))
    Object.defineProperty(page, name, { value, configurable: true });
  /** One step of the page. React shows its result before the next one. */
  const step = (run: () => void): Promise<void> =>
    act(async () => {
      run();
      for (let turn = 0; turn < 10; turn += 1)
        await new Promise((resolve) => setImmediate(resolve));
    });
  return {
    after,
    set: (instant: number) => {
      now = instant;
    },
    now: () => now,
    pass: async (run: () => void, ms: number): Promise<void> => {
      const end = now + ms;
      await step(run);
      for (;;) {
        const [next] = [...timers]
          .filter(([, timer]) => timer.at <= end)
          .sort(([, one], [, other]) => one.at - other.at);
        if (next === undefined) break;
        timers.delete(next[0]);
        now = Math.max(now, next[1].at);
        await step(next[1].run);
      }
      now = end;
    },
  };
}

type Server = {
  status: number;
  /** How many pages the full list has, and how long each one takes. */
  pages: number;
  pageMs: number;
  /** The list stops with a page that has no note and is not the last. */
  isCut: boolean;
};

/** The page after its first list, and the reads that each return makes. */
async function openPage(t: TestContext, storeIsOpen = true) {
  const clock = pageClock(t);
  const server: Server = { status: 200, pages: 1, pageMs: 0, isCut: false };
  /** When the last whole read of the feed started. */
  const feed: { readAt: number | 'now' | null } = { readAt: 'now' };
  let deviceReads = 0;
  const asked: string[] = [];
  let workspaceReads = 0;
  t.mock.method(globalThis, 'fetch', async (request: Request) => {
    const query = new Map(
      [...request.url.matchAll(/[?&](\w+)=([^&]*)/g)].map(([, name, value]) => [
        name,
        value,
      ]),
    );
    const area = /workspaces\/(\w+)/.exec(request.url)?.[1];
    const number = Number(query.get('cursor') ?? '1');
    asked.push(`${String(area)} ${String(query.get('sort'))}`);
    if (server.pageMs > 0)
      await new Promise<void>((resolve) => clock.after(resolve, server.pageMs));
    if (server.status !== 200)
      return Response.json(
        { status: server.status, title: 'Refused' },
        { status: server.status },
      );
    return Response.json({
      files: server.isCut ? [] : [{ fileId: String(number) }],
      nextCursor:
        server.isCut || number < server.pages ? String(number + 1) : null,
    });
  });
  const fake: unknown = {
    readCurrentAt: async () =>
      feed.readAt === null
        ? null
        : new Date(
            feed.readAt === 'now' ? clock.now() : feed.readAt,
          ).toISOString(),
    readCursor: async () => '1',
    readWorkspaceFiles: async () => {
      deviceReads += 1;
      return { files: [], heldPaths: [], synced: true };
    },
  };
  assert.ok(isStore(fake));
  const store = storeIsOpen ? fake : null;
  let result: ReturnType<typeof useServerList> | undefined;
  let updates = 0;
  function Page({ area }: { readonly area: string }): ReactNode {
    const next = useServerList(store, 'me', area);
    if (next.listed !== result?.listed) updates += 1;
    result = next;
    return null;
  }
  function App({ area }: { readonly area: string }): ReactNode {
    const value = {
      ...useContext(WorkspaceContext),
      reload: () => {
        workspaceReads += 1;
      },
    };
    return createElement(
      WorkspaceContext.Provider,
      { value },
      createElement(Page, { area }),
    );
  }
  const root = createRoot(document.createElement('div'));
  t.after(() => act(async () => root.unmount()));
  /** Runs one step, lets the time pass, and answers the reads of the list. */
  const step = async (run: () => void, ms = 0): Promise<string[]> => {
    await clock.pass(run, ms);
    return asked.splice(0);
  };
  const send = (type: 'focus' | 'online' | 'visibilitychange') => {
    if (type === 'visibilitychange')
      page.document.dispatchEvent(new page.Event(type));
    else page.dispatchEvent(new page.Event(type));
  };
  const open = (area: string) => () =>
    root.render(createElement(App, { area }));
  assert.deepEqual(await step(open('area')), ['area path']);
  return {
    clock,
    server,
    feed,
    step,
    send,
    open,
    returnAfter: async (minutes: number) => {
      await step(() => {}, minutes * 60_000);
      return step(() => send('focus'));
    },
    reload: () => step(() => result?.reload()),
    /** How many lists arrived since the last ask. */
    updates: () => {
      const count = updates;
      updates = 0;
      return count;
    },
    deviceReads: () => {
      const count = deviceReads;
      deviceReads = 0;
      return count;
    },
    workspaceReads: () => {
      const count = workspaceReads;
      workspaceReads = 0;
      return count;
    },
  };
}

await test('a return to the page does not read the full list while the feed is current', async (t) => {
  const { returnAfter, reload, step, send } = await openPage(t);
  assert.deepEqual(await returnAfter(1), []);
  assert.deepEqual(await returnAfter(45), []);
  assert.deepEqual(await returnAfter(30), ['area path']);
  assert.deepEqual(await returnAfter(1), []);
  assert.deepEqual(await reload(), ['area path']);
  await step(() => {}, 80 * 60_000);
  assert.deepEqual(await step(() => send('online')), ['area path']);
});

await test('a full list ends when the clock goes back', async (t) => {
  const { clock, returnAfter } = await openPage(t);
  clock.set(clock.now() - 24 * 60 * 60_000);
  assert.deepEqual(await returnAfter(0), ['area path']);
});

await test('a return reads the full list when the storage is not open', async (t) => {
  const { returnAfter } = await openPage(t, false);
  assert.deepEqual(await returnAfter(1), ['area path']);
});

await test('the first return after a full list compares the notes, and the next one does not', async (t) => {
  const { returnAfter, deviceReads } = await openPage(t);
  assert.deepEqual(await returnAfter(1), []);
  assert.equal(deviceReads(), 1);
  assert.deepEqual(await returnAfter(1), []);
  assert.equal(deviceReads(), 0);
});

await test('a list that is not whole is read in full again', async (t) => {
  const { returnAfter, server, reload } = await openPage(t);
  server.isCut = true;
  await reload();
  server.isCut = false;
  assert.deepEqual(await returnAfter(1), ['area path']);
});

await test('another workspace reads its own full list after a return', async (t) => {
  const { returnAfter, step, open } = await openPage(t);
  await returnAfter(1);
  assert.deepEqual(await step(open('other')), ['other path']);
});

await test('a return does not stop a full list that is on its way', async (t) => {
  const { server, feed, step, send, updates } = await openPage(t);
  await step(() => {}, 60_000);
  updates();
  Object.assign(server, { pages: 6, pageMs: 400 });
  feed.readAt = null;
  await step(() => send('visibilitychange'), 1);
  await step(() => send('focus'), 6500);
  assert.equal(updates(), 1);
  // The full list started after both events, so it answers both.
  assert.deepEqual(await step(() => {}, 60_000), []);

  const reads: string[] = [];
  for (let count = 0; count < 5; count += 1)
    reads.push(...(await step(() => send('focus'), 6000)));
  assert.ok(updates() >= 2);
  assert.equal(reads.length % 6, 0);
});

await test('a return in the quiet period is answered for its own time', async (t) => {
  const { clock, feed, step, send, returnAfter } = await openPage(t);
  await returnAfter(1);
  await step(() => send('focus'), 1000);
  // This read of the feed started between the two returns.
  feed.readAt = clock.now();
  await step(() => {}, 1000);
  assert.deepEqual(await step(() => send('focus'), 3000), []);
  assert.deepEqual(await step(() => {}, 4000), ['area path']);
});

await test('a refused list asks for the workspaces at once, and a failed one does not', async (t) => {
  const { server, reload, workspaceReads } = await openPage(t);
  for (const [status, reads] of [
    [404, 1],
    [403, 1],
    [500, 0],
    [200, 0],
  ] as const) {
    server.status = status;
    await reload();
    assert.equal(workspaceReads(), reads, String(status));
  }
});
