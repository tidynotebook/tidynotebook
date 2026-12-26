import type { FileRow } from '../database.ts';
import { validateAcceptedFile } from '../migrations.ts';
import { localVersion, type LocalStoreContext } from './shared.ts';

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
  if (file.deleted && (await localVersion(ctx, file))?.deleted === false)
    await ctx.tables.acceptedFiles.put({ ...file, deleted: false });
};
