/**
 * Puts an uploaded image in the stored document of a note.
 *
 * It reads the document of the note, and that library is large, so
 * `image-queue.ts` loads this module on demand. An editor in another tab
 * joins the work as it joins the work of another device.
 */
import { generateUUID } from '@tidynotebook/core';
import { saveCheckpointMessage, type LocalStore } from '@tidynotebook/sync';
import { insertAtPlace, readDocumentText } from '@tidynotebook/storage-browser';
import { imageUploadInterruption } from '../../lib/image-upload-feedback.ts';
import { whileNoteIsClosed } from '../../lib/open-note-lock.ts';
import { closedNotesEnd } from './closing-notes.ts';
import { imageInsert, imageMarkdown } from './image-place.ts';
import type { ImageNote, Inserted } from './image-queue.ts';
import type { UploadedImage } from './upload-image.ts';

type StoredNoteStore = Pick<
  LocalStore,
  'appendNoteWork' | 'checkpoint' | 'readCachedNote'
>;

const refusal = (problem: string): Inserted => ({ problem, canRetry: true });

const inTrash = 'The note is in Trash. Restore it, then try again.';
const needsOpen = 'Open the note, then try again.';

export async function writeStoredImage(
  store: StoredNoteStore,
  note: ImageNote,
  image: UploadedImage,
  place: Uint8Array | null,
): Promise<Inserted> {
  const { accountId, workspaceId, fileId } = note;
  await closedNotesEnd(store, note);
  const stored = await store.readCachedNote(accountId, workspaceId, fileId);
  if (stored?.deleted === true) return refusal(inTrash);
  // Only the open joins the words of an old draft into the document, and only
  // the person answers the choice of a stale one.
  if (
    stored === null ||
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
