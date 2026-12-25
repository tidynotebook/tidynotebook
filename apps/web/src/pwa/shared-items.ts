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
 * only an offer: nothing here writes to a workspace, and an item over a limit
 * is refused with its reason. An item that waits is never removed to make room.
 *
 * Each item belongs to the account of its arrival, and no other account reads
 * it. An item that came with nobody signed in belongs to nobody, and the page
 * asks before it shows one.
 */

import {
  accountCacheName,
  accountRecord,
  sharedCacheName,
  shareFields,
} from './app-entries.ts';

export const maxSharedItems = 20;
export const maxSharedFiles = 50;
export const maxSharedTextLength = 1_000_000;
/** The bytes of all items of one account together. */
export const maxSharedBytes = 100 * 1024 * 1024;

/** Why an item was not kept. The address of the page names it. */
export type SharedItemRefusal = 'text' | 'files' | 'size' | 'full' | 'space';

export class SharedItemRefusedError extends Error {
  readonly reason: SharedItemRefusal;

  constructor(reason: SharedItemRefusal) {
    super(`The shared item was refused: ${reason}.`);
    this.name = 'SharedItemRefusedError';
    this.reason = reason;
  }
}

/** The reason that the address and the page name for a failed arrival. */
export function arrivalFailure(error: unknown): string {
  return error instanceof SharedItemRefusedError ? error.reason : '1';
}

export type SharedContent = {
  readonly title: string;
  readonly text: string;
  readonly url: string;
  readonly files: readonly File[];
};

/** The name and the words that the person typed on the page of an item. */
export type SharedEdit = {
  /** The part of the item that they are for, as `saved` counts. */
  readonly saved: number;
  readonly name: string;
  readonly text: string;
};

export type SharedItem = SharedContent & {
  readonly id: string;
  /** The account of the arrival, or `null` when nobody was signed in. */
  readonly owner: string | null;
  /** How many notes of the item exist already, after a save that stopped. */
  readonly saved: number;
  readonly edit: SharedEdit | null;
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
  readonly bytes: number;
};

const itemPrefix = '/shared-items/';

function itemAddress(id: string): string {
  return `${itemPrefix}${id}`;
}

function fileAddress(id: string, index: number): string {
  return `${itemAddress(id)}/${String(index)}`;
}

/** One change at a time, in the worker and in every tab. */
function changing<T>(work: () => Promise<T>): Promise<T> {
  return navigator.locks.request(sharedCacheName, work);
}

function textField(form: FormData, name: string): string {
  const value = form.get(name);
  return typeof value === 'string' ? value : '';
}

