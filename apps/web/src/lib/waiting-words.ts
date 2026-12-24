/**
 * The words of closed notes that no version holds.
 *
 * Each key goes to the document of the note at once, and a version follows a
 * pause. A page that ends between the two, as in a crash, leaves words that
 * only this device holds, and only an open of the note sent them. This module
 * makes the version that the open would make.
 */
import { generateUUID } from '@tidynotebook/core';
import {
  isLocalStorageError,
  saveCheckpointMessage,
  type LocalStore,
} from '@tidynotebook/sync';
import { readDocumentText } from '@tidynotebook/storage-browser';
import { duplicateNameProblem } from './note-name.ts';
import { whileNoteIsClosed } from './open-note-lock.ts';

export type WordsStore = Pick<
  LocalStore,
  | 'checkpoint'
  | 'listHeldPaths'
  | 'pending'
  | 'readCachedNote'
  | 'recover'
  | 'subscribe'
  | 'waitingWords'
>;

export type WordsPlace = {
  readonly accountId: string;
  readonly workspaceId: string;
};

/** The most versions of one run, so a start never sends a flood of saves. */
const versionLimit = 20;

/** How long a sign-out waits for the server before it asks. */
export const settleLimitMs = 2000;

/**
 * Makes the version of one closed note. Answers whether a save waits for the
 * server. A note that needs a choice of the person or another name stays as it
 * is, because its editor states that.
 */
async function writeVersion(
  store: WordsStore,
  { accountId, workspaceId }: WordsPlace,
  fileId: string,
): Promise<boolean> {
  const note = await store.readCachedNote(accountId, workspaceId, fileId);
  if (
    note === null ||
    note.document === null ||
    note.deleted ||
    note.stale ||
    // Only the open joins the words of such a draft into the document.
    note.text !== readDocumentText(note.document.bytes)
  )
    return false;
  // Another tab can have saved the words, or Trash can have arrived. This read
  // follows the read of the note: a deletion after it is newer than the version
  // that this function writes, so the server keeps the deletion.
  const [words] = await store.waitingWords(accountId, workspaceId, fileId);
  if (words?.sendsAtStart !== true) return false;
  const names = await store.listHeldPaths(accountId, workspaceId);
  if (duplicateNameProblem(note.path, names, fileId) !== null) return false;
  const entry = await store.checkpoint(
    {
      accountId,
      workspaceId,
      workingCopyId: note.workingCopyId ?? generateUUID(),
      fileId,
      baseRevisionId: note.baseRevisionId,
      text: note.text,
      path: note.path,
      knownPath: note.path,
      deleted: false,
      sequence: note.sequence,
    },
    saveCheckpointMessage,
    { kind: 'document', epoch: note.document.epoch },
  );
  return entry !== null;
}

/**
 * Puts the waiting words of the closed notes in the queue, one note after the
 * other. `mayWrite` is asked before each note.
 */
export async function saveWaitingWords(
  store: WordsStore,
  place: WordsPlace,
  mayWrite: () => Promise<boolean>,
): Promise<void> {
  const notes = await store.waitingWords(place.accountId, place.workspaceId);
  let versions = 0;
  for (const { fileId, sendsAtStart } of notes) {
    if (!sendsAtStart) continue;
    if (versions >= versionLimit || !(await mayWrite())) return;
    await whileNoteIsClosed(fileId, async () => {
      try {
        if (await writeVersion(store, place, fileId)) versions += 1;
      } catch (failure: unknown) {
        // The note changed under the version. The other notes can still go.
        if (!isLocalStorageError(failure) || failure.kind !== 'stale')
          throw failure;
      }
    });
  }
}

/** Whether a save goes out, or a note holds words that can still go. */
async function isSending(
  store: WordsStore,
  { accountId, workspaceId }: WordsPlace,
): Promise<boolean> {
  // A version moves words from a note to the queue, so the queue comes last.
  const notes = await store.waitingWords(accountId, workspaceId);
  const saves = await store.pending(accountId, workspaceId);
  return (
    notes.some((note) => note.sendsAtStart) ||
    saves.some((save) => save.state !== 'conflict')
  );
}

/** Waits until nothing is on its way to the server, or until `signal`. */
async function allSent(
  store: WordsStore,
  place: WordsPlace,
  signal: AbortSignal,
): Promise<void> {
  let next = Promise.withResolvers<void>();
  const wake = (): void => next.resolve();
  const stop = store.subscribe(wake);
  signal.addEventListener('abort', wake);
  try {
    while (!signal.aborted) {
      next = Promise.withResolvers<void>();
      if (!(await isSending(store, place))) return;
      await next.promise;
    }
  } finally {
    signal.removeEventListener('abort', wake);
    stop();
  }
}

/**
 * Whether work of this workspace waits on this device when the person signs
 * out. With a connection, the work goes to the server first, for `limitMs` at
 * most.
 */
export async function workWaits(
  store: WordsStore,
  place: WordsPlace,
  maySend: boolean,
  saveOpenNotes: () => Promise<void>,
  limitMs = settleLimitMs,
): Promise<boolean> {
  const { accountId, workspaceId } = place;
  const limit = new AbortController();
  const { signal } = limit;
  const send = async (): Promise<void> => {
    await saveOpenNotes();
    if (!maySend) return;
    const mayWrite = () => Promise.resolve(!signal.aborted);
    await saveWaitingWords(store, place, mayWrite);
    await allSent(store, place, signal);
  };
  const { promise: atLimit, resolve } = Promise.withResolvers<void>();
  const timer = setTimeout(resolve, limitMs);
  // Work that did not go out stays, and the reads below find it.
  await Promise.race([send().catch(() => {}), atLimit]);
  clearTimeout(timer);
  limit.abort();
  const notes = await store.waitingWords(accountId, workspaceId);
  const saves = await store.pending(accountId, workspaceId);
  const kept = await store.recover(accountId, workspaceId);
  return notes.length > 0 || saves.length > 0 || kept.length > 0;
}
