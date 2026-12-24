/**
 * Removes what this device still holds of notes that were deleted for good.
 *
 * The device hears of most deletions in the feed. After a long time away it
 * gets a full snapshot, which leaves out a note in Trash too, and an earlier
 * version of the application kept the text of each deleted note. So the server
 * decides: only its answer that the note is gone for good removes the text.
 */
import { getFile } from '@tidynotebook/api-client';
import type { LocalStore } from '@tidynotebook/sync';
import { whileNotesAreClosed } from './open-note-lock.ts';

type NotesStore = Pick<LocalStore, 'unlistedNotes' | 'forgetPurgedFiles'>;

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
 * Asks about the notes that the device does not list, one after the other. It
 * ends at the first answer that tells nothing, and `mayRun` is asked before
 * each question and before the removal. The store reads the whole workspace for
 * each removal, so all deleted notes go in one. Words that only this device
 * holds go to Needs attention.
 */
export async function forgetDeletedNotes(
  store: NotesStore,
  { accountId, workspaceId }: Place,
  ask: (fileId: string) => Promise<NoteFate>,
  mayRun: () => Promise<boolean>,
): Promise<void> {
  const fileIds = await store.unlistedNotes(accountId, workspaceId);
  const deleted: string[] = [];
  for (const fileId of shuffled(fileIds).slice(0, questionLimit)) {
    if (!(await mayRun())) return;
    const fate = await ask(fileId);
    if (fate === 'unknown') break;
    if (fate === 'deleted') deleted.push(fileId);
  }
  if (deleted.length === 0 || !(await mayRun())) return;
  await whileNotesAreClosed(deleted, (closed) =>
    store.forgetPurgedFiles(accountId, workspaceId, closed),
  );
}
