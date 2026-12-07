import type { SearchHit } from '@notesapp/core';
import type { LocalChange, LocalSearchFile } from '@notesapp/sync';
import {
  staleness,
  type DeviceSearchMessage,
  type DeviceSearchReply,
} from './device-search-protocol.ts';
import DeviceSearchWorker from './device-search-worker.ts?worker';

/**
 * The search of this device: a worker that holds the notes of one workspace.
 *
 * The page keeps no text of a note. It listens to the committed changes of
 * the device and, when the palette opens, reads only what they made stale:
 * the drafts after an edit, every note after a change of the accepted notes.
 * A query then posts its text alone, so a keystroke copies no note between
 * the threads and reads nothing from storage.
 */

/** The notes of one workspace, as the device store gives them. */
export type DeviceNotes = {
  readonly key: string;
  readonly accountId: string;
  readonly workspaceId: string;
  readonly subscribe: (listener: (change: LocalChange) => void) => () => void;
  /** Every searchable note, with the current drafts applied. */
  readonly readAll: () => Promise<readonly LocalSearchFile[]>;
  /** The notes that have a draft, with the draft text. */
  readonly readDrafts: () => Promise<readonly LocalSearchFile[]>;
};

type Held = {
  readonly source: DeviceNotes;
  unsubscribe: () => void;
  stale: 'none' | 'drafts' | 'all';
  /** The notes whose draft text the worker holds. */
  drafts: ReadonlySet<string>;
};

let held: Held | null = null;
let worker: Worker | null = null;
/** A worker that failed once stays off for the session. */
let workerFailed = false;
let ready: Promise<void> = Promise.resolve();
let nextId = 0;
const waiting = new Map<
  number,
  {
    readonly resolve: (hits: readonly SearchHit[]) => void;
    readonly reject: (error: Error) => void;
  }
>();

function stopWorker(): void {
  worker?.terminate();
  worker = null;
  const error = new Error('The search worker stopped.');
  for (const entry of waiting.values()) entry.reject(error);
  waiting.clear();
}

/** Posts to the worker, or returns false when no worker can run. */
function post(message: DeviceSearchMessage): boolean {
  if (workerFailed) return false;
  if (worker === null) {
    // A new worker holds no note, so a query without a replace before it
    // has nothing to search; the next prepare reads every note again.
    if (message.type === 'query' && held !== null && held.stale !== 'all') {
      held.stale = 'all';
      return false;
    }
    worker = new DeviceSearchWorker();
    worker.onmessage = (event: MessageEvent<DeviceSearchReply>) => {
      const entry = waiting.get(event.data.id);
      waiting.delete(event.data.id);
      entry?.resolve(event.data.hits);
    };
    const fail = (): void => {
      workerFailed = true;
      stopWorker();
    };
    worker.onerror = fail;
    worker.onmessageerror = fail;
  }
  worker.postMessage(message);
  return true;
}

/** Stops the search of the device and forgets its notes, as a sign out does. */
export function closeDeviceSearch(): void {
  held?.unsubscribe();
  held = null;
  stopWorker();
  ready = Promise.resolve();
}

/** Starts to follow the notes of one workspace, and drops any other. */
function follow(source: DeviceNotes): Held {
  if (held !== null && held.source.key === source.key) return held;
  closeDeviceSearch();
  const state: Held = {
    source,
    unsubscribe: () => {},
    stale: 'all',
    drafts: new Set(),
  };
  state.unsubscribe = source.subscribe((change) => {
    if (
      change.accountId !== source.accountId ||
      (change.workspaceId !== source.workspaceId && change.kind !== 'reset')
    )
      return;
    const made = staleness(change.kind);
    if (made === 'all' || (made === 'drafts' && state.stale === 'none'))
      state.stale = made;
  });
  held = state;
  return state;
}

/**
 * Brings the notes of the worker up to date with the notes of the device.
 *
 * It reads only what a change of the device made stale since the last call,
 * so an open after no change reads nothing, and an open after an edit reads
 * the drafts alone. A draft that went, such as one that a save froze, reads
 * every note, because the accepted text takes its place.
 */
export function prepareDeviceSearch(source: DeviceNotes): Promise<void> {
  const step = ready.then(async () => {
    const state = follow(source);
    if (state.stale === 'none' || workerFailed) return;
    let stale = state.stale;
    state.stale = 'none';
    if (stale === 'drafts') {
      const drafts = await source.readDrafts();
      const ids = new Set(drafts.map((file) => file.fileId));
      if ([...state.drafts].some((fileId) => !ids.has(fileId))) stale = 'all';
      else {
        state.drafts = ids;
        if (!post({ type: 'sync', reset: false, upserts: drafts }))
          state.stale = 'all';
        return;
      }
    }
    const [files, drafts] = await Promise.all([
      source.readAll(),
      source.readDrafts(),
    ]);
    state.drafts = new Set(drafts.map((file) => file.fileId));
    post({ type: 'sync', reset: true, upserts: files });
  });
  ready = step.catch(() => {
    if (held !== null) held.stale = 'all';
  });
  return step;
}

/** Searches the notes that the last `prepareDeviceSearch` gave. */
export async function searchDevice(
  query: string,
  signal: AbortSignal,
): Promise<readonly SearchHit[]> {
  await ready;
  signal.throwIfAborted();
  const source = held?.source;
  if (source === undefined) return [];
  if (!workerFailed)
    try {
      return await new Promise<readonly SearchHit[]>((resolve, reject) => {
        const id = (nextId += 1);
        waiting.set(id, { resolve, reject });
        if (!post({ type: 'query', id, query })) {
          waiting.delete(id);
          reject(new Error('The search worker holds no note.'));
        }
      });
    } catch {
      signal.throwIfAborted();
    }
  // With no worker the page searches as it did before the worker: it reads
  // the notes for the query and parses a bounded number of them.
  const [{ searchLocal }, files] = await Promise.all([
    import('./device-search-local.ts'),
    source.readAll(),
  ]);
  signal.throwIfAborted();
  return searchLocal(query, files);
}
