/** The late code of the favourites hides no part of the page. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { Window } from 'happy-dom';
import { act, createElement, Suspense, useEffect, type ReactNode } from 'react';
import { MemoryRouter } from 'react-router';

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
const { useFavourites } = await import('./favourites-context.ts');
const { FavouritesProvider } = await import('./favourites.tsx');
const { SidebarFolders } = await import('./sidebar-folders.tsx');

const nothing = (): void => {};
const frame = {
  workspaceId: 'one',
  fileId: null,
  readOnly: false,
  files: { shown: true, notes: [], limitNotice: null, listUnavailable: false },
  folders: { known: ['Work 0'], selected: '', select: nothing },
  sidebar: { closeDrawer: nothing },
  newNote: { create: nothing },
  newFolder: nothing,
  openDialog: nothing,
};
const tree = {
  drag: { over: null, items: null, problem: null, accepts: () => false },
  nodes: [],
};

await test('the first favourite keeps the page and its focus until the code of the list loads', async (t) => {
  t.mock.method(globalThis, 'fetch', () => Promise.reject(new TypeError()));
  let starts = 0;
  function StartScreen(): ReactNode {
    useEffect(() => {
      starts += 1;
    }, []);
    return 'Starting the app';
  }
  function AddButton(): ReactNode {
    const { list, toggle } = useFavourites();
    const path = `Work ${String(list.length)}`;
    return createElement('button', {
      onClick: () => toggle([{ kind: 'folder', path }]),
    });
  }
  const holder = page.document.createElement('div');
  page.document.body.append(holder);
  // @ts-expect-error The document of the test is no document of the browser.
  const root = createRoot(holder);
  t.after(() => act(async () => root.unmount()));
  await act(async () => {
    root.render(
      createElement(
        SessionContext.Provider,
        // @ts-expect-error The provider reads only the account.
        { value: { account: { accountId: 'a' } } },
        createElement(
          MemoryRouter,
          null,
          createElement(
            Suspense,
            { fallback: createElement(StartScreen) },
            createElement(FavouritesProvider, {
              workspaceId: 'one',
              children: [
                createElement(AddButton, { key: 'add' }),
                // @ts-expect-error The folders read only these parts.
                createElement(SidebarFolders, { key: 'tree', frame, tree }),
              ],
            }),
          ),
        ),
      ),
    );
    await import('./favourites-device.ts');
  });
  const button = holder.querySelector('button');
  const favouritesShow = (): boolean =>
    holder.querySelector('[aria-labelledby="sidebar-favourites"]') !== null;
  const assertPageStays = (): void => {
    const folders = holder.querySelector('[aria-label="Folders"]');
    assert.ok(folders !== null);
    assert.ok(folders.closest('[style*="display: none"]') === null);
    assert.equal(starts, 0);
    assert.ok(page.document.activeElement === button);
  };
  button?.focus();
  assertPageStays();
  // No wait comes between these steps, so the code of the list is late.
  for (let change = 0; change < 2; change += 1) {
    act(() => button?.click());
    assert.equal(favouritesShow(), false);
    assertPageStays();
  }
  await act(async () => {
    await import('./sidebar-favourites.tsx');
  });
  assert.ok(favouritesShow());
  assertPageStays();
});
