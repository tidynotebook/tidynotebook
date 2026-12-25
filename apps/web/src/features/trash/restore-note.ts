import { restoreFile } from '@tidynotebook/api-client';
import { generateUUID } from '@tidynotebook/core';
import { isLocalStorageError, type LocalStore } from '@tidynotebook/sync';
import { problemMessage } from '../../app/problem-message.ts';
import { isShown } from '../../app/shown-account.ts';

/** How long a restore waits for a queued deletion to reach the server. */
const restoreWaitMs = 15_000;

/** How long a restore waits between two attempts. */
const restoreStepMs = 250;

export type RestoreOutcome =
  { readonly ok: true } | { readonly ok: false; readonly message: string };

/** Where a restore finds the note. */
type RestorePlace = {
  readonly store: Pick<LocalStore, 'deviceId' | 'restoreFile'> | null;
  readonly accountId: string | null;
  readonly workspaceId: string;
};

/** What a restore on the server uses, which a test replaces. */
type ServerRestore = {
  readonly send: (
    workspaceId: string,
    fileId: string,
    deviceId: string,
  ) => Promise<{
    readonly done: boolean;
    /** The status of the answer, or 0 when no answer came. */
    readonly status: number;
    readonly error: unknown;
  }>;
  readonly now: () => number;
  readonly wait: (ms: number) => Promise<void>;
};

const server: ServerRestore = {
  send: async (workspaceId, fileId, deviceId) => {
    const result = await restoreFile({
      path: { workspaceId, fileId },
      body: {
        mutationId: generateUUID(),
        deviceId,
        clientTime: new Date().toISOString(),
        revisionId: generateUUID(),
      },
    });
    return {
      done: result.data !== undefined,
      status: result.response?.status ?? 0,
      error: result.error,
    };
  },
  now: Date.now,
  wait: (ms) =>
    new Promise((resolve) => {
      setTimeout(resolve, ms);
    }),
};

const notBack = 'The note did not come back. Try again.';

/** Restores a note on this device, or answers `absent` when it lacks the text. */
async function restoreHere(
  { store, accountId, workspaceId }: RestorePlace,
  fileId: string,
): Promise<RestoreOutcome | 'absent'> {
  if (store === null || accountId === null) return 'absent';
  try {
    await store.restoreFile(accountId, workspaceId, fileId);
    return { ok: true };
  } catch (failure: unknown) {
    if (isLocalStorageError(failure) && failure.kind === 'stale')
      return 'absent';
    return {
      ok: false,
      message:
        isLocalStorageError(failure) && failure.kind === 'quota'
          ? 'The note did not come back. Free device space and try again.'
          : notBack,
    };
  }
}

/**
 * Restores one note, with or without a connection.
 *
 * The device restores each note whose text it holds, and the sync engine sends
 * the restore. Only the server can restore another note. The deletion of it can
 * still be on its way from this device, and the server answers 404 until then,
 * which is the one answer worth waiting on. Every other answer is final.
 */
export async function restoreNote(
  place: RestorePlace,
  fileId: string,
  { send, now, wait }: ServerRestore = server,
): Promise<RestoreOutcome> {
  const here = await restoreHere(place, fileId);
  if (here !== 'absent') return here;
  const deadline = now() + restoreWaitMs;
  for (;;) {
    if (!isShown(place.accountId)) return { ok: false, message: notBack };
    const answer = await send(
      place.workspaceId,
      fileId,
      place.store?.deviceId ?? 'web-device',
    );
    if (answer.done) return { ok: true };
    if (answer.status === 0)
      return {
        ok: false,
        message:
          'The text of this note is not on this device. Connect to the internet to restore it.',
      };
    if (answer.status !== 404 || now() >= deadline)
      return { ok: false, message: problemMessage(answer.error) };
    await wait(restoreStepMs);
  }
}
