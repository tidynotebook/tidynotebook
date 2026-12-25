/**
 * The text of a note in Trash with words that were not sent.
 *
 * It reads the document of the note, and that library is large, so a screen
 * loads this module on demand.
 */
import type { LocalStore } from '@tidynotebook/sync';
import { readDocumentText } from '@tidynotebook/storage-browser';

/** The text that a restore brings back, or `null` when no words wait. */
export async function readTrashWords(
  store: Pick<LocalStore, 'readNoteDocument' | 'waitingWords'>,
  accountId: string,
  workspaceId: string,
  fileId: string,
): Promise<string | null> {
  const waiting = await store.waitingWords(accountId, workspaceId, [fileId]);
  if (waiting.length === 0) return null;
  const document = await store.readNoteDocument(accountId, workspaceId, fileId);
  return document === null ? null : readDocumentText(document.bytes);
}
