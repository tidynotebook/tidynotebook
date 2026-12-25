/**
 * Puts an uploaded image in the stored document of a note.
 *
 * It reads the document of the note, and that library is large, so
 * `image-queue.ts` loads this module on demand. An editor in another tab
 * joins the work as it joins the work of another device.
 */
import { getFile } from '@tidynotebook/api-client';
import { generateUUID } from '@tidynotebook/core';
import { saveCheckpointMessage, type LocalStore } from '@tidynotebook/sync';
import { insertAtPlace, readDocumentText } from '@tidynotebook/storage-browser';
import { imageUploadInterruption } from '../../lib/image-upload-feedback.ts';
import { whileNoteIsClosed } from '../../lib/open-note-lock.ts';
import { problemCode } from '../../lib/problem-text.ts';
import { closedNotesEnd } from './closing-notes.ts';
import { imageInsert, imageMarkdown } from './image-place.ts';
import type { ImageNote, Inserted } from './image-jobs.ts';
import { wrongAccount, type UploadedImage } from './upload-image.ts';

type StoredNoteStore = Pick<
  LocalStore,
  'appendNoteWork' | 'checkpoint' | 'readCachedNote' | 'waitingWords'
>;

const refusal = (problem: string): Inserted => ({ problem, canRetry: true });

const inTrash = 'The note is in Trash. Restore it, then try again.';
const needsOpen = 'Open the note, then try again.';

/** Why a note that the device does not have cannot take the image. */
async function absence({
  accountId,
  workspaceId,
  fileId,
}: ImageNote): Promise<Inserted> {
  const refused = await wrongAccount(accountId);
  if (refused !== null) return refused;
  const { error, response } = await getFile({
    path: { workspaceId, fileId },
    query: { content: 'text' },
  });
  // A proxy can answer the same status, so the code of the server must be there.
  const code = problemCode(error);
  if (response?.status === 410 && code === 'purged')
    return { problem: 'The note was deleted permanently.', canRetry: false };
  if (code === 'forbidden')
    return { problem: 'You cannot open this note now.', canRetry: false };
  return refusal(needsOpen);
}

export async function writeStoredImage(
  store: StoredNoteStore,
  note: ImageNote,
  image: UploadedImage,
  place: Uint8Array | null,
): Promise<Inserted> {
  const { accountId, workspaceId, fileId } = note;
  await closedNotesEnd(store, note);
  const stored = await store.readCachedNote(accountId, workspaceId, fileId);
  if (stored === null) return absence(note);
  if (stored.deleted) return refusal(inTrash);
  // A version would also send the words that the person discarded.
  const [words] = await store.waitingWords(accountId, workspaceId, fileId);
  if (words?.sendsAtStart === false) return refusal(needsOpen);
  // Only the open joins the words of an old draft into the document, and only
  // the person answers the choice of a stale one.
  if (
    stored.document === null ||
    stored.stale ||
    stored.text !== readDocumentText(stored.document.bytes)
  )
    return refusal(needsOpen);
  const { bytes, epoch } = stored.document;
  const markdown = imageMarkdown(stored.path, image);
  const written = insertAtPlace(bytes, place, (text, offset) =>
    imageInsert(text, offset, markdown),
  );
  if (!written.ok) return refusal(imageUploadInterruption());
  await store.appendNoteWork(
    accountId,
    workspaceId,
    fileId,
    epoch,
    written.value.update,
    generateUUID(),
  );

  // Another device can have moved the note to Trash while a save waited here. A
  // version would bring it back for everyone, so the image waits for a Restore.
  const [work] = await store.waitingWords(accountId, workspaceId, fileId);
  if (work?.sendsAtStart === false) return { place: written.value.place };

  const save = async (workingCopyId: string): Promise<void> => {
    try {
      await store.checkpoint(
        {
          accountId,
          workspaceId,
          workingCopyId,
          fileId,
          baseRevisionId: stored.baseRevisionId,
          text: stored.text,
          path: stored.path,
          knownPath: stored.path,
          deleted: false,
          sequence: stored.sequence,
        },
        saveCheckpointMessage,
        { kind: 'document', epoch },
      );
    } catch {
      // The document holds the image, so a second try would add it again. Its
      // version follows with the next save of the note, or at the next start.
    }
  };
  let saved = false;
  await whileNoteIsClosed(fileId, async () => {
    saved = true;
    await save(stored.workingCopyId ?? generateUUID());
  });
  if (!saved) await save(generateUUID());
  return { place: written.value.place };
}
