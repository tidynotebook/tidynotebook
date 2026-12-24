/**
 * Removes the documents of notes that were deleted permanently.
 *
 * Such a document stays on the device after the note leaves the list. The
 * document of a note in Trash stays in the same way, and a restore needs it, so
 * the server decides: only its answer that the note is gone for good removes
 * one. Each other answer, and no answer, keeps the document.
 */
import { getFile } from '@tidynotebook/api-client';
import type { LocalStore } from '@tidynotebook/sync';
import { whileNoteIsClosed } from './open-note-lock.ts';

type DocumentsStore = Pick<
  LocalStore,
  'unlistedDocuments' | 'removeDeletedDocument'
>;

type Place = { readonly accountId: string; readonly workspaceId: string };

/** What the server says about one note. */
export type NoteFate = 'deleted' | 'kept' | 'unknown';

/** The most questions of one start. */
const questionLimit = 20;

/** Asks the server whether a note was deleted permanently. */
export async function askNoteFate(
  workspaceId: string,
  fileId: string,
  signal: AbortSignal,
): Promise<NoteFate> {
  const { error, response } = await getFile({
    path: { workspaceId, fileId },
    query: { content: 'text' },
    signal,
  });
  if (error === undefined) return 'kept';
  // A proxy can answer 410 too, so the code of the server must be there.
  if (response?.status === 410 && error.code === 'purged') return 'deleted';
  return response?.status === 404 ? 'kept' : 'unknown';
}

/** Changes the order, so a later start asks about the notes of the rest. */
function shuffled<T>(items: readonly T[]): T[] {
  return items
    .map((item) => ({ item, order: Math.random() }))
    .sort((left, right) => left.order - right.order)
    .map(({ item }) => item);
}

/**
 * Asks about the documents without a listed note, one after the other. It ends
 * at the first answer that tells nothing, and `mayRun` is asked before each.
 */
export async function removeDeletedDocuments(
  store: DocumentsStore,
  { accountId, workspaceId }: Place,
  ask: (fileId: string) => Promise<NoteFate>,
  mayRun: () => Promise<boolean>,
): Promise<void> {
  const fileIds = await store.unlistedDocuments(accountId, workspaceId);
  for (const fileId of shuffled(fileIds).slice(0, questionLimit)) {
    if (!(await mayRun())) return;
    const fate = await ask(fileId);
    if (fate === 'unknown') return;
    if (fate === 'deleted')
      await whileNoteIsClosed(fileId, () =>
        store.removeDeletedDocument(accountId, workspaceId, fileId),
      );
  }
}
