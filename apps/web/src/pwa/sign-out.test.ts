import assert from 'node:assert/strict';
import test from 'node:test';
import { Window } from 'happy-dom';
import type { Account } from '@tidynotebook/api-client';
import { openAccount, sessionEnded, writeRecord } from '../app/kept-account.ts';
import { refusedRemoval } from '../app/refused-removal.ts';
import { addAppAccess } from '../lib/app-access-kept.ts';
import { readCachedAccount } from '../lib/cached-account.ts';
import { writeFolderList } from '../lib/folder-lists.ts';
import {
  keepImage,
  keptImagesOf,
  type ImageCaches,
} from '../lib/kept-images.ts';
import { recordOpenedNote } from '../lib/opened-notes.ts';
import { noteReturn } from '../lib/returned-notes.ts';
import { addFolderMove } from '../shell/folder-moves-kept.ts';
import { tellHasTags } from '../shell/tag-knowledge.ts';
import {
  removeWorkAgain,
  signOutKeepingWork,
  signOutRemovingWork,
} from './sign-out.ts';

const page = new Window({ url: 'https://notes.example.test/' });
for (const [name, value] of Object.entries({
  window: page,
  document: page.document,
  localStorage: page.localStorage,
  Event: page.Event,
}))
  Object.defineProperty(globalThis, name, { value, configurable: true });
const { imageQueue } = await import('../features/editor/image-queue.ts');

function accountOf(accountId: string): Account {
  const account = readCachedAccount(
    JSON.stringify({ accountId, preferences: { appearance: 'system' } }),
  );
  assert.ok(account);
  return account;
}

const waits = JSON.stringify({
  items: [],
  pending: [{ type: 'add', item: { kind: 'folder', path: 'Work' } }],
});
const keys = () =>
  Object.keys(page.localStorage).filter((key) => key.includes(':'));

for (const [name, signOut, left] of [
  ['removes', () => signOutRemovingWork(null, 'a'), []],
  ['keeps', () => signOutKeepingWork(null), ['notesapp.favourites:a:one']],
] as const)
  await test(`a sign-out without a connection ${name} the work and closes the account`, async (t) => {
    t.mock.method(globalThis, 'fetch', () => Promise.reject(new TypeError()));
    page.localStorage.clear();
    page.localStorage.setItem('notesapp.favourites:a:one', waits);
    page.localStorage.setItem('notesapp.workspaces:a', '[{"name":"Secret"}]');
    page.localStorage.setItem('notesapp.cached-account', '{"accountId":"a"}');
    await signOut();
    assert.deepEqual(keys(), left);
    assert.equal(page.localStorage.getItem('notesapp.cached-account'), null);
    assert.equal(page.localStorage.getItem('notesapp.open-account'), 'ends');
  });

await test('late work of a page brings no record back and still changes the ones that stayed', async (t) => {
  t.mock.method(globalThis, 'fetch', () => Promise.reject(new TypeError()));
  page.localStorage.clear();
  page.localStorage.setItem('notesapp.workspace:a', 'one');
  page.localStorage.setItem('notesapp.empty-folders:a:one', '["Secret"]');
  await signOutKeepingWork(null);
  writeFolderList('empty-folders', 'a', 'one', ['Secret']);
  recordOpenedNote('a', 'one', 'note');
  tellHasTags('a', 'one', true);
  writeRecord('a', 'notesapp.workspace:a', 'two');
  assert.deepEqual(keys(), ['notesapp.workspace:a']);
  assert.equal(page.localStorage.getItem('notesapp.workspace:a'), 'two');
});

for (const [name, signOut, left] of [
  ['removes', () => signOutRemovingWork(null, 'a'), []],
  [
    'keeps',
    () => signOutKeepingWork(null),
    ['app-access', 'folder-moves', 'returned-notes', 'returned-words'],
  ],
] as const)
  await test(`a sign-out that ${name} the work does so for late work too, until the next sign-in`, async (t) => {
    t.mock.method(globalThis, 'fetch', () => Promise.reject(new TypeError()));
    page.localStorage.clear();
    openAccount(accountOf('a'));
    const news = { opened: [], markedFolders: ['Plans'] };
    const write = (accountId: string) => {
      addAppAccess(accountId, 'one', news);
      noteReturn({ accountId, workspaceId: 'one' }, 1);
      addFolderMove(accountId, 'one', { from: 'Plans', to: 'Trips' });
    };
    await signOut();
    write('a');
    assert.deepEqual(
      keys().toSorted(),
      left.map((record) => `notesapp.${record}:a:one`),
    );
    sessionEnded();
    openAccount(accountOf('a'));
    write('a');
    assert.equal(keys().length, 4);
  });

/** A cache storage with one cache. */
function memoryCaches(): ImageCaches {
  const entries = new Map<string, Response>();
  const urlOf = (request: RequestInfo | URL): string =>
    request instanceof Request
      ? request.url
      : page.location.origin + String(request);
  return {
    has: () => Promise.resolve(true),
    delete: () => Promise.resolve(false),
    open: () =>
      Promise.resolve({
        put: async (request, response) => {
          entries.set(urlOf(request), response);
        },
        match: async (request) => entries.get(urlOf(request))?.clone(),
        delete: async (request) => entries.delete(urlOf(request)),
        keys: async () => [...entries.keys()].map((url) => new Request(url)),
      }),
  };
}

