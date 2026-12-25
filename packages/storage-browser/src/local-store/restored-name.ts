import { validateAcceptedFile } from '../migrations.ts';
import { localVersion, type LocalStoreContext } from './shared.ts';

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
