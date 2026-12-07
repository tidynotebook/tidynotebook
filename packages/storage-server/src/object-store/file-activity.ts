import { addAbortListener } from 'node:events';
import { readdir, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { parentPort, Worker, workerData } from 'node:worker_threads';

const maxActivityWorkers = 8;
const activeFolders = new Set<string>();

export function partNumberOf(name: string): number | null {
  const match = /^part-([0-9]{5})$/.exec(name);
  return match === null ? null : Number(match[1]);
}

function missing(error: unknown): null {
  if (
    error instanceof Error &&
    'code' in error &&
    (error.code === 'ENOENT' || error.code === 'ENOTDIR')
  )
    return null;
  throw error;
}

async function partActivity(
  folders: readonly string[],
): Promise<number | null> {
  let latest: number | null = null;
  for (const folder of folders) {
    const names = await readdir(folder).catch(missing);
    for (const name of names ?? []) {
      if (partNumberOf(name) === null) continue;
      const part = await stat(join(folder, name));
      if (!part.isFile()) throw new Error('An upload part is not a file.');
      latest = latest === null ? part.mtimeMs : Math.max(latest, part.mtimeMs);
    }
  }
  return latest;
}

async function directoryActivity(
  folders: readonly string[],
): Promise<number | null> {
  for (const folder of folders) {
    const entry = await stat(folder).catch(missing);
    if (entry !== null) return entry.mtimeMs;
  }
  return null;
}

const input: unknown = workerData;
if (
  parentPort &&
  input &&
  typeof input === 'object' &&
  'archiveActivityFolders' in input
) {
  const folders = input.archiveActivityFolders;
  if (
    !Array.isArray(folders) ||
    !folders.every((folder: unknown) => typeof folder === 'string')
  )
    throw new Error('The archive activity worker needs upload folders.');
  parentPort.postMessage(
    await ('readParts' in input && input.readParts === true
      ? partActivity(folders)
      : directoryActivity(folders)),
  );
}

/** Node's filesystem stat has no abort signal. Stop its worker on cancellation. */
export async function readActivityInWorker(
  folders: readonly string[],
  signal: AbortSignal,
  readParts = false,
): Promise<Date | null> {
  signal.throwIfAborted();
  const key = JSON.stringify(folders);
  if (activeFolders.has(key) || activeFolders.size >= maxActivityWorkers)
    throw new Error('The filesystem archive activity reader is busy.');
  const worker = new Worker(new URL(import.meta.url), {
    workerData: { archiveActivityFolders: folders, readParts },
  });
  activeFolders.add(key);
  const result = Promise.withResolvers<number | null>();
  worker.once('message', (value: unknown) => {
    if (value === null || (typeof value === 'number' && Number.isFinite(value)))
      result.resolve(value);
    else
      result.reject(
        new Error('The archive activity worker returned an invalid date.'),
      );
  });
  worker.once('error', result.reject);
  worker.once('exit', () => {
    activeFolders.delete(key);
    result.reject(
      new Error('The archive activity worker exited before it answered.'),
    );
  });
  using _abort = addAbortListener(signal, () => result.reject(signal.reason));
  try {
    const modifiedAt = await result.promise;
    return modifiedAt === null ? null : new Date(modifiedAt);
  } finally {
    const stopped = worker.terminate();
    if (signal.aborted) {
      // Kernel I/O can delay termination. Keep its worker budget until exit.
      worker.unref();
      void stopped.catch(() => undefined);
    } else await stopped;
  }
}
