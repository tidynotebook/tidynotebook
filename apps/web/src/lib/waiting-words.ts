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
  // Another tab can have saved the words, or Trash can have arrived. A Trash
  // that arrives after this read is undone, as by each save on its way.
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

/** Settles with the answer of `work`, or with `late` after `limitMs`. */
async function within<T>(
  limitMs: number,
  work: Promise<T>,
  late: T,
): Promise<T> {
  const { promise: atLimit, resolve } = Promise.withResolvers<T>();
  const timer = setTimeout(() => resolve(late), limitMs);
  try {
    return await Promise.race([work, atLimit]);
  } finally {
    clearTimeout(timer);
  }
}

/** The open notes of this tab. */
export type OpenNotes = {
  readonly save: () => Promise<void>;
  /** Whether a note shows words that this device does not hold. */
  readonly unwritten: () => boolean;
};

/**
 * The work that a sign-out finds: `unsent` work is on this device and not on
 * the server, `unwritten` words are only on the screen, and `unknown` means
 * that the store of this device gave no answer.
 */
export type WaitingWork = 'none' | 'unsent' | 'unwritten' | 'unknown';

async function readWaitingWork(
  store: WordsStore,
  { accountId, workspaceId }: WordsPlace,
): Promise<WaitingWork> {
  const notes = await store.waitingWords(accountId, workspaceId);
  const saves = await store.pending(accountId, workspaceId);
  const kept = await store.recover(accountId, workspaceId);
  return notes.length + saves.length + kept.length > 0 ? 'unsent' : 'none';
}

/**
 * The work of this workspace that waits when the person signs out. With a
 * connection, the work goes to the server first, for `limitMs` at most. The
 * reads after that have the same limit, because a blocked store never answers.
 */
export async function findWaitingWork(
  store: WordsStore,
  place: WordsPlace,
  maySend: boolean,
  openNotes: OpenNotes,
  limitMs = settleLimitMs,
): Promise<WaitingWork> {
  const limit = new AbortController();
  const { signal } = limit;
  const send = async (): Promise<void> => {
    await openNotes.save();
    if (!maySend) return;
    const mayWrite = () => Promise.resolve(!signal.aborted);
    await saveWaitingWords(store, place, mayWrite);
    await allSent(store, place, signal);
  };
  // Work that did not go out stays, and the reads below find it.
  await within(
    limitMs,
    send().catch(() => {}),
    undefined,
  );
  limit.abort();
  const found = await within(
    limitMs,
    readWaitingWork(store, place).catch(() => 'unknown' as const),
    'unknown',
  );
  // No question can keep these words, so they come before the other answers.
  return openNotes.unwritten() ? 'unwritten' : found;
}
