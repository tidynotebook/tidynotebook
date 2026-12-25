/**
 * The images that are not in their notes yet, for a page that ends first.
 *
 * A phone can end the application while a large photo goes up. The next start
 * then names the file and its note. An image stays here only until it is in
 * its note or the person dismisses it.
 */
import { imageCacheName } from '../pwa/app-entries.ts';

export type KeptImage = {
  readonly id: string;
  readonly accountId: string;
  readonly workspaceId: string;
  readonly fileId: string;
  readonly noteName: string;
  readonly fileName: string;
  /** The place in the note, as `placeAt` of the note document answers it. */
  readonly place: readonly number[] | null;
};

export type ImageCaches = Pick<CacheStorage, 'has' | 'delete'> & {
  open(name: string): Promise<Pick<Cache, 'put' | 'match' | 'delete' | 'keys'>>;
};

const addressOf = (id: string): string => `/kept-images/${id}`;
const recordHeader = 'x-kept-image';

export async function keepImage(
  caches: ImageCaches,
  image: KeptImage,
  file: File,
): Promise<void> {
  const cache = await caches.open(imageCacheName);
  const record = encodeURIComponent(JSON.stringify(image));
  await cache.put(
    addressOf(image.id),
    new Response(file, {
      headers: { 'content-type': file.type, [recordHeader]: record },
    }),
  );
}

function readRecord(response: Response): KeptImage | null {
  try {
    const value: unknown = JSON.parse(
      decodeURIComponent(response.headers.get(recordHeader) ?? ''),
    );
    if (value === null || typeof value !== 'object') return null;
    const text = (name: string): string => {
      const found: unknown = Reflect.get(value, name);
      if (typeof found !== 'string') throw new Error('Not a kept image.');
      return found;
    };
    const place: unknown = Reflect.get(value, 'place');
    return {
      id: text('id'),
      accountId: text('accountId'),
      workspaceId: text('workspaceId'),
      fileId: text('fileId'),
      noteName: text('noteName'),
      fileName: text('fileName'),
      place: Array.isArray(place) ? place.map(Number) : null,
    };
  } catch {
    return null;
  }
}

export type KeptFile = { readonly image: KeptImage; readonly file: File };

/** The kept images of one account. */
export async function keptImagesOf(
  caches: ImageCaches,
  accountId: string,
): Promise<readonly KeptFile[]> {
  if (!(await caches.has(imageCacheName))) return [];
  const cache = await caches.open(imageCacheName);
  const found: KeptFile[] = [];
  for (const request of await cache.keys()) {
    const response = await cache.match(request);
    const image = response === undefined ? null : readRecord(response);
    if (response === undefined || image?.accountId !== accountId) continue;
    const type = response.headers.get('content-type') ?? '';
    const file = new File([await response.blob()], image.fileName, { type });
    found.push({ image, file });
  }
  return found;
}

export async function dropKeptImage(
  caches: ImageCaches,
  id: string,
): Promise<void> {
  if (!(await caches.has(imageCacheName))) return;
  const cache = await caches.open(imageCacheName);
  await cache.delete(addressOf(id));
}

export async function dropKeptImagesOf(
  caches: ImageCaches,
  accountId: string,
): Promise<void> {
  for (const { image } of await keptImagesOf(caches, accountId))
    await dropKeptImage(caches, image.id);
}
