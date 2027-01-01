/** Reads what a folder export needs from the server, within its limits. */
import { getAttachmentRevision, getFile } from '@tidynotebook/api-client';
import { DownloadsPausedError } from './folder-zip.ts';

const longestWaitMs = 60_000;
const waitsAtMost = 10;

type Answer<Data> = {
  readonly data?: Data | undefined;
  readonly error?: unknown;
  readonly response?: Response | undefined;
};

const codeOf = (error: unknown): unknown =>
  error !== null && typeof error === 'object' && 'code' in error
    ? error.code
    : undefined;

function pause(milliseconds: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const finish = (): void => {
      clearTimeout(timer);
      signal.removeEventListener('abort', finish);
      resolve();
    };
    const timer = setTimeout(finish, milliseconds);
    signal.addEventListener('abort', finish, { once: true });
  });
}

/**
 * Asks again while the server takes no more requests in this minute. A folder
 * can have more pictures than one minute allows.
 */
export async function askWithinLimits<Data>(
  ask: () => Promise<Answer<Data>>,
  signal: AbortSignal,
  wait: typeof pause = pause,
): Promise<Data> {
  for (let waits = 0; ; waits += 1) {
    signal.throwIfAborted();
    const { data, error, response } = await ask();
    if (error === undefined && data !== undefined) return data;
    if (codeOf(error) === 'download_limit') throw new DownloadsPausedError();
    if (response?.status !== 429 || waits === waitsAtMost)
      throw new Error('The server did not give this file.');
    const seconds = Number(response.headers.get('retry-after') ?? Number.NaN);
    await wait(
      Number.isFinite(seconds)
        ? Math.min(Math.max(seconds, 1) * 1000, longestWaitMs)
        : 5000,
      signal,
    );
  }
}

export async function readServerText(
  workspaceId: string,
  fileId: string,
  signal: AbortSignal,
): Promise<string> {
  const file = await askWithinLimits(
    () =>
      getFile({
        path: { workspaceId, fileId },
        query: { content: 'text' },
        signal,
      }),
    signal,
  );
  const text = file.head?.text;
  if (typeof text !== 'string') throw new Error('This note has no text.');
  return text;
}

export function readServerPicture(
  workspaceId: string,
  revisionId: string,
  signal: AbortSignal,
): Promise<Blob> {
  return askWithinLimits<Blob>(
    () => getAttachmentRevision({ path: { workspaceId, revisionId }, signal }),
    signal,
  );
}
