import type { SearchHit } from '@notesapp/core';
import type { LocalSearchFile } from '@notesapp/sync';
import DeviceSearchWorker from './device-search-worker.ts?worker';

export type DeviceSearchRequest = {
  readonly query: string;
  readonly files: readonly LocalSearchFile[];
};

let worker: Worker | null = null;
let tail = Promise.resolve();

function readInWorker(
  request: DeviceSearchRequest,
): Promise<readonly SearchHit[]> {
  const active = (worker ??= new DeviceSearchWorker());
  return new Promise<readonly SearchHit[]>((resolve, reject) => {
    active.onmessage = (event: MessageEvent<readonly SearchHit[]>) =>
      resolve(event.data);
    active.onerror = () => reject(new Error('The search worker failed.'));
    active.onmessageerror = () =>
      reject(new Error('The search worker did not return results.'));
    active.postMessage(request);
  }).finally(() => {
    active.onmessage = null;
    active.onerror = null;
    active.onmessageerror = null;
  });
}

export function searchDevice(
  request: DeviceSearchRequest,
  signal: AbortSignal,
): Promise<readonly SearchHit[]> {
  // Keep the worker's parsed text cache for the next query. Drop superseded
  // queries before they reach the worker so they cannot delay the latest one.
  const result = tail.then(async () => {
    signal.throwIfAborted();
    try {
      return await readInWorker(request);
    } catch {
      worker?.terminate();
      worker = null;
      signal.throwIfAborted();
      const { searchLocal } = await import('./device-search-local.ts');
      signal.throwIfAborted();
      return searchLocal(request.query, request.files);
    }
  });
  tail = result.then(
    () => undefined,
    () => undefined,
  );
  return result;
}
