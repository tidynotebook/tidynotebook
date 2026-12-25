/**
 * The files of images that are not in their notes yet, for the next start.
 *
 * A page can end while an image is on its way up. The next start
 * then names the file and its note. An image stays here only until it is in
 * its note or the person dismisses it.
 */
import { imageCacheName } from '../pwa/app-entries.ts';

type ImagePlace = readonly number[] | null;

export type KeptImage = {
  readonly id: string;
  readonly accountId: string;
  readonly workspaceId: string;
  readonly fileId: string;
  readonly noteName: string;
  readonly fileName: string;
  /** Images with one place go in from the lowest to the highest. */
  readonly order: number;
  /** The place in the note, as `placeAt` of the note document answers it. */
  readonly place: ImagePlace;
};

export type ImageCaches = Pick<CacheStorage, 'has' | 'delete'> & {
  open(name: string): Promise<Pick<Cache, 'put' | 'match' | 'delete' | 'keys'>>;
};

const addressOf = (id: string): string => `/kept-images/${id}`;
/** A newer place has its own entry, so a move does not write the file again. */
const placeAddressOf = (id: string): string => `${addressOf(id)}/place`;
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

const placeOf = (value: unknown): ImagePlace =>
  Array.isArray(value) ? value.map(Number) : null;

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
    return {
      id: text('id'),
      accountId: text('accountId'),
      workspaceId: text('workspaceId'),
      fileId: text('fileId'),
      noteName: text('noteName'),
      fileName: text('fileName'),
      order: Number(Reflect.get(value, 'order')),
      place: placeOf(Reflect.get(value, 'place')),
    };
  } catch {
    return null;
  }
}

/** The kept images of one account, in their order. */
export async function keptImagesOf(
  caches: ImageCaches,
  accountId: string,
): Promise<readonly KeptImage[]> {
  if (!(await caches.has(imageCacheName))) return [];
  const cache = await caches.open(imageCacheName);
  const found: KeptImage[] = [];
  for (const request of await cache.keys()) {
    const response = await cache.match(request);
    const image = response === undefined ? null : readRecord(response);
    if (image?.accountId === accountId) found.push(image);
  }
  return found.sort((left, right) => left.order - right.order);
}

export type KeptFile = { readonly image: KeptImage; readonly file: File };

/** One kept image with its newest place, or `null` when it is gone. */
export async function readKeptImage(
  caches: ImageCaches,
  id: string,
): Promise<KeptFile | null> {
  if (!(await caches.has(imageCacheName))) return null;
  const cache = await caches.open(imageCacheName);
  const response = await cache.match(addressOf(id));
  const image = response === undefined ? null : readRecord(response);
  if (response === undefined || image === null) return null;
  const type = response.headers.get('content-type') ?? '';
  const file = new File([await response.blob()], image.fileName, { type });
  const moved = await cache.match(placeAddressOf(id));
  if (moved === undefined) return { image, file };
  const place: unknown = await moved.json();
  return { image: { ...image, place: placeOf(place) }, file };
}

/** Gives a kept image another place in its note. */
export async function moveKeptImage(
  caches: ImageCaches,
  id: string,
  place: ImagePlace,
): Promise<void> {
  const cache = await caches.open(imageCacheName);
  await cache.put(placeAddressOf(id), new Response(JSON.stringify(place)));
}

export async function dropKeptImage(
  caches: ImageCaches,
  id: string,
): Promise<void> {
  if (!(await caches.has(imageCacheName))) return;
  const cache = await caches.open(imageCacheName);
  await cache.delete(addressOf(id));
  await cache.delete(placeAddressOf(id));
}

export async function dropKeptImagesOf(
  caches: ImageCaches,
  accountId: string,
): Promise<void> {
  for (const { id } of await keptImagesOf(caches, accountId))
    await dropKeptImage(caches, id);
}
