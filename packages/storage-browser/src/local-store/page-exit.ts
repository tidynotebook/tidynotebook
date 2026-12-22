/** The write of note work that a page starts while it ends. */
import type { LocalStore } from '@tidynotebook/sync';
import { guard, type DocumentUpdateRow } from '../database.ts';
import type { LocalStoreContext } from './shared.ts';

/**
 * Builds the write of note work that completes without its page.
 *
 * Dexie commits after an answer of the database, which a page that ends does
 * not get. Here the transaction of the browser takes the write and its commit
 * before the call returns.
 */
export function createKeepNoteWork({
  serverOrigin,
  db,
  newId,
  publish,
}: Pick<
  LocalStoreContext,
  'serverOrigin' | 'db' | 'newId' | 'publish'
>): LocalStore['keepNoteWork'] {
  const table = 'documentUpdates';
  return (accountId, workspaceId, fileId, epoch, updates, writer) =>
    guard(
      'keeping the work of a note',
      () =>
        new Promise((resolve, reject) => {
          const write = db.backendDB().transaction(table, 'readwrite');
          write.oncomplete = () => resolve();
          write.onabort = () => reject(write.error);
          for (const bytes of updates) {
            const row: DocumentUpdateRow = {
              serverOrigin,
              accountId,
              workspaceId,
              fileId,
              updateId: newId(),
              epoch,
              bytes,
            };
            write.objectStore(table).put(row);
          }
          write.commit();
          publish({ accountId, workspaceId, fileId, kind: 'document', writer });
        }),
    );
}
