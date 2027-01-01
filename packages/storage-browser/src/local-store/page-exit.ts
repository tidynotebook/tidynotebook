/**
 * The write of note work that a page starts while it ends.
 *
 * Such a write can check nothing before it commits, so two later steps remove
 * a row that it should not have written: a page that still runs checks its own
 * rows, and the next open of the store removes the rows of a page that ended.
 */
import type { LocalStore } from '@tidynotebook/sync';
import { guard, type DocumentUpdateRow } from '../database.ts';
import { createExitCopyWriter, type ExitCopies } from './exit-copies.ts';
import type { LocalStoreContext } from './shared.ts';

type PageExitContext = Pick<
  LocalStoreContext,
  'serverOrigin' | 'db' | 'tables' | 'newId' | 'publish'
>;

/** Loads the check on demand, because the write at a page exit needs none. */
const strays = () => import('./stray-updates.ts');

/**
 * Commits updates of one note in one step, which needs no later answer.
 *
 * `started` runs when the write exists. A page that ends aborts its other
 * writes there and at no other place: WebKit tells no transaction about its
 * abort when the connection closes next and no later write is on the way.
 */
function commitUpdates(
  { db }: PageExitContext,
  rows: readonly DocumentUpdateRow[],
  started: () => void,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const table = 'documentUpdates';
    // Dexie commits after an answer of the database, which a page that ends
    // does not get. The browser takes this commit before the call returns.
    const write = db.backendDB().transaction(table, 'readwrite');
    write.oncomplete = () => resolve();
    write.onabort = () => reject(write.error);
    started();
    for (const row of rows) write.objectStore(table).put(row);
    write.commit();
  });
}

/** Builds the write, after it removes what an earlier page left behind. */
export function createKeepNoteWork(
  ctx: PageExitContext,
  abortAll: () => void,
  copies: ExitCopies,
): LocalStore['keepNoteWork'] {
  const { serverOrigin, newId, publish } = ctx;
  const writeCopy = createExitCopyWriter(copies, newId);
  strays()
    .then(({ removeStrayUpdates }) => removeStrayUpdates(ctx))
    .catch(() => {
      // The next open of the store tries again.
    });
  return (
    accountId,
    workspaceId,
    fileId,
    epoch,
    updates,
    writer,
    pageEnds,
    editor = {},
  ) =>
    guard('keeping the work of a note', async () => {
      const key = { serverOrigin, accountId, workspaceId, fileId };
      // The copy comes first, because it does not wait for the database.
      const isKept = writeCopy({ ...key, epoch }, updates, editor);
      const kept = commitUpdates(
        ctx,
        updates.map((bytes) => ({ ...key, updateId: newId(), epoch, bytes })),
        () => {
          if (pageEnds) abortAll();
        },
      );
      publish({ accountId, workspaceId, fileId, kind: 'document', writer });
      await kept;
      isKept();
      await (await strays()).settleKeptWork(ctx, key, epoch);
    });
}
