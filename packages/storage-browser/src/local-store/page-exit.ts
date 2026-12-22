/**
 * The write of note work that a page starts while it ends.
 *
 * Such a write can check nothing before it commits, so two later steps remove
 * a row that it should not have written: a page that still runs checks its own
 * rows, and the next open of the store removes the rows of a page that ended.
 */
import { LocalStorageError, type LocalStore } from '@tidynotebook/sync';
import { guard, type DocumentUpdateRow } from '../database.ts';
import type { LocalStoreContext } from './shared.ts';

type PageExitContext = Pick<
  LocalStoreContext,
  'serverOrigin' | 'db' | 'tables' | 'newId' | 'publish'
>;

/** Loads the check on demand, because the write at a page exit needs none. */
const removeStrays = async (ctx: PageExitContext): Promise<boolean> =>
  (await import('./stray-updates.ts')).removeStrayUpdates(ctx);

/** Commits updates of one note in one step, which needs no later answer. */
function commitUpdates(
  { db }: PageExitContext,
  rows: readonly DocumentUpdateRow[],
): Promise<void> {
  return new Promise((resolve, reject) => {
    const table = 'documentUpdates';
    // Dexie commits after an answer of the database, which a page that ends
    // does not get. The browser takes this commit before the call returns.
    const write = db.backendDB().transaction(table, 'readwrite');
    write.oncomplete = () => resolve();
    write.onabort = () => reject(write.error);
    for (const row of rows) write.objectStore(table).put(row);
    write.commit();
  });
}

/** Builds the write, after it removes what an earlier page left behind. */
export function createKeepNoteWork(
  ctx: PageExitContext,
  abortAll: () => void,
): LocalStore['keepNoteWork'] {
  const { serverOrigin, newId, publish } = ctx;
  removeStrays(ctx).catch(() => {
    // The next open of the store tries again.
  });
  return (accountId, workspaceId, fileId, epoch, updates, writer, pageEnds) =>
    guard('keeping the work of a note', async () => {
      const key = { serverOrigin, accountId, workspaceId, fileId };
      if (pageEnds) abortAll();
      const kept = commitUpdates(
        ctx,
        updates.map((bytes) => ({ ...key, updateId: newId(), epoch, bytes })),
      );
      publish({ accountId, workspaceId, fileId, kind: 'document', writer });
      await kept;
      if (await removeStrays(ctx))
        throw new LocalStorageError(
          'stale',
          'the document of this note is gone or has a new generation',
        );
    });
}