await test('a part that the browser refuses does not stop the others, and a new try removes it', async (t) => {
  t.mock.method(globalThis, 'fetch', () => Promise.reject(new TypeError()));
  const refusal = () => Promise.reject(new Error('Refused.'));
  const cleared = t.mock.fn<() => Promise<void>>(refusal);
  const store = { clearPrivateData: cleared };
  Object.defineProperty(globalThis, 'caches', {
    value: { ...memoryCaches(), has: refusal },
    configurable: true,
  });
  t.after(() => Reflect.deleteProperty(globalThis, 'caches'));
  page.localStorage.clear();
  page.localStorage.setItem('notesapp.workspaces:a', '[]');
  await assert.rejects(signOutRemovingWork(store, 'a'));
  assert.deepEqual(keys(), []);
  assert.equal(cleared.mock.callCount(), 1);

  cleared.mock.mockImplementation(() => Promise.resolve());
  await assert.rejects(signOutRemovingWork(store, 'a'));
  Object.defineProperty(globalThis, 'caches', {
    value: memoryCaches(),
    configurable: true,
  });
  const removeItem = t.mock.method(page.localStorage, 'removeItem', () => {
    throw new Error('Refused.');
  });
  page.localStorage.setItem('notesapp.workspaces:a', '[]');
  await assert.rejects(signOutRemovingWork(store, 'a'));
  removeItem.mock.restore();
  await signOutRemovingWork(store, 'a');
  assert.deepEqual(keys(), []);
  assert.equal(cleared.mock.callCount(), 4);
});

await test('a new try after a refusal removes the data and leaves the sessions as they are', async (t) => {
  const sent = t.mock.method(globalThis, 'fetch', () =>
    Promise.reject(new TypeError()),
  );
  const cleared = t.mock.fn<() => Promise<void>>(() =>
    Promise.reject(new Error('Refused.')),
  );
  const store = { clearPrivateData: cleared };
  page.localStorage.clear();
  await assert.rejects(signOutRemovingWork(store, 'a'));
  assert.equal(refusedRemoval(), 'a');
  sessionEnded();
  const requests = sent.mock.callCount();
  await assert.rejects(removeWorkAgain(null, 'a'));
  await assert.rejects(removeWorkAgain(store, 'a'));
  assert.equal(refusedRemoval(), 'a');
  cleared.mock.mockImplementation(() => Promise.resolve());
  await removeWorkAgain(store, 'a');
  assert.equal(refusedRemoval(), null);
  assert.equal(page.localStorage.getItem('notesapp.open-account'), 'none');
  assert.equal(sent.mock.callCount(), requests);
});

for (const isStorageFull of [false, true])
  await test(`a new try keeps the new words of an account that is open again, ${isStorageFull ? 'also with a full storage' : 'with a record'}`, async (t) => {
    t.mock.method(globalThis, 'fetch', () => Promise.reject(new TypeError()));
    const cleared = t.mock.fn<() => Promise<void>>(() =>
      Promise.reject(new Error('Refused.')),
    );
    const store = { clearPrivateData: cleared };
    page.localStorage.clear();
    sessionEnded();
    openAccount(accountOf('a'));
    const setItem = page.localStorage.setItem.bind(page.localStorage);
    const full = t.mock.method(
      page.localStorage,
      'setItem',
      (key: string, value: string) => {
        if (isStorageFull && key === 'notesapp.removed-work' && value === 'a')
          throw new Error('Full.');
        setItem(key, value);
      },
    );
    await assert.rejects(signOutRemovingWork(store, 'a'));
    assert.equal(refusedRemoval(), 'a');
    full.mock.restore();
    cleared.mock.mockImplementation(() => Promise.resolve());
    // Another tab signs in, and this page did not hear it yet.
    page.localStorage.setItem('notesapp.open-account', 'a');
    page.localStorage.setItem('notesapp.favourites:a:one', waits);
    await removeWorkAgain(store, 'a');
    assert.equal(refusedRemoval(), null);
    assert.equal(cleared.mock.callCount(), 1);
    assert.deepEqual(keys(), ['notesapp.favourites:a:one']);
  });

for (const [name, signOut, left] of [
  ['removes', () => signOutRemovingWork(null, 'a'), 0],
  ['keeps', () => signOutKeepingWork(null), 2],
] as const)
  await test(`a sign-out stops the images on their way and ${name} their files`, async (t) => {
    const caches = memoryCaches();
    Object.defineProperty(globalThis, 'caches', {
      value: caches,
      configurable: true,
    });
    t.after(() => Reflect.deleteProperty(globalThis, 'caches'));
    t.mock.method(globalThis, 'fetch', () => Promise.reject(new TypeError()));
    const file = new File(['image'], 'photo.png', { type: 'image/png' });
    const note = { workspaceId: 'one', fileId: 'note' };
    for (const accountId of ['a', 'b'])
      await keepImage(
        caches,
        {
          ...note,
          id: `earlier-${accountId}`,
          accountId,
          noteName: 'Plan',
          fileName: file.name,
          order: 1,
          place: null,
        },
        file,
      );
    let isStopped = false;
    const source = {
      upload: (_note: unknown, _file: unknown, signal: AbortSignal) =>
        new Promise<never>((_, reject) => {
          signal.addEventListener('abort', () => {
            isStopped = true;
            reject(signal.reason);
          });
        }),
      write: () => Promise.reject(new Error('Nothing went up.')),
    };
    const place = { place: null, replaces: 0 };
    imageQueue.add(
      source,
      { ...note, accountId: 'a', name: 'Plan' },
      [file],
      place,
    );
    await new Promise((resolve) => setImmediate(resolve));
    await signOut();
    assert.ok(isStopped);
    assert.deepEqual(imageQueue.state().images, []);
    assert.equal((await keptImagesOf(caches, 'a')).length, left);
    assert.equal((await keptImagesOf(caches, 'b')).length, 1);
  });
