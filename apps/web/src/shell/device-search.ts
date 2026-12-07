import type { SearchHit } from '@notesapp/core';
import type { LocalSearchFile } from '@notesapp/sync';
import {
  searchFileChanges,
  type DeviceSearchMessage,
  type DeviceSearchReply,
} from './device-search-protocol.ts';
import DeviceSearchWorker from './device-search-worker.ts?worker';

/**
 * The search of this device: a worker that holds the notes of one workspace.
 *
 * `prepareDeviceSearch` reads the notes when the palette opens and posts to
 * the worker only the notes that changed since the last open. A query then
 * posts its text alone, so a keystroke copies no note between the threads
 * and reads nothing from storage.
 */

/** The notes that the worker holds, by file, for one workspace. */
let held: {
  readonly key: string;
  readonly version: unknown;
  readonly files: Map<string, LocalSearchFile>;
} | null = null;
let worker: Worker | null = null;
let ready: Promise<void> = Promise.resolve();
let nextId = 0;
const waiting = new Map<
  number,
  {
    readonly resolve: (hits: readonly SearchHit[]) => void;
    readonly reject: (error: Error) => void;
  }
>();

function post(message: DeviceSearchMessage): void {
  if (worker === null) {
    worker = new DeviceSearchWorker();
    worker.onmessage = (event: MessageEvent<DeviceSearchReply>) => {
      const entry = waiting.get(event.data.id);
      waiting.delete(event.data.id);
      entry?.resolve(event.data.hits);
    };
    const fail = (): void => {
      worker?.terminate();
      worker = null;
      const error = new Error('The search worker failed.');
      for (const entry of waiting.values()) entry.reject(error);
      waiting.clear();
    };
    worker.onerror = fail;
    worker.onmessageerror = fail;
    // A new worker holds no note, so it takes every note again, which
    // already holds the change of a sync.
    if (held !== null) {
      worker.postMessage({
        type: 'sync',
        reset: true,
        upserts: [...held.files.values()],
        removes: [],
      } satisfies DeviceSearchMessage);
      if (message.type === 'sync') return;
    }
  }
  worker.postMessage(message);
}

/**
 * Brings the notes of the worker up to date with the notes of the device.
 *
 * A note that the device holds twice, an accepted body and a draft, keeps
 * the last one, as `searchLocal` does. `version` changes when the notes of
 * the device change, such as the list of notes of the shell. The same
 * version reads nothing, because a read of every note costs the main
 * thread a frame or more in a large workspace.
 */
export function prepareDeviceSearch(
  key: string,
  version: unknown,
  read: () => Promise<readonly LocalSearchFile[]>,
): Promise<void> {
  const step = ready.then(async () => {
    if (held !== null && held.key === key && held.version === version) return;
    const files = new Map<string, LocalSearchFile>();
    for (const file of await read()) files.set(file.fileId, file);
    const before =
      held !== null && held.key === key
        ? held.files
        : new Map<string, LocalSearchFile>();
    const reset = held === null || held.key !== key;
    const { upserts, removes } = searchFileChanges(before, files);
    held = { key, version, files };
    if (reset || upserts.length > 0 || removes.length > 0)
      post({ type: 'sync', reset, upserts, removes });
  });
  ready = step.catch(() => {
    held = null;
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
  if (held === null) return [];
  try {
    return await new Promise<readonly SearchHit[]>((resolve, reject) => {
      const id = (nextId += 1);
      waiting.set(id, { resolve, reject });
      post({ type: 'query', id, query });
    });
  } catch {
    signal.throwIfAborted();
    const { searchLocal } = await import('./device-search-local.ts');
    signal.throwIfAborted();
    return searchLocal(query, [...(held?.files.values() ?? [])]);
  }
}
