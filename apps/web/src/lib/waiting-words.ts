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
    !note.unversioned ||
    // Only the open joins the words of such a draft into the document.
    note.text !== readDocumentText(note.document.bytes)
  )
    return false;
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

/** Waits until no save goes out and no closed note holds words, or `limitMs`. */
function allSent(
  store: WordsStore,
  { accountId, workspaceId }: WordsPlace,
  limitMs: number,
): Promise<void> {
  const { promise, resolve } = Promise.withResolvers<void>();
  const look = async (): Promise<void> => {
    const [saves, notes] = await Promise.all([
      store.pending(accountId, workspaceId),
      store.waitingWords(accountId, workspaceId),
    ]);
    if (
      saves.every((save) => save.state === 'conflict') &&
      !notes.some((note) => note.sendsAtStart)
    )
      resolve();
  };
  const read = (): void => {
    look().catch(() => resolve());
  };
  const timer = setTimeout(resolve, limitMs);
  const stop = store.subscribe((change) => {
    if (change.kind === 'queue') read();
  });
  read();
  return promise.finally(() => {
    clearTimeout(timer);
    stop();
  });
}

/**
 * Whether work of this workspace waits on this device when the person signs
 * out. With a connection, words with no version go to the server first.
 */
export async function workWaits(
  store: WordsStore,
  place: WordsPlace,
  maySend: boolean,
  limitMs = settleLimitMs,
): Promise<boolean> {
  const { accountId, workspaceId } = place;
  if ((await store.pending(accountId, workspaceId)).length > 0) return true;
  const waiting = await store.waitingWords(accountId, workspaceId);
  if (waiting.length === 0) return false;
  if (!maySend || !waiting.some((note) => note.sendsAtStart)) return true;
  await saveWaitingWords(store, place, () => Promise.resolve(true));
  await allSent(store, place, limitMs);
  const [saves, notes] = await Promise.all([
    store.pending(accountId, workspaceId),
    store.waitingWords(accountId, workspaceId),
  ]);
  return saves.length > 0 || notes.length > 0;
}
