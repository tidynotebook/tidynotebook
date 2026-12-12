import {
  createReadableCache,
  readableCacheSize,
  searchLocal,
} from '@tidynotebook/sync';
import type { LocalSearchFile } from '@tidynotebook/sync';
import type {
  DeviceSearchMessage,
  DeviceSearchOutput,
  DeviceSearchReply,
} from './device-search-protocol.ts';

/**
 * The notes of the device stay in the worker between queries, so a query
 * posts only its text and not every note (record 0177).
 */
const files = new Map<string, LocalSearchFile>();
let capacity = readableCacheSize;
let cache = createReadableCache(capacity);
let ordered: readonly LocalSearchFile[] = [];
/** The notes that the warm up still parses, in order. */
let queue: readonly LocalSearchFile[] = [];
let warming: ReturnType<typeof setTimeout> | null = null;
/** True when a query was answered before the warm up parsed every note. */
let answeredEarly = false;
/**
 * The parses of the cache when a query last found every note in it. Only a
 * parse can drop a note from the cache, so with no parse since, no check.
 */
let checkedParses = -1;

/** True when this is the current text of a note, and not a removed one. */
const live = (file: LocalSearchFile): boolean =>
  files.get(file.fileId) === file;

/** How many notes one step of the warm up parses before a query can run. */
const warmStep = 32;

/**
 * Parses the queued notes that the cache does not hold yet, a step at a
 * time, so a query that arrives waits for one step at the most.
 */
function warm(from: number): void {
  warming = null;
  let at = from;
  let parsed = 0;
  while (at < queue.length && parsed < warmStep) {
    const file = queue[at];
    at += 1;
    if (file !== undefined && live(file) && !cache.holds(file)) {
      cache.read(file);
      parsed += 1;
    }
  }
  if (at < queue.length) {
    warming = setTimeout(() => warm(at), 0);
    return;
  }
  queue = [];
  if (answeredEarly) {
    answeredEarly = false;
    post({ type: 'warmed' });
  }
}

function post(output: DeviceSearchOutput): void {
  self.postMessage(output);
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
    if (files.size > capacity) {
      // The cache holds every note, so an answer after the warm up skips
      // none and a change parses only the changed notes. It grows to twice
      // the notes, which also bounds the texts of older revisions.
      capacity = files.size * 2;
      cache = createReadableCache(capacity);
      queue = ordered;
    } else if (message.reset) queue = ordered;
    else queue = [...queue, ...message.upserts].filter(live);
    warm(0);
    return null;
  }
  // A query parses a bounded number of notes, so it answers at once. Before
  // the end of the warm up its answer can skip a note, and the warm up then
  // tells the page to ask again. A note that the cache dropped, such as for
  // older revisions that filled it, goes back to the warm up.
  if (warming === null && cache.parses() !== checkedParses) {
    const missing = ordered.filter((file) => !cache.holds(file));
    if (missing.length > 0) {
      queue = missing;
      warming = setTimeout(() => warm(0), 0);
    } else checkedParses = cache.parses();
  }
  const complete = warming === null;
  if (!complete) answeredEarly = true;
  return {
    type: 'hits',
    id: message.id,
    hits: searchLocal(message.query, ordered, cache),
    complete,
  };
}

self.onmessage = (event: MessageEvent<DeviceSearchMessage>): void => {
  const reply = handleDeviceSearch(event.data);
  if (reply !== null) post(reply);
};
