import assert from 'node:assert/strict';
import test from 'node:test';
import {
  accountCacheName,
  accountRecord,
  sharedCacheName,
} from './app-entries.ts';
import {
  accountOfDevice,
  countSharedItems,
  type ItemCaches,
  keepSharedItem,
  maxSharedBytes,
  maxSharedFiles,
  maxSharedItems,
  maxSharedTextLength,
  readSharedItems,
  removeSharedItem,
  removeSharedItemsOf,
  savingSharedItem,
  sharedItemOfForm,
  updateSharedItem,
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
const refusal = (reason: string) => ({
  name: 'SharedItemRefusedError',
  reason,
});

await test('a form gives its fields and its files, and an empty one gives nothing', () => {
  const form = new FormData();
  assert.equal(sharedItemOfForm(form), null);
  form.set('title', ' A ');
  form.set('text', 'words\n');
  form.append('files', new File(['x'], 'a.png'));
  form.append('files', new File([], 'empty.png'));
  const item = sharedItemOfForm(form);
  assert.equal(item?.title, 'A');
  assert.equal(item?.text, 'words\n');
  assert.deepEqual(
    item?.files.map((file) => file.name),
    ['a.png'],
  );
});

await test('an item comes back with its files and leaves no trace when it goes', async () => {
  const caches = memoryCaches();
  const file = new File(['bytes'], 'a b.png', { type: 'image/png' });
  const content = { ...words('one'), files: [file] };
  const id = await keepSharedItem(caches, content, 'ann', 1, 'a');
  const { item, count } = await readSharedItems(caches, 'ann');
  assert.equal(count, 1);
  assert.equal(item?.title, 'one');
  assert.equal(item?.files[0]?.name, 'a b.png');
  assert.equal(item?.files[0]?.type, 'image/png');
  assert.equal(await item?.files[0]?.text(), 'bytes');
  await removeSharedItem(caches, id);
  assert.equal(await caches.has(sharedCacheName), false);
  assert.deepEqual(await readSharedItems(caches, 'ann'), {
    item: null,
    count: 0,
  });
});

await test('a new item never removes one that waits', async () => {
  const caches = memoryCaches();
  for (let at = 0; at < maxSharedItems; at += 1)
    await keepSharedItem(caches, words(String(at)), 'ann', at, 'x');
  await assert.rejects(
    keepSharedItem(caches, words('late'), 'ann', 99, 'x'),
    refusal('full'),
  );
  const { item, count } = await readSharedItems(caches, 'ann');
  assert.equal(item?.title, String(maxSharedItems - 1));
  assert.equal(count, maxSharedItems);
  // The items of one account take no room of another one.
  await keepSharedItem(caches, words('ben'), 'ben', 100, 'x');
});

await test('an item over a limit is refused whole, with its reason', async () => {
  const caches = memoryCaches();
  const long = { ...words('long'), text: 'x'.repeat(maxSharedTextLength + 1) };
  const many = Array.from(
    { length: maxSharedFiles + 1 },
    (_, index) => new File(['x'], `${String(index)}.png`),
  );
  const half = new File([new Uint8Array(maxSharedBytes / 2)], 'half.png');
  const keep = (content: Parameters<typeof keepSharedItem>[1], at: number) =>
    keepSharedItem(caches, content, 'ann', at, 'x');
  await assert.rejects(keep(long, 1), refusal('text'));
  await assert.rejects(
    keep({ ...words(''), files: many }, 2),
    refusal('files'),
  );
  await assert.rejects(
    keep({ ...words(''), files: [half, half] }, 3),
    refusal('size'),
  );
  assert.equal(await caches.has(sharedCacheName), false);
  await keep({ ...words(''), files: [half] }, 4);
  await assert.rejects(
    keep({ ...words(''), files: [half] }, 5),
    refusal('space'),
  );
  assert.equal(await countSharedItems(caches, 'ann'), 1);
});

await test('an item that does not fit on the device leaves no part', async () => {
  const caches = memoryCaches((path) => path.endsWith('/1'));
  const files = [new File(['a'], 'a.png'), new File(['b'], 'b.png')];
  await assert.rejects(
    keepSharedItem(caches, { ...words('two'), files }, 'ann', 1, 'a'),
  );
  const cache = await caches.open(sharedCacheName);
  assert.equal((await cache.keys()).length, 0);
});

await test('an account sees its own items and the ones of nobody', async () => {
  const caches = memoryCaches();
  await keepSharedItem(caches, words('ann'), 'ann', 1, 'a');
  const loose = await keepSharedItem(caches, words('loose'), null, 2, 'b');
  assert.equal(await countSharedItems(caches, 'ann'), 2);
  assert.equal(await countSharedItems(caches, 'ben'), 1);
  assert.equal((await readSharedItems(caches, 'ben')).item?.owner, null);
  await updateSharedItem(caches, loose, { owner: 'ben' });
  assert.equal(await countSharedItems(caches, 'ann'), 1);
  await removeSharedItemsOf(caches, 'ann');
  assert.equal(await countSharedItems(caches, 'ann'), 0);
  assert.equal((await readSharedItems(caches, 'ben')).item?.title, 'loose');
});

await test('the own items of an account come before an item of nobody', async () => {
  const caches = memoryCaches();
  await keepSharedItem(caches, words('own'), 'ann', 1, 'a');
  await keepSharedItem(caches, words('loose'), null, 2, 'b');
  const { item, count } = await readSharedItems(caches, 'ann');
  assert.equal(item?.title, 'own');
  assert.equal(count, 2);
});

await test('the item that the page names comes first, when the account sees it', async () => {
  const caches = memoryCaches();
  await keepSharedItem(caches, words('own'), 'ann', 1, 'a');
  const loose = await keepSharedItem(caches, words('loose'), null, 2, 'b');
  const ben = await keepSharedItem(caches, words('ben'), 'ben', 3, 'c');
  const title = async (wanted: string) =>
    (await readSharedItems(caches, 'ann', wanted)).item?.title;
  assert.equal(await title(loose), 'loose');
  assert.equal(await title(ben), 'own');
});

await test('an item whose record does not read stays', async () => {
  const caches = memoryCaches();
  const id = await keepSharedItem(caches, words('kept'), 'ann', 1, 'a');
  const cache = await caches.open(sharedCacheName);
  const address = `/shared-items/${id}`;
  const record = await cache.match(address);
  assert.ok(record);
  await cache.put(address, new Response('{'));
  await keepSharedItem(caches, words('next'), 'ann', 2, 'b');
  await cache.put(address, record);
  assert.equal(await countSharedItems(caches, 'ann'), 2);
});

await test('the files of an arrival that stopped leave with the next change', async () => {
  const caches = memoryCaches();
  const stop = async () => {
    const cache = await caches.open(sharedCacheName);
    await cache.put('/shared-items/000000000000001-x/0', new Response('part'));
  };
  await stop();
  const id = await keepSharedItem(caches, words('next'), 'ann', 2, 'a');
  const cache = await caches.open(sharedCacheName);
  assert.equal((await cache.keys()).length, 1);
  await stop();
  await removeSharedItem(caches, id);
  assert.equal(await caches.has(sharedCacheName), false);
});

await test('the worker reads the account that the page keeps', async () => {
  const caches = memoryCaches();
  assert.equal(await accountOfDevice(caches), null);
  const cache = await caches.open(accountCacheName);
  await cache.put(accountRecord, new Response('ann'));
  assert.equal(await accountOfDevice(caches), 'ann');
  await cache.put(accountRecord, new Response(''));
  assert.equal(await accountOfDevice(caches), null);
});

await test('one save of an item runs at a time, and none after it is gone', async () => {
  const caches = memoryCaches();
  const id = await keepSharedItem(caches, words('one'), 'ann', 1, 'a');
  let second = '';
  const first = await savingSharedItem(caches, id, async () => {
    second = await savingSharedItem(caches, id, () => Promise.reject());
    await removeSharedItem(caches, id);
  });
  assert.equal(first, 'ran');
  assert.equal(second, 'busy');
  assert.equal(
    await savingSharedItem(caches, id, () => Promise.reject()),
    'gone',
  );
});

await test('an item that arrives while the last one goes stays', async () => {
  const caches = memoryCaches();
  const id = await keepSharedItem(caches, words('old'), 'ann', 1, 'a');
  await Promise.all([
    removeSharedItem(caches, id),
    keepSharedItem(caches, words('new'), 'ann', 2, 'b'),
  ]);
  assert.equal((await readSharedItems(caches, 'ann')).item?.title, 'new');
});

await test('the typed words stay with their item until it goes', async () => {
  const caches = memoryCaches();
  const id = await keepSharedItem(caches, words('one'), 'ann', 1, 'a');
  const edit = { saved: 0, name: 'Mine', text: 'typed' };
  await updateSharedItem(caches, id, { edit });
  const { item } = await readSharedItems(caches, 'ann');
  assert.deepEqual(item?.edit, edit);
  assert.equal(item.title, 'one');
  await removeSharedItem(caches, id);
  await updateSharedItem(caches, id, { edit });
  assert.equal((await readSharedItems(caches, 'ann')).count, 0);
});
