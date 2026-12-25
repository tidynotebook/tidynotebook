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
import { automaticPath, headingNameOf } from './note-auto-name.ts';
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
  // Without an earlier heading, only the placeholder of a new note changes.
  const path =
    automaticPath({
      currentPath: note.path,
      lastHeading: null,
      heading: headingNameOf(note.text),
      notes: names,
      fileId,
    }) ?? note.path;
  if (duplicateNameProblem(path, names, fileId) !== null) return false;
  const entry = await store.checkpoint(
    {
      accountId,
      workspaceId,
      workingCopyId: note.workingCopyId ?? generateUUID(),
      fileId,
      baseRevisionId: note.baseRevisionId,
      text: note.text,
      path,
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
export async function writeWaitingWords(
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
