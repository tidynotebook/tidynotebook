/** The late code of the favourites hides no part of the page. */
import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { Window } from 'happy-dom';
import {
  act,
  createElement,
  Suspense,
  useEffect,
  useState,
  type ReactNode,
} from 'react';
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
const { favouritesWaitMs, useFavourites } =
  await import('./favourites-context.ts');
const { FavouritesProvider } = await import('./favourites.tsx');
const { SidebarFavourites } = await import('./sidebar-favourites.tsx');
const { SidebarFolders } = await import('./sidebar-folders.tsx');

const nothing = (): void => {};
const frame = {
  workspaceId: 'one',
  fileId: null,
  readOnly: false,
  files: {
    shown: true,
    complete: true,
    listUnavailable: false,
    notes: [],
    limitNotice: null,
  },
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

const kept = JSON.stringify({
  items: [{ kind: 'folder', path: 'Work 0' }],
  pending: [],
});

/** Opens the sidebar with its page. The code of the list waits for `load`. */
async function open(
  t: TestContext,
  record: string | null,
  { view = 'Notes', files = {} } = {},
) {
  t.mock.method(globalThis, 'fetch', () => Promise.reject(new TypeError()));
  t.mock.timers.enable({ apis: ['setTimeout'] });
  page.localStorage.clear();
  if (record !== null)
    page.localStorage.setItem('notesapp.favourites:a:one', record);
  const code = Promise.withResolvers<typeof SidebarFavourites>();
  let starts = 0;
  let giveFiles = (_files: object): void => {};
  function StartScreen(): ReactNode {
    useEffect(() => {
      starts += 1;
    }, []);
    return 'Starting the app';
  }
  function Page(): ReactNode {
    const { list, toggle } = useFavourites();
    const [shown, setShown] = useState(view);
    const [late, setLate] = useState(files);
    giveFiles = setLate;
    const now = { ...frame, files: { ...frame.files, ...late } };
    const path = `Work ${String(list.length)}`;
    return [
      createElement('button', {
        key: 'button',
        onClick: () =>
          shown === 'Notes'
            ? toggle([{ kind: 'folder', path }])
            : setShown('Notes'),
      }),
      shown === 'Notes' &&
        // @ts-expect-error The folders read only these parts.
        createElement(SidebarFolders, { key: 'tree', frame: now, tree }),
    ];
  }
  const holder = page.document.createElement('div');
  page.document.body.append(holder);
  // @ts-expect-error The document of the test is no document of the browser.
  const root = createRoot(holder);
  t.after(async () => {
    await act(async () => root.unmount());
    holder.remove();
  });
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
              loadList: () => code.promise,
              children: createElement(Page),
            }),
          ),
        ),
      ),
    );
    await import('./favourites-device.ts');
  });
  const button = holder.querySelector('button');
  button?.focus();
  return {
    press: () => act(async () => button?.click()),
    giveFiles: (next: object) => act(async () => giveFiles(next)),
    wait: (ms: number) => act(async () => t.mock.timers.tick(ms)),
    load: () => act(async () => code.resolve(SidebarFavourites)),
    /** The parts of the sidebar, while the page and its focus stay. */
    parts: () => {
      assert.equal(starts, 0);
      assert.ok(page.document.activeElement === button);
      assert.equal(holder.querySelector('[style*="display: none"]'), null);
      return [...holder.querySelectorAll('section')].map(
        (part) =>
          part.getAttribute('aria-label') ??
          part.getAttribute('aria-labelledby'),
      );
    },
  };
}

await test('the first favourite keeps the page until the code of the list loads', async (t) => {
  const sidebar = await open(t, null);
  assert.deepEqual(sidebar.parts(), ['Folders']);
  // The person can add a second favourite before the list shows.
  for (let change = 0; change < 2; change += 1) {
    await sidebar.press();
    assert.deepEqual(sidebar.parts(), ['Folders']);
  }
  await sidebar.load();
  assert.deepEqual(sidebar.parts(), ['sidebar-favourites', 'Folders']);
});

await test('the tree waits for the code of the list, but not longer than the limit', async (t) => {
  const sidebar = await open(t, kept);
  await sidebar.wait(favouritesWaitMs - 1);
  assert.deepEqual(sidebar.parts(), []);
  await sidebar.wait(1);
  assert.deepEqual(sidebar.parts(), ['Folders']);
  await sidebar.load();
  assert.deepEqual(sidebar.parts(), ['sidebar-favourites', 'Folders']);
});

await test('the tree shows at one time with the favourites when their code is there', async (t) => {
  const sidebar = await open(t, kept);
  await sidebar.load();
  assert.deepEqual(sidebar.parts(), ['sidebar-favourites', 'Folders']);
});

for (const late of [false, true])
  await test(`the notes view shows its tree at once after the calendar, with ${late ? 'late' : 'loaded'} code of the list`, async (t) => {
    const sidebar = await open(t, kept, { view: 'Calendar' });
    if (!late) await sidebar.load();
    await sidebar.wait(favouritesWaitMs);
    await sidebar.press();
    assert.deepEqual(
      sidebar.parts(),
      late ? ['Folders'] : ['sidebar-favourites', 'Folders'],
    );
  });

const offline = { listUnavailable: true, complete: false };

await test('an offline start waits for the notes of the device, which name the favourites', async (t) => {
  const sidebar = await open(t, kept, { files: offline });
  await sidebar.load();
  assert.deepEqual(sidebar.parts(), []);
  await sidebar.giveFiles({ ...offline, complete: true });
  assert.deepEqual(sidebar.parts(), ['sidebar-favourites', 'Folders']);
});

await test('an offline start does not wait longer than the limit', async (t) => {
  const sidebar = await open(t, kept, { files: offline });
  await sidebar.load();
  await sidebar.wait(favouritesWaitMs);
  assert.deepEqual(sidebar.parts(), ['sidebar-favourites', 'Folders']);
});

for (const [name, files, record] of [
  ['a list of the server', { complete: false }, kept],
  ['a list with a limit', { complete: false, limitNotice: 'Long' }, kept],
  ['no kept favourites', offline, null],
] as const)
  await test(`the tree does not wait for the notes of the device with ${name}`, async (t) => {
    const sidebar = await open(t, record, { files });
    await sidebar.load();
    assert.equal(sidebar.parts().at(-1), 'Folders');
  });
