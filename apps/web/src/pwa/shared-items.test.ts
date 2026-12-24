import assert from 'node:assert/strict';
import test from 'node:test';
import { sharedCacheName } from './app-entries.ts';
import {
  type ItemCaches,
  keepSharedItem,
  maxSharedFiles,
  maxSharedItems,
  readSharedItems,
  removeSharedItem,
  sharedItemOfForm,
} from './shared-items.ts';

/** The parts of the cache storage that the items use, in memory. */
function memoryCaches(
  refusePut: (path: string) => boolean = () => false,
): ItemCaches {
  const stores = new Map<string, Map<string, Response>>();
  const origin = 'https://notes.example';
  const cacheOf = (entries: Map<string, Response>) => ({
    keys: () =>
      Promise.resolve([...entries.keys()].map((url) => new Request(url))),
    match: (path: string) =>
      Promise.resolve(entries.get(origin + path)?.clone()),
    put: (path: string, response: Response) => {
      if (refusePut(path)) return Promise.reject(new Error('full'));
      entries.set(origin + path, response);
      return Promise.resolve();
    },
    delete: (request: Request) => Promise.resolve(entries.delete(request.url)),
  });
  return {
    has: (name: string) => Promise.resolve(stores.has(name)),
    delete: (name: string) => Promise.resolve(stores.delete(name)),
    open: (name: string) => {
      const entries = stores.get(name) ?? new Map<string, Response>();
      stores.set(name, entries);
      return Promise.resolve(cacheOf(entries));
    },
  };
}

const words = (title: string) => ({ title, text: 'text', url: '', files: [] });

await test('a form gives its fields and its files, and an empty one gives nothing', () => {
  const form = new FormData();
  assert.equal(sharedItemOfForm(form), null);
  form.set('title', ' A ');
  form.set('text', 'words\n');
  for (let index = 0; index <= maxSharedFiles; index += 1)
    form.append('files', new File(['x'], `${String(index)}.png`));
  form.append('files', new File([], 'empty.png'));
  const item = sharedItemOfForm(form);
  assert.equal(item?.title, 'A');
  assert.equal(item?.text, 'words\n');
  assert.equal(item?.files.length, maxSharedFiles);
});

await test('an item comes back with its files and leaves no trace when it goes', async () => {
  const caches = memoryCaches();
  const file = new File(['bytes'], 'a b.png', { type: 'image/png' });
  const id = await keepSharedItem(
    caches,
    { ...words('one'), files: [file] },
    1,
    'a',
  );
  const { item, count } = await readSharedItems(caches);
  assert.equal(count, 1);
  assert.equal(item?.title, 'one');
  assert.equal(item?.files[0]?.name, 'a b.png');
  assert.equal(item?.files[0]?.type, 'image/png');
  assert.equal(await item?.files[0]?.text(), 'bytes');
  await removeSharedItem(caches, id);
  assert.equal(await caches.has(sharedCacheName), false);
  assert.deepEqual(await readSharedItems(caches), { item: null, count: 0 });
});

await test('the newest item shows first, and the count of items is bounded', async () => {
  const caches = memoryCaches();
  for (let at = 0; at < maxSharedItems + 3; at += 1)
    await keepSharedItem(caches, words(String(at)), at, 'x');
  const { item, count } = await readSharedItems(caches);
  assert.equal(item?.title, String(maxSharedItems + 2));
  assert.equal(count, maxSharedItems);
});

await test('an item that does not fit is refused whole', async () => {
  const caches = memoryCaches((path) => path.endsWith('/1'));
  const files = [new File(['a'], 'a.png'), new File(['b'], 'b.png')];
  await assert.rejects(
    keepSharedItem(caches, { ...words('two'), files }, 1, 'a'),
  );
  const cache = await caches.open(sharedCacheName);
  assert.equal((await cache.keys()).length, 0);
});
