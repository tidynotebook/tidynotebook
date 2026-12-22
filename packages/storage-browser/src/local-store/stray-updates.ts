import { LocalStorageError } from '@tidynotebook/sync';
import { guard } from '../database.ts';
import { validateDocumentUpdate } from '../migrations.ts';
import { readStoredDocumentRow, type DocumentKey } from './documents.ts';
import type { LocalStoreContext } from './shared.ts';

/**
 * Removes the updates whose document is gone or has another generation. No
 * read ever folds such a row, because every other writer of an update writes
 * its document first.
 */
export function removeStrayUpdates({
  db,
  tables,
}: Pick<LocalStoreContext, 'db' | 'tables'>): Promise<void> {
  return guard('removing work of a note that is gone', async () => {
    if ((await tables.documentUpdates.count()) === 0) return;
    await db.transaction(
      'rw',
      [tables.documents, tables.documentUpdates],
      async () => {
        for (const stored of await tables.documentUpdates.toArray()) {
          const update = validateDocumentUpdate(stored);
          const row = await readStoredDocumentRow(tables, update);
          if (row?.epoch === update.epoch) continue;
          await tables.documentUpdates.delete([
            update.serverOrigin,
            update.accountId,
            update.workspaceId,
            update.fileId,
            update.updateId,
          ]);
        }
      },
    );
  });
}

/** Removes stray updates, and refuses when the work of `key` was one. */
export async function settleKeptWork(
  ctx: Pick<LocalStoreContext, 'db' | 'tables'>,
  key: DocumentKey,
  epoch: number,
): Promise<void> {
  await removeStrayUpdates(ctx);
  if ((await readStoredDocumentRow(ctx.tables, key))?.epoch !== epoch)
    throw new LocalStorageError(
      'stale',
      'the document of this note is gone or has a new generation',
    );
}
