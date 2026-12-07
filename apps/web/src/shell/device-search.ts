import type { SearchHit } from '@notesapp/core';
import type { LocalChange, LocalSearchFile } from '@notesapp/sync';
import {
  staleness,
  type DeviceSearchMessage,
  type DeviceSearchOutput,
} from './device-search-protocol.ts';
import DeviceSearchWorker from './device-search-worker.ts?worker';

/**
 * The search of this device: a worker that holds the notes of one workspace.
 *
 * The page keeps no text of a note. It listens to the committed changes of
 * the device and, when the palette opens, reads only the notes that they
 * changed; only a change with no note, or a reset, reads every note.
 * A query then posts its text alone, so a keystroke copies no note between
 * the threads and reads nothing from storage.
 */

/** The notes of one workspace, as the device store gives them. */
export type DeviceNotes = {
  readonly key: string;
  readonly accountId: string;
  readonly workspaceId: string;
  readonly subscribe: (listener: (change: LocalChange) => void) => () => void;
  /**
   * Every searchable note, or the searchable notes of `fileIds`, with the
   * current drafts applied.
   */
  readonly read: (
    fileIds?: readonly string[],
  ) => Promise<readonly LocalSearchFile[]>;
};

type Held = {
  readonly source: DeviceNotes;
  unsubscribe: () => void;
  /** True when every note is stale, such as before the first read. */
  all: boolean;
  /** The notes that changed since the worker took them. */
  changed: Set<string>;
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
    readonly resolve: (answer: DeviceAnswer) => void;
    readonly reject: (error: Error) => void;
  }
>();

/** The hits of one query, and false in `complete` when a hit can lack. */
export type DeviceAnswer = {
  readonly hits: readonly SearchHit[];
  readonly complete: boolean;
};

const warmListeners = new Set<() => void>();
let warmups = 0;

function announceWarmed(): void {
  warmups += 1;
  for (const listener of [...warmListeners]) listener();
}

/**
 * How many times an answer that could skip a note went out of date, so a
 * caller that subscribes late sees a warm up that it missed.
 */
export function deviceSearchWarmups(): number {
  return warmups;
}

/**
 * Calls `listener` when an answer that could skip a note is out of date: the
 * worker parsed every note, or it failed and the page searches without it.
 * The caller then searches again.
 */
export function onDeviceSearchWarmed(listener: () => void): () => void {
  warmListeners.add(listener);
  return () => warmListeners.delete(listener);
}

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
    // A new worker holds no note. Only a replace of every note starts one,
    // and the next prepare reads every note for it.
    if (message.type !== 'sync' || !message.reset) {
      if (held !== null) held.all = true;
      return false;
    }
    worker = new DeviceSearchWorker();
    worker.onmessage = (event: MessageEvent<DeviceSearchOutput>) => {
      if (event.data.type === 'warmed') {
        announceWarmed();
        return;
      }
      const entry = waiting.get(event.data.id);
      waiting.delete(event.data.id);
      entry?.resolve({
        hits: event.data.hits,
        complete: event.data.complete,
      });
    };
    const fail = (): void => {
      workerFailed = true;
      stopWorker();
      announceWarmed();
    };
    worker.onerror = fail;
    worker.onmessageerror = fail;
  }
  worker.postMessage(message);
  return true;
}

/** Counts the closes, so a prepare queued before a close does not run. */
let generation = 0;

function forget(): void {
  held?.unsubscribe();
  held = null;
  stopWorker();
}

/**
 * Stops the search of the device and forgets its notes, as a sign out does.
 * A read still on its way then posts nothing, and the next prepare does not
 * wait for it.
 */
export function closeDeviceSearch(): void {
  generation += 1;
  forget();
  ready = Promise.resolve();
}

/** Starts to follow the notes of one workspace, and drops any other. */
function follow(source: DeviceNotes): Held {
  if (held !== null && held.source.key === source.key) return held;
  // This runs inside a prepare, so it keeps `ready`: a query waits for the
  // replace that this prepare posts.
  forget();
  const state: Held = {
    source,
    unsubscribe: () => {},
    all: true,
    changed: new Set(),
  };
  state.unsubscribe = source.subscribe((change) => {
    if (
      change.accountId !== source.accountId ||
      (change.workspaceId !== source.workspaceId && change.kind !== 'reset')
    )
      return;
    const made = staleness(change);
    if (made === 'all') state.all = true;
    else if (made === 'note' && change.fileId !== null)
      state.changed.add(change.fileId);
  });
  held = state;
  return state;
}

/**
 * Brings the notes of the worker up to date with the notes of the device.
 *
 * It reads only the notes that a change of the device touched since the
 * last call, so an open after no change reads nothing and an open after an
 * edit or a save reads that note alone.
 */
export function prepareDeviceSearch(source: DeviceNotes): Promise<void> {
  const asked = generation;
  const step = ready.then(async () => {
    if (generation !== asked) return;
    const state = follow(source);
    if (workerFailed || (!state.all && state.changed.size === 0)) return;
    const all = state.all;
    const changed = [...state.changed];
    state.all = false;
    state.changed = new Set();
    // A close, or a switch to another workspace, during a read drops the
    // notes of that read, so they never reach a later worker.
    try {
      if (all) {
        const upserts = await source.read();
        if (held !== state) return;
        post({ type: 'sync', reset: true, upserts, removes: [] });
        return;
      }
      const files = await source.read(changed);
      if (held !== state) return;
      const found = new Set(files.map((file) => file.fileId));
      if (
        !post({
          type: 'sync',
          reset: false,
          upserts: files,
          removes: changed.filter((fileId) => !found.has(fileId)),
        })
      )
        state.all = true;
    } catch (failure) {
      if (held !== state) return;
      if (all) state.all = true;
      else for (const fileId of changed) state.changed.add(fileId);
      throw failure;
    }
  });
  ready = step.catch(() => {});
  return step;
}

/** Searches the notes that the last `prepareDeviceSearch` gave. */
export async function searchDevice(
  query: string,
  signal: AbortSignal,
): Promise<DeviceAnswer> {
  await ready;
  signal.throwIfAborted();
  const source = held?.source;
  if (source === undefined) return { hits: [], complete: true };
  if (!workerFailed)
    try {
      return await new Promise<DeviceAnswer>((resolve, reject) => {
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
    source.read(),
  ]);
  signal.throwIfAborted();
  if (held?.source !== source) return { hits: [], complete: true };
  return { hits: searchLocal(query, files), complete: true };
}
