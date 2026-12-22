import { guard } from '../database.ts';
import { validateDocumentUpdate } from '../migrations.ts';
import { readStoredDocumentRow } from './documents.ts';
import type { LocalStoreContext } from './shared.ts';

/**
 * Removes the updates whose document is gone or has another generation, and
 * answers whether one was there. No read ever folds such a row, because every
 * other writer of an update writes its document first.
 */
export function removeStrayUpdates({
  db,
  tables,
}: Pick<LocalStoreContext, 'db' | 'tables'>): Promise<boolean> {
  return guard('removing work of a note that is gone', async () => {
    if ((await tables.documentUpdates.count()) === 0) return false;
    return db.transaction(
      'rw',
      [tables.documents, tables.documentUpdates],
      async () => {
        let removed = false;
        for (const stored of await tables.documentUpdates.toArray()) {
          const update = validateDocumentUpdate(stored);
          const row = await readStoredDocumentRow(tables, update);
          if (row?.epoch === update.epoch) continue;
          removed = true;
          await tables.documentUpdates.delete([
            update.serverOrigin,
            update.accountId,
            update.workspaceId,
            update.fileId,
            update.updateId,
          ]);
        }
        return removed;
      },
    );
  });
}
