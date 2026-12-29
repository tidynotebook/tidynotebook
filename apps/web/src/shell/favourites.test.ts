/** The sidebar waits for the favourites of this device, and only for them. */
import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { Window } from 'happy-dom';
import { act, createElement, Suspense, use, type ReactNode } from 'react';
import type { FavouritesValue } from './favourites-context.ts';

const page = new Window({ url: 'https://notes.example.test/' });
for (const [name, value] of Object.entries({
  window: page,
  document: page.document,
  localStorage: page.localStorage,
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, name, { value, configurable: true });
const { createRoot } = await import('react-dom/client');
const { SessionContext } = await import('../app/session-context.ts');
const { favouritesWaitMs, useFavourites } =
  await import('./favourites-context.ts');
const { FavouritesProvider } = await import('./favourites.tsx');

const key = 'notesapp.favourites:a:one';
const items = [{ kind: 'folder', path: 'Work' }];
const kept = JSON.stringify({ items, pending: [] });

const deviceCode = () => import('./favourites-device.ts');

/** Prepares the record of this device and gives the first render. */
function prepare(
  t: TestContext,
  record: string | null,
  Sidebar: () => ReactNode,
) {
  t.mock.method(globalThis, 'fetch', () => Promise.reject(new TypeError()));
  page.localStorage.clear();
  if (record !== null) page.localStorage.setItem(key, record);
  const holder = page.document.createElement('div');
  // @ts-expect-error The document of the test is no document of the browser.
  const root = createRoot(holder);
  t.after(() => act(async () => root.unmount()));
  const render = (): void =>
    root.render(
      createElement(
        SessionContext.Provider,
        // @ts-expect-error The provider reads only the account.
        { value: { account: { accountId: 'a' } } },
        createElement(FavouritesProvider, {
          workspaceId: 'one',
          children: createElement(Sidebar),
        }),
      ),
    );
  return { holder, render };
}

/** Each value that the sidebar gets. */
async function open(t: TestContext, record: string | null) {
  const seen: FavouritesValue[] = [];
  function Sidebar(): null {
    seen.push(useFavourites());
    return null;
  }
  const { render } = prepare(t, record, Sidebar);
  await act(async () => {
    render();
    await deviceCode();
  });
  return seen;
}

/** The parts of the sidebar, with the code of the list in `code`. */
function sidebarWith(code: Promise<unknown>): () => ReactNode {
  function List(): ReactNode {
    use(code);
    return 'favourites, ';
  }
  function Content(): ReactNode {
    const { reading, list } = useFavourites();
    if (reading === true) return null;
    return [list.length > 0 && createElement(List, { key: 'list' }), 'tree'];
  }
  return () =>
    createElement(Suspense, { fallback: 'fallback' }, createElement(Content));
}

await test('the tree does not wait longer than its limit for the code of the device', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const code = Promise.resolve();
  const { holder, render } = prepare(t, kept, sidebarWith(code));
  // No wait comes between these steps, so the code of the device is late.
  act(render);
  assert.equal(holder.textContent, '');
  act(() => t.mock.timers.tick(favouritesWaitMs));
  assert.equal(holder.textContent, 'tree');
  await act(async () => {
    await deviceCode();
  });
  assert.equal(holder.textContent, 'favourites, tree');
});

await test('the tree does not wait longer than its limit for the code of the list', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const code = Promise.withResolvers<void>();
  const { holder, render } = prepare(t, kept, sidebarWith(code.promise));
  await act(async () => {
    render();
    await deviceCode();
  });
  assert.equal(holder.textContent, '');
  await act(async () => t.mock.timers.tick(favouritesWaitMs - 1));
  assert.equal(holder.textContent, '');
  await act(async () => t.mock.timers.tick(1));
  assert.equal(holder.textContent, 'tree');
  await act(async () => code.resolve());
  assert.equal(holder.textContent, 'favourites, tree');
});

await test('the sidebar waits for the favourites that this device keeps', async (t) => {
  const seen = await open(t, kept);
  assert.equal(seen[0]?.reading, true);
  assert.deepEqual(seen.at(-1)?.list, items);
  assert.notEqual(seen.at(-1)?.reading, true);
});

for (const record of [null, '{"items":[],"pending":[]}'])
  await test(`the sidebar shows at once with the record ${String(record)}`, async (t) => {
    const seen = await open(t, record);
    assert.ok(seen.every(({ reading }) => reading !== true));
  });
