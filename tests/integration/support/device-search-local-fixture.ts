import {
  createReadableCache as create,
  type ReadableCache,
} from '@tidynotebook/sync';

/** The caches that the page search made, in order. */
export const caches: ReadableCache[] = [];

export function createReadableCache(): ReadableCache {
  const cache = create();
  caches.push(cache);
  return cache;
}

export { searchLocal } from '@tidynotebook/sync';
