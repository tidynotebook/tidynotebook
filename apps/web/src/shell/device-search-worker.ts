import { createReadableCache, searchLocal } from '@notesapp/sync';
import type { LocalSearchFile } from '@notesapp/sync';
import type {
  DeviceSearchMessage,
  DeviceSearchReply,
} from './device-search-protocol.ts';

/**
 * The notes of the device stay in the worker between queries, so a query
 * posts only its text and not every note (record 0177).
 */
const files = new Map<string, LocalSearchFile>();
const cache = createReadableCache();
let ordered: readonly LocalSearchFile[] = [];
let warming: ReturnType<typeof setTimeout> | null = null;

/** How many notes one step of the warm up parses before a query can run. */
const warmStep = 32;

/**
 * Parses the notes that the cache does not hold yet, a step at a time, so
 * the first queries of a large workspace find every note and a query that
 * arrives waits for one step at the most.
 */
function warm(from: number): void {
  warming = null;
  let at = from;
  let parsed = 0;
  while (at < ordered.length && parsed < warmStep) {
    const file = ordered[at];
    at += 1;
    if (file !== undefined && cache.cached(file) === null) {
      cache.read(file);
      parsed += 1;
    }
  }
  if (at < ordered.length) warming = setTimeout(() => warm(at), 0);
}

/** Takes one message of the page: a change to the notes, or a query. */
export default function handleDeviceSearch(
  message: DeviceSearchMessage,
): DeviceSearchReply | null {
  if (message.type === 'sync') {
    // A replace keeps the parsed texts: the cache knows a note by its
    // revision and its text, so only a changed note is parsed again.
    if (message.reset) files.clear();
    for (const fileId of message.removes) files.delete(fileId);
    for (const file of message.upserts) files.set(file.fileId, file);
    ordered = [...files.values()];
    if (warming !== null) clearTimeout(warming);
    warm(0);
    return null;
  }
  // A parse here does not block the page, so a query reads every note that
  // the warm up did not reach yet, and a first query misses none.
  return {
    id: message.id,
    hits: searchLocal(message.query, ordered, cache, Number.POSITIVE_INFINITY),
  };
}

self.onmessage = (event: MessageEvent<DeviceSearchMessage>): void => {
  const reply = handleDeviceSearch(event.data);
  if (reply !== null) self.postMessage(reply);
};
