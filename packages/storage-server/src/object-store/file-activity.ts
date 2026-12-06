import { addAbortListener } from 'node:events';
import { stat } from 'node:fs/promises';
import { parentPort, Worker, workerData } from 'node:worker_threads';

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
  let modifiedAt: number | null = null;
  for (const folder of folders) {
    try {
      modifiedAt = (await stat(folder)).mtimeMs;
      break;
    } catch (error) {
      if (
        !(error instanceof Error) ||
        !('code' in error) ||
        (error.code !== 'ENOENT' && error.code !== 'ENOTDIR')
      )
        throw error;
    }
  }
  parentPort.postMessage(modifiedAt);
}

/** Node's filesystem stat has no abort signal. Stop its worker on cancellation. */
export async function readActivityInWorker(
  folders: readonly string[],
  signal: AbortSignal,
): Promise<Date | null> {
  signal.throwIfAborted();
  const worker = new Worker(new URL(import.meta.url), {
    workerData: { archiveActivityFolders: folders },
  });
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
  worker.once('exit', () =>
    result.reject(
      new Error('The archive activity worker exited before it answered.'),
    ),
  );
  using _abort = addAbortListener(signal, () => result.reject(signal.reason));
  try {
    const modifiedAt = await result.promise;
    return modifiedAt === null ? null : new Date(modifiedAt);
  } finally {
    await worker.terminate();
  }
}