/** The item of one submitted form, or `null` for a form with no content. */
export function sharedItemOfForm(form: FormData): SharedContent | null {
  const item = {
    title: textField(form, shareFields.title).trim(),
    text: textField(form, shareFields.text),
    url: textField(form, shareFields.url).trim(),
    files: form
      .getAll(shareFields.files)
      .filter(
        (entry): entry is File => entry instanceof File && entry.size > 0,
      ),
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

function count(record: object, name: string): number {
  const value: unknown = Reflect.get(record, name);
  return typeof value === 'number' ? value : 0;
}

function parseEdit(value: unknown): SharedEdit | null {
  if (value === null || typeof value !== 'object') return null;
  return {
    saved: count(value, 'saved'),
    name: text(value, 'name'),
    text: text(value, 'text'),
  };
}

function parseStored(value: unknown): StoredItem | null {
  if (value === null || typeof value !== 'object') return null;
  const files: unknown = Reflect.get(value, 'files');
  if (!Array.isArray(files)) return null;
  return {
    title: text(value, 'title'),
    text: text(value, 'text'),
    url: text(value, 'url'),
    owner: text(value, 'owner') || null,
    saved: count(value, 'saved'),
    edit: parseEdit(Reflect.get(value, 'edit')),
    bytes: count(value, 'bytes'),
    files: files.map((file: unknown) => {
      const record = file !== null && typeof file === 'object' ? file : {};
      return { name: text(record, 'name'), type: text(record, 'type') };
    }),
  };
}

async function readRecord(
  cache: ItemCache,
  id: string,
): Promise<StoredItem | null> {
  const found = await cache.match(itemAddress(id));
  return found === undefined
    ? null
    : parseStored(await found.json().catch(() => null));
}

function writeRecord(
  cache: ItemCache,
  id: string,
  stored: StoredItem,
): Promise<void> {
  return cache.put(itemAddress(id), new Response(JSON.stringify(stored)));
}

/** The items in the cache, the newest first. One can have no record. */
async function storedIds(cache: ItemCache): Promise<readonly string[]> {
  const ids = new Set<string>();
  for (const request of await cache.keys()) {
    const at = request.url.indexOf(itemPrefix);
    const id = request.url.slice(at + itemPrefix.length).split('/')[0];
    if (at !== -1 && id) ids.add(id);
  }
  return [...ids].sort().reverse();
}

/** The complete items, the newest first. */
async function readRecords(
  cache: ItemCache,
): Promise<readonly (StoredItem & { readonly id: string })[]> {
  const records: (StoredItem & { readonly id: string })[] = [];
  for (const id of await storedIds(cache)) {
    // The worker can still write the files of an item with no record.
    const stored = await readRecord(cache, id);
    if (stored !== null) records.push({ ...stored, id });
  }
  return records;
}

async function removeItem(cache: ItemCache, id: string): Promise<void> {
  const address = itemAddress(id);
  for (const request of await cache.keys())
    if (request.url.endsWith(address) || request.url.includes(`${address}/`))
      await cache.delete(request);
}

/**
 * Removes the files of an arrival that stopped before its record. It runs only
 * inside `changing`, where no other arrival writes.
 */
async function removeRemains(cache: ItemCache): Promise<void> {
  for (const id of await storedIds(cache))
    // A record that this read cannot parse is still a record.
    if ((await cache.match(itemAddress(id))) === undefined)
      await removeItem(cache, id);
}

/** The account that was signed in last on this device, for the worker. */
export async function accountOfDevice(
  caches: ItemCaches,
): Promise<string | null> {
  if (!(await caches.has(accountCacheName))) return null;
  const cache = await caches.open(accountCacheName);
  return (await (await cache.match(accountRecord))?.text()) || null;
}

/**
 * Keeps one item. Its record goes in last, so an item whose files did not all
 * arrive is not an item. An item over a limit is refused whole, because a part
 * of it would look like all of it.
 */
export async function keepSharedItem(
  caches: ItemCaches,
  item: SharedContent,
  owner: string | null,
  now: number,
  unique: string,
): Promise<string> {
  const words = [item.title, item.text, item.url];
  if (words.some((word) => word.length > maxSharedTextLength))
    throw new SharedItemRefusedError('text');
  if (item.files.length > maxSharedFiles)
    throw new SharedItemRefusedError('files');
  const bytes = [...words.map((word) => new Blob([word])), ...item.files]
    .map((part) => part.size)
    .reduce((sum, size) => sum + size, 0);
  if (bytes > maxSharedBytes) throw new SharedItemRefusedError('size');
  return changing(async () => {
    const cache = await caches.open(sharedCacheName);
    await removeRemains(cache);
    const others = (await readRecords(cache)).filter(
      (other) => other.owner === owner,
    );
    if (others.length >= maxSharedItems)
      throw new SharedItemRefusedError('full');
    if (
      others.reduce((sum, other) => sum + other.bytes, bytes) > maxSharedBytes
    )
      throw new SharedItemRefusedError('space');
    const id = `${String(now).padStart(15, '0')}-${unique}`;
    try {
      for (const [index, file] of item.files.entries())
        await cache.put(fileAddress(id, index), new Response(file));
      await writeRecord(cache, id, {
        title: item.title,
        text: item.text,
        url: item.url,
        owner,
        saved: 0,
        edit: null,
        bytes,
        files: item.files.map(({ name, type }) => ({ name, type })),
      });
    } catch (error) {
      await removeItem(cache, id);
      throw error;
    }
    return id;
  });
}

/** The records that an account can see: its own, then the ones of nobody. */
async function recordsFor(
  caches: ItemCaches,
  accountId: string,
): Promise<Awaited<ReturnType<typeof readRecords>>> {
  if (!(await caches.has(sharedCacheName))) return [];
  const records = await readRecords(await caches.open(sharedCacheName));
  return [accountId, null].flatMap((wanted) =>
    records.filter(({ owner }) => owner === wanted),
  );
}

/** How many items wait for an account, the ones of nobody among them. */
export async function countSharedItems(
  caches: ItemCaches,
  accountId: string,
): Promise<number> {
  return (await recordsFor(caches, accountId)).length;
}

/** Whether an item waits for an account in the storage of this page. */
export async function sharedItemWaits(accountId: string): Promise<boolean> {
  try {
    return (await countSharedItems(globalThis.caches, accountId)) > 0;
  } catch {
    // A page with no cache storage holds no item.
    return false;
  }
}

/**
 * The first item that waits for an account, and how many wait. The item with
 * the id `wanted` comes before the others when the account can see it.
 */
export async function readSharedItems(
  caches: ItemCaches,
  accountId: string,
  wanted: string | null = null,
): Promise<{ readonly item: SharedItem | null; readonly count: number }> {
  const records = await recordsFor(caches, accountId);
  const first = records.find(({ id }) => id === wanted) ?? records[0];
  if (first === undefined) return { item: null, count: 0 };
  const cache = await caches.open(sharedCacheName);
  const files: File[] = [];
  for (const [position, { name, type }] of first.files.entries()) {
    const body = await cache.match(fileAddress(first.id, position));
    if (body !== undefined)
      files.push(new File([await body.blob()], name, { type }));
  }
  return { item: { ...first, files }, count: records.length };
}

/** The time of the arrival of an item. */
export function arrivalOf(item: Pick<SharedItem, 'id'>): number {
  return Number(item.id.split('-')[0]);
}

/** Changes the record of one item. An item that is gone stays gone. */
export async function updateSharedItem(
  caches: ItemCaches,
  id: string,
  change: Partial<Pick<SharedItem, 'owner' | 'saved' | 'edit'>>,
): Promise<void> {
  await changing(async () => {
    if (!(await caches.has(sharedCacheName))) return;
    const cache = await caches.open(sharedCacheName);
    const stored = await readRecord(cache, id);
    if (stored !== null) await writeRecord(cache, id, { ...stored, ...change });
  });
}

/** Removes items, and the cache with the last one. */
async function removeItems(
  caches: ItemCaches,
  ids: (cache: ItemCache) => Promise<readonly string[]>,
): Promise<void> {
  await changing(async () => {
    if (!(await caches.has(sharedCacheName))) return;
    const cache = await caches.open(sharedCacheName);
    for (const id of await ids(cache)) await removeItem(cache, id);
    await removeRemains(cache);
    if ((await cache.keys()).length === 0) await caches.delete(sharedCacheName);
  });
}

export async function removeSharedItem(
  caches: ItemCaches,
  id: string,
): Promise<void> {
  await removeItems(caches, () => Promise.resolve([id]));
}

/** Removes every item that an account can see. */
export async function removeSharedItemsOf(
  caches: ItemCaches,
  accountId: string,
): Promise<void> {
  await removeItems(caches, async (cache) =>
    (await readRecords(cache)).flatMap(({ id, owner }) =>
      owner === accountId || owner === null ? [id] : [],
    ),
  );
}

/**
 * Runs the save of one item while no other tab saves it. The answer is `busy`
 * when another tab does, and `gone` when the item was saved or discarded.
 */
export async function savingSharedItem(
  caches: ItemCaches,
  id: string,
  save: () => Promise<void>,
): Promise<'ran' | 'busy' | 'gone'> {
  return navigator.locks.request(
    `${sharedCacheName}:${id}`,
    { ifAvailable: true },
    async (lock) => {
      if (lock === null) return 'busy';
      if (!(await caches.has(sharedCacheName))) return 'gone';
      const cache = await caches.open(sharedCacheName);
      if ((await readRecord(cache, id)) === null) return 'gone';
      await save();
      return 'ran';
    },
  );
}
