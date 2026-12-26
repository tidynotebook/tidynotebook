import type { DraftRow, FileRow } from '../database.ts';
import { validateAcceptedFile } from '../migrations.ts';
import type { DocumentKey } from './documents.ts';
import {
  canHoldLostWords,
  draftsOfFile,
  localVersion,
  type LocalStoreContext,
} from './shared.ts';

/** One row after its head moved, without the marks of the head before. */
export const movedRow = (
  { isLeftOut: _isLeftOut, trashPath: _trashPath, ...file }: FileRow,
  head: Partial<FileRow>,
): FileRow => ({ ...file, ...head });

/** The names that the server holds, which local work never moves. */
export const servedNamesOf = (
  file: FileRow | null,
): Pick<FileRow, 'acceptedPath' | 'trashPath'> => ({
  acceptedPath: file?.acceptedPath ?? null,
  ...(file?.trashPath !== undefined && { trashPath: file.trashPath }),
});

/**
 * Whether a draft with the mark of a deletion would hide its note when the note
 * is live. One that waits for Needs attention hides nothing.
 */
export const hidesNote = (draft: DraftRow): boolean =>
  draft.deleted && !canHoldLostWords(draft);

/**
 * Makes the drafts of a note live with the note. A page can write its draft
 * after the deletion arrived, and the draft then has the mark of it.
 */
export const showDrafts = async (
  ctx: LocalStoreContext,
  { accountId, workspaceId, fileId }: Omit<DocumentKey, 'serverOrigin'>,
): Promise<void> => {
  for (const draft of await draftsOfFile(ctx, accountId, workspaceId, fileId))
    if (hidesNote(draft))
      await ctx.tables.drafts.put({ ...draft, deleted: false });
};

/**
 * Shows a note live again that the server restored while a rename of this
 * device waits. The feed leaves a note with such work as it is, and only the
 * deletion of the server had put this one in Trash.
 */
export const showRestored = async (
  ctx: LocalStoreContext,
  accountId: string,
  workspaceId: string,
  fileId: string,
): Promise<void> => {
  const stored: unknown = await ctx.tables.acceptedFiles.get([
    ctx.serverOrigin,
    accountId,
    workspaceId,
    fileId,
  ]);
  if (stored === undefined) return;
  const file = validateAcceptedFile(stored);
  if (file.deleted && (await localVersion(ctx, file))?.deleted === false) {
    await ctx.tables.acceptedFiles.put({ ...file, deleted: false });
    await showDrafts(ctx, file);
  }
};
