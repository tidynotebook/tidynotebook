/**
 * What another app shared to this one, until the person saves it.
 *
 * The browser sends a share as a form to the address of the share target. The
 * worker answers it on the device, so the shared words and pictures never
 * travel as a request and a share works offline. It keeps the item in a cache
 * of its own and opens the page of `features/share`, which reads the newest
 * item here and removes it only after the item is in a note or a to-do.
 *
 * Any page on the web can send a form to that address. An item is therefore
 * only an offer: nothing here writes to a workspace, and the count of the items
 * and of their files stays bounded.
 */

import { sharedCacheName, shareFields } from './app-entries.ts';

export const maxSharedItems = 20;
export const maxSharedFiles = 50;
const maxSharedTextLength = 1_000_000;

export type SharedItem = {
  readonly id: string;
  readonly title: string;
  readonly text: string;
  readonly url: string;
  readonly files: readonly File[];
};

/** The parts of the cache storage that the items use. */
type ItemCache = Pick<Cache, 'keys'> & {
  match(path: string): Promise<Response | undefined>;
  put(path: string, response: Response): Promise<void>;
  delete(request: Request): Promise<boolean>;
};
export type ItemCaches = Pick<CacheStorage, 'has' | 'delete'> & {
  open(name: string): Promise<ItemCache>;
};

type StoredFile = { readonly name: string; readonly type: string };

type StoredItem = Omit<SharedItem, 'id' | 'files'> & {
  readonly files: readonly StoredFile[];
};

const itemPrefix = '/shared-items/';

function itemAddress(id: string): string {
  return `${itemPrefix}${id}`;
}

function fileAddress(id: string, index: number): string {
  return `${itemAddress(id)}/${String(index)}`;
}

function textField(form: FormData, name: string): string {
  const value = form.get(name);
  return typeof value === 'string' ? value.slice(0, maxSharedTextLength) : '';
}

/** The item of one submitted form, or `null` for a form with no content. */
export function sharedItemOfForm(
  form: FormData,
): Omit<SharedItem, 'id'> | null {
  const item = {
    title: textField(form, shareFields.title).trim(),
    text: textField(form, shareFields.text),
    url: textField(form, shareFields.url).trim(),
    files: form
      .getAll(shareFields.files)
      .filter((entry): entry is File => entry instanceof File && entry.size > 0)
      .slice(0, maxSharedFiles),
  };
  return item.title === '' &&
    item.text.trim() === '' &&
    item.url === '' &&
    item.files.length === 0
    ? null
    : item;
}

function text(record: object, name: string): string {
  const value: unknown = Reflect.get(record, name);
  return typeof value === 'string' ? value : '';
}

function parseStored(value: unknown): StoredItem | null {
  if (value === null || typeof value !== 'object') return null;
  const files: unknown = Reflect.get(value, 'files');
  if (!Array.isArray(files)) return null;
  return {
    title: text(value, 'title'),
    text: text(value, 'text'),
    url: text(value, 'url'),
    files: files.map((file: unknown) => {
      const record = file !== null && typeof file === 'object' ? file : {};
      return { name: text(record, 'name'), type: text(record, 'type') };
    }),
  };
}

/** The identifiers of the items, the oldest first. */
async function itemIds(cache: ItemCache): Promise<readonly string[]> {
  const ids = new Set<string>();
  for (const request of await cache.keys()) {
    const at = request.url.indexOf(itemPrefix);
    const id = request.url.slice(at + itemPrefix.length).split('/')[0];
    if (at !== -1 && id) ids.add(id);
  }
  return [...ids].sort();
}

async function removeItem(cache: ItemCache, id: string): Promise<void> {
  const address = itemAddress(id);
  for (const request of await cache.keys())
    if (request.url.endsWith(address) || request.url.includes(`${address}/`))
      await cache.delete(request);
}

/**
 * Keeps one item. Its record goes in last, so an item whose files did not all
 * arrive is not an item.
 */
export async function keepSharedItem(
  caches: ItemCaches,
  item: Omit<SharedItem, 'id'>,
  now: number,
  unique: string,
): Promise<string> {
  const cache = await caches.open(sharedCacheName);
  const id = `${String(now).padStart(15, '0')}-${unique}`;
  try {
    for (const [index, file] of item.files.entries())
      await cache.put(fileAddress(id, index), new Response(file));
    const stored: StoredItem = {
      title: item.title,
      text: item.text,
      url: item.url,
      files: item.files.map(({ name, type }) => ({ name, type })),
    };
    await cache.put(itemAddress(id), new Response(JSON.stringify(stored)));
  } catch (error) {
    await removeItem(cache, id);
    throw error;
  }
  const ids = await itemIds(cache);
  for (const old of ids.slice(0, Math.max(0, ids.length - maxSharedItems)))
    await removeItem(cache, old);
  return id;
}

/** The newest item that waits, and how many wait. */
export async function readSharedItems(
  caches: ItemCaches,
): Promise<{ readonly item: SharedItem | null; readonly count: number }> {
  if (!(await caches.has(sharedCacheName))) return { item: null, count: 0 };
  const cache = await caches.open(sharedCacheName);
  const ids = [...(await itemIds(cache))].reverse();
  for (const [index, id] of ids.entries()) {
    const found = await cache.match(itemAddress(id));
    const stored =
      found === undefined
        ? null
        : parseStored(await found.json().catch(() => null));
    // The worker can still write the files of an item with no record.
    if (stored === null) continue;
    const files: File[] = [];
    for (const [position, { name, type }] of stored.files.entries()) {
      const body = await cache.match(fileAddress(id, position));
      if (body !== undefined)
        files.push(new File([await body.blob()], name, { type }));
    }
    return { item: { ...stored, id, files }, count: ids.length - index };
  }
  return { item: null, count: 0 };
}

/** Removes one item, and the cache with the last one. */
export async function removeSharedItem(
  caches: ItemCaches,
  id: string,
): Promise<void> {
  const cache = await caches.open(sharedCacheName);
  await removeItem(cache, id);
  if ((await cache.keys()).length === 0) await caches.delete(sharedCacheName);
}
