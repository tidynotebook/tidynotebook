/**
 * The unsent words of a note that the server has in Trash.
 *
 * Only a restore brings such a note back, so a save of it must not wait in the
 * queue. The words go back into the document of the note, which is in Trash on
 * this device too. A restore then sends them one time, and a permanent deletion
 * moves them to Needs attention.
 */
import { readDocumentText } from '@tidynotebook/note-document';
import type { LocalChange } from '@tidynotebook/sync';
import { guard, type FileRow, type QueueRow } from '../database.ts';
import { validateAcceptedFile } from '../migrations.ts';
import {
  deletedFileTables,
  draftWords,
  forgetUnlisted,
  textBreak,
} from './deleted-words.ts';
import { discardSave } from './discarded-work.ts';
import {
  readDocumentRow,
  writeDocumentRow,
  type DocumentKey,
} from './documents.ts';
import { queueRowsOf } from './parked.ts';
import {
  draftsOfFile,
  writeRecovery,
  type LocalStoreContext,
} from './shared.ts';

type Revision = QueueRow['input']['revisions'][number];

const isText = ({ content }: Revision): boolean =>
  content.kind === 'markdown' && content.document.work.kind === 'update';

async function readFile(
  { tables }: LocalStoreContext,
  { serverOrigin, accountId, workspaceId, fileId }: DocumentKey,
): Promise<FileRow | null> {
  const stored: unknown = await tables.acceptedFiles.get([
    serverOrigin,
    accountId,
    workspaceId,
    fileId,
  ]);
  return stored === undefined ? null : validateAcceptedFile(stored);
}

type WaitingSaves = {
  /**
   * The waiting saves of one note, the newest first, so that none has to move
   * to another parent when they leave. A save of several notes is a move or a
   * deletion, which the server accepts, and Needs attention lists a refused one.
   */
  readonly saves: readonly QueueRow[];
  /**
   * Whether the server can hold one of them already, because the answer to a
   * request was lost. A request can carry saves that follow its first one.
   */
  readonly canBeSent: boolean;
};

async function savesOf(
  ctx: LocalStoreContext,
  { accountId, workspaceId, fileId }: DocumentKey,
): Promise<WaitingSaves> {
  const rows = await queueRowsOf(ctx, accountId, workspaceId);
  const saves = rows
    .filter(
      ({ state, input }) =>
        state !== 'conflict' &&
        input.revisions.every((revision) => revision.fileId === fileId),
    )
    .toReversed();
  const last = saves[0]?.sequence ?? -1;
  return {
    saves,
    canBeSent: rows.some(
      ({ state, sequence }) => state === 'sending' && sequence <= last,
    ),
  };
}

/**
 * Whether the answer of the server must come before the words leave the queue.
 * A restore of this device can still bring the note back, and a deletion alone
 * has no words to keep.
 */
const isDecidedByServer = ({ saves, canBeSent }: WaitingSaves): boolean => {
  const revisions = saves.flatMap(({ input }) => input.revisions);
  return (
    canBeSent ||
    revisions.some(({ restoredFrom }) => restoredFrom !== null) ||
    (revisions.length > 0 && revisions.every(({ deleted }) => deleted))
  );
};

/** Marks the document, so that the next version after a restore has the words. */
async function markWords(
  ctx: LocalStoreContext,
  key: DocumentKey,
): Promise<void> {
  const row = await readDocumentRow(ctx.tables, key);
  if (row !== null)
    await writeDocumentRow(ctx.tables, {
      ...row,
      unversioned: true,
      discarded: false,
    });
}

/**
 * Moves the words of the drafts of one note to the place that keeps them, and
 * removes the drafts. A draft would show the note live. Answers whether the
 * document holds words of a draft that the server can lack.
 */
async function takeDrafts(
  ctx: LocalStoreContext,
  key: DocumentKey,
  file: FileRow,
): Promise<boolean> {
  const { serverOrigin, accountId, workspaceId, fileId } = key;
  const drafts = await draftsOfFile(ctx, accountId, workspaceId, fileId);
  const row = await readDocumentRow(ctx.tables, key);
  const words = await draftWords(ctx, drafts, row, file);
  // A draft can name no document state, although the document has its text.
  const text = row === null ? null : readDocumentText(row.bytes);
  const outside = words.outside.filter((draft) => draft !== text);
  if (outside.length > 0)
    await writeRecovery(ctx, accountId, workspaceId, {
      fileId,
      path: file.path,
      text: outside.join(textBreak),
      reason: 'save_refused',
      code: 'in_trash',
    });
  await ctx.tables.drafts.bulkDelete(
    drafts.map(({ workingCopyId }) => [
      serverOrigin,
      accountId,
      workspaceId,
      workingCopyId,
    ]),
  );
  return words.areInDocument || outside.length < words.outside.length;
}

