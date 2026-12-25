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
  // Another tab can have saved the words, or Trash can have arrived. The server
  // refuses the save when Trash arrives after this read, and the words wait.
  const [words] = await store.waitingWords(accountId, workspaceId, [fileId]);
  if (words?.sendsAtStart !== true) return false;
  // The words that the server lost go also when another note of this device has
  // the name, because the server can hold them with the name that it knows. The
  // person sees each name that the server refuses.
  let { path } = note;
  if (!isReturn) {
    const names = await store.listHeldPaths(accountId, workspaceId);
    // Without an earlier heading, only the placeholder of a new note changes.
    path =
      automaticPath({
        currentPath: path,
        lastHeading: null,
        heading: headingNameOf(note.text),
        notes: names,
        fileId,
      }) ?? path;
    if (duplicateNameProblem(path, names, fileId) !== null) return false;
  }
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

/** What one run did. */
export type WordsRun = {
  /**
   * `more` when the limit of one run left notes for the next one, and `stopped`
   * when `mayWrite` refused.
   */
  readonly end: 'done' | 'more' | 'stopped';
  /** The notes that the limit left. */
  readonly left: readonly string[];
  /** The notes that an editor has open, so this run passed over them. */
  readonly open: readonly string[];
};

/**
 * Puts the waiting words of the closed notes in the queue, one note after the
 * other. `mayWrite` is asked before each note. `fileIds` names the notes of the
 * run; without it, the run takes each note whose words can go. `isReturn` means
 * that a server lost the words.
 */
export async function writeWaitingWords(
  store: WordsStore,
  place: WordsPlace,
  mayWrite: () => Promise<boolean>,
  {
    fileIds: named,
    isReturn = false,
  }: {
    readonly fileIds?: readonly string[] | undefined;
    readonly isReturn?: boolean;
  } = {},
): Promise<WordsRun> {
  const fileIds =
    named ??
    (await store.waitingWords(place.accountId, place.workspaceId)).flatMap(
      ({ fileId, sendsAtStart }) => (sendsAtStart ? [fileId] : []),
    );
  const open: string[] = [];
  let versions = 0;
  for (const [index, fileId] of fileIds.entries()) {
    const left = fileIds.slice(index);
    if (versions >= versionLimit) return { end: 'more', left, open };
    if (!(await mayWrite())) return { end: 'stopped', left, open };
    let isOpen = true;
    await whileNoteIsClosed(fileId, async () => {
      isOpen = false;
      try {
        if (await writeVersion(store, place, fileId, isReturn)) versions += 1;
      } catch (failure: unknown) {
        // The note changed under the version. The other notes can still go.
        if (!isLocalStorageError(failure) || failure.kind !== 'stale')
          throw failure;
      }
    });
    if (isOpen) open.push(fileId);
  }
  return { end: 'done', left: [], open };
}
