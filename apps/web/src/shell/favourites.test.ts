/** The sidebar waits for the favourites of this device, and only for them. */
import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { Window } from 'happy-dom';
import { act, createElement } from 'react';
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
const { useFavourites } = await import('./favourites-context.ts');
const { FavouritesProvider } = await import('./favourites.tsx');

const key = 'notesapp.favourites:a:one';

/** Each value that the sidebar gets, for the record of this device. */
async function open(t: TestContext, record: string | null) {
  t.mock.method(globalThis, 'fetch', () => Promise.reject(new TypeError()));
  page.localStorage.clear();
  if (record !== null) page.localStorage.setItem(key, record);
  const seen: FavouritesValue[] = [];
  function Sidebar(): null {
    seen.push(useFavourites());
    return null;
  }
  const holder = page.document.createElement('div');
  // @ts-expect-error The document of the test is no document of the browser.
  const root = createRoot(holder);
  t.after(() => act(async () => root.unmount()));
  await act(async () => {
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
    await import('./favourites-device.ts');
  });
  return seen;
}

await test('the sidebar waits for the favourites that this device keeps', async (t) => {
  const items = [{ kind: 'folder', path: 'Work' }];
  const seen = await open(t, JSON.stringify({ items, pending: [] }));
  assert.equal(seen[0]?.reading, true);
  assert.deepEqual(seen.at(-1)?.list, items);
  assert.notEqual(seen.at(-1)?.reading, true);
});

for (const record of [null, '{"items":[],"pending":[]}'])
  await test(`the sidebar shows at once with the record ${String(record)}`, async (t) => {
    const seen = await open(t, record);
    assert.ok(seen.every(({ reading }) => reading !== true));
  });