/**
 * Puts one note in Trash here when the server has it there, and keeps its
 * unsent words in its document. The caller runs inside a transaction over
 * `deletedFileTables` and has written the newest head of the server.
 *
 * The server decides first on some saves, unless it `refused` one of them.
 */
export async function keepWordsInTrash(
  ctx: LocalStoreContext,
  key: DocumentKey,
  refused = false,
): Promise<boolean> {
  const before = await readFile(ctx, key);
  if (before === null || before.acceptedPath !== null) return false;
  const waiting = await savesOf(ctx, key);
  if (!refused && isDecidedByServer(waiting)) return false;
  const { saves } = waiting;
  const hasText = saves.some(({ input }) => input.revisions.some(isText));
  for (const save of saves) await discardSave(ctx, save, 'keep');
  const file = (await readFile(ctx, key)) ?? before;
  const areInDocument = await takeDrafts(ctx, key, file);
  if (areInDocument || hasText) await markWords(ctx, key);
  await ctx.tables.acceptedFiles.put({
    ...file,
    deleted: true,
    localHeadRevisionId: file.acceptedHeadRevisionId,
  });
  return true;
}

/**
 * Keeps the words of one note that the server refuses as a note in Trash, but
 * that this device read as live. A snapshot leaves a note in Trash out, so this
 * device cannot know the deletion, and the note leaves the list.
 */
async function forgetTrashed(
  ctx: LocalStoreContext,
  key: DocumentKey,
): Promise<void> {
  const { accountId, workspaceId, fileId } = key;
  const { saves } = await savesOf(ctx, key);
  const hasText = saves.some(({ input }) => input.revisions.some(isText));
  for (const save of saves) await discardSave(ctx, save, 'keep');
  if (hasText) await markWords(ctx, key);
  const rows = await queueRowsOf(ctx, accountId, workspaceId);
  // A move of several notes must still go to the server.
  if (
    !rows.some(({ input }) =>
      input.revisions.some((revision) => revision.fileId === fileId),
    )
  )
    await forgetUnlisted(ctx, accountId, workspaceId, fileId);
}

/**
 * Follows the notes of a full download, after their rows are written. Answers
 * the notes that came back from Trash. `before` holds the rows of this device
 * as they were.
 */
export async function followSnapshot(
  ctx: LocalStoreContext,
  partition: Omit<DocumentKey, 'fileId'>,
  items: Iterable<{ readonly fileId: string; readonly deleted: boolean }>,
  before: ReadonlyMap<string, FileRow>,
): Promise<string[]> {
  const restored: string[] = [];
  for (const { fileId, deleted } of items) {
    const file = before.get(fileId);
    if (file === undefined) continue;
    if (!deleted) {
      if (file.deleted) restored.push(fileId);
      continue;
    }
    const key = { ...partition, fileId };
    const now = await readFile(ctx, key);
    // Only a note with work of this device keeps its own state.
    if (
      now !== null &&
      (!now.deleted || now.localHeadRevisionId !== now.acceptedHeadRevisionId)
    )
      await keepWordsInTrash(ctx, key);
  }
  return restored;
}

/** `LocalStore.keepInTrash`, which states the rules. */
export async function keepInTrash(
  ctx: LocalStoreContext,
  accountId: string,
  workspaceId: string,
  fileIds: readonly string[],
  unknownDeletion: boolean,
): Promise<boolean> {
  const { serverOrigin, db, tables, publish } = ctx;
  const kept = await guard('keeping the words of a note in Trash', () =>
    db.transaction('rw', deletedFileTables(tables), async () => {
      const taken: string[] = [];
      for (const fileId of fileIds) {
        const key = { serverOrigin, accountId, workspaceId, fileId };
        if (await keepWordsInTrash(ctx, key, true)) taken.push(fileId);
        else if (unknownDeletion) {
          await forgetTrashed(ctx, key);
          taken.push(fileId);
        }
      }
      return taken;
    }),
  );
  for (const change of kept.flatMap((fileId) =>
    trashChanges(accountId, workspaceId, fileId),
  ))
    publish(change);
  return kept.length === fileIds.length;
}

/** What the open screens read again after a note went to Trash with words. */
export const trashChanges = (
  accountId: string,
  workspaceId: string,
  fileId: string,
): readonly LocalChange[] =>
  (['file', 'draft', 'queue', 'conflict'] as const).map((kind) => ({
    accountId,
    workspaceId,
    fileId,
    kind,
  }));
