/**
 * Makes the versions of the words that no version holds.
 *
 * It reads the document of each note, and that library is large. The first
 * screen must not wait for it, so only `waiting-words.ts` loads this module, on
 * demand.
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

/** The most versions of one run, so a device never sends a flood of saves. */
const versionLimit = 20;

/**
 * Makes the version of one closed note. Answers whether a save waits for the
 * server. A note that needs a choice of the person or another name stays as it
 * is, because its editor states that.
 */
async function writeVersion(
  store: WordsStore,
  { accountId, workspaceId }: WordsPlace,
  fileId: string,
  isReturn: boolean,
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
  // The server lost a note with no base. Another device can have sent it with
  // this name, and the send then gives it a free one.
  if (!isReturn || note.baseRevisionId !== null) {
    const names = await store.listHeldPaths(accountId, workspaceId);
    if (duplicateNameProblem(note.path, names, fileId) !== null) return false;
  }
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
 * other. `mayWrite` is asked before each note. `isReturn` means that a server
 * lost the words. The answer is `more` when the limit of one run left notes for
 * the next one, and `stopped` when `mayWrite` refused.
 */
export async function writeWaitingWords(
  store: WordsStore,
  place: WordsPlace,
  mayWrite: () => Promise<boolean>,
  isReturn = false,
): Promise<'done' | 'more' | 'stopped'> {
  const notes = await store.waitingWords(place.accountId, place.workspaceId);
  let versions = 0;
  for (const { fileId, sendsAtStart } of notes) {
    if (!sendsAtStart) continue;
    if (versions >= versionLimit) return 'more';
    if (!(await mayWrite())) return 'stopped';
    await whileNoteIsClosed(fileId, async () => {
      try {
        if (await writeVersion(store, place, fileId, isReturn)) versions += 1;
      } catch (failure: unknown) {
        // The note changed under the version. The other notes can still go.
        if (!isLocalStorageError(failure) || failure.kind !== 'stale')
          throw failure;
      }
    });
  }
  return 'done';
}
