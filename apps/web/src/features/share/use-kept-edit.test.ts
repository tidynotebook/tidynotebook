import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { Window } from 'happy-dom';
import { act, createElement } from 'react';
import {
  keepSharedItem,
  readSharedItems,
  removeSharedItem,
} from '../../pwa/shared-items.ts';
import { draftOf } from './shared-draft.ts';
import { useKeptEdit } from './use-kept-edit.ts';

/** The cache storage of the page, in memory. */
function memoryCaches() {
  const stores = new Map<string, Map<string, Response>>();
  const urlOf = (path: string) => new URL(path, 'https://notes.example').href;
  return {
    has: (name: string) => Promise.resolve(stores.has(name)),
    delete: (name: string) => Promise.resolve(stores.delete(name)),
    open: (name: string) => {
      const entries = stores.get(name) ?? new Map<string, Response>();
      stores.set(name, entries);
      return Promise.resolve({
        keys: () =>
          Promise.resolve([...entries.keys()].map((url) => new Request(url))),
        match: (path: string) =>
          Promise.resolve(entries.get(urlOf(path))?.clone()),
        put: (path: string, response: Response) => {
          entries.set(urlOf(path), response);
          return Promise.resolve();
        },
        delete: (request: Request) =>
          Promise.resolve(entries.delete(request.url)),
      });
    },
  };
}

const page = new Window({ url: 'https://notes.example/' });
Object.defineProperty(page, 'caches', { value: memoryCaches() });
for (const [name, value] of Object.entries({
  window: page,
  document: page.document,
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, name, { value, configurable: true });
const { createRoot } = await import('react-dom/client');

/** The share page with one item, whose timers do not run. */
async function openItem(t: TestContext) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { caches } = globalThis.window;
  const content = { title: 'Sent', text: 'words', url: '', files: [] };
  const id = await keepSharedItem(caches, content, 'ann', 1, 'a');
  t.after(() => removeSharedItem(caches, id));
  const stored = async () => (await readSharedItems(caches, 'ann')).item;
  const item = await stored();
  assert.ok(item);
  const draft = await draftOf(item);
  function Form({ text }: { readonly text: string }): null {
    useKeptEdit(draft, 'Sent', text);
    return null;
  }
  // @ts-expect-error The document of the test is no document of the browser.
  const root = createRoot(page.document.createElement('div'));
  const type = (text: string) =>
    act(async () => root.render(createElement(Form, { text })));
  await type(draft.first.text);
  return { id, stored, type, leave: () => act(async () => root.unmount()) };
}

await test('the last words stay when the page closes directly after the key', async (t) => {
  const { stored, type, leave } = await openItem(t);
  await type('words o');
  await type('words of mine');
  assert.equal((await stored())?.edit, null);
  await leave();
  assert.equal((await stored())?.edit?.text, 'words of mine');
});

await test('a page that closes with no change writes nothing', async (t) => {
  const { stored, leave } = await openItem(t);
  await leave();
  assert.equal((await stored())?.edit, null);
});

await test('an item that went does not come back with the last words', async (t) => {
  const { id, stored, type, leave } = await openItem(t);
  await type('words of mine');
  await removeSharedItem(globalThis.window.caches, id);
  await leave();
  assert.equal(await stored(), null);
});
