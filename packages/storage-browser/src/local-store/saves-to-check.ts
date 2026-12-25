/**
 * The saves that the server answered after the last complete read of the feed.
 *
 * Each start asks for them, so this code comes with the feed. The code for a
 * server that came back from a backup loads only when the server lost one.
 */
import type { FileVersion } from '@tidynotebook/core';
import { guard, partitionRange, type ReceiptRow } from '../database.ts';
import {
  validateCheckpoint,
  validateCursor,
  validateReceipt,
} from '../migrations.ts';
import type { LocalStoreContext } from './shared.ts';

/** The receipts of one workspace. The caller opens the transaction. */
export async function receiptsOf(
  { serverOrigin, tables }: LocalStoreContext,
  accountId: string,
  workspaceId: string,
): Promise<ReceiptRow[]> {
  const range = partitionRange(serverOrigin, accountId, workspaceId);
  const stored: unknown[] = await tables.receipts
    .where('[serverOrigin+accountId+workspaceId+mutationId]')
    .between(range.lower, range.upper, true, true)
    .toArray();
  return stored.map((row) => validateReceipt(row));
}

export function savesToCheck(
  ctx: LocalStoreContext,
  accountId: string,
  workspaceId: string,
): Promise<readonly FileVersion[]> {
  const { serverOrigin, db, tables } = ctx;
  return guard('finding the saves that the feed did not bring', () =>
    db.transaction(
      'r',
      [tables.receipts, tables.cursors, tables.checkpoints],
      async () => {
        const cursor: unknown = await tables.cursors.get([
          serverOrigin,
          accountId,
          workspaceId,
        ]);
        if (cursor === undefined) return [];
        const { currentAt } = validateCursor(cursor);
        const saves: FileVersion[] = [];
        for (const receipt of await receiptsOf(ctx, accountId, workspaceId)) {
          if (currentAt !== undefined && receipt.acknowledgedAt < currentAt)
            continue;
          const versions: unknown[] = await tables.checkpoints
            .where('[serverOrigin+accountId+workspaceId+mutationId]')
            .equals([serverOrigin, accountId, workspaceId, receipt.mutationId])
            .toArray();
          for (const stored of versions) {
            const { fileId, revisionId } = validateCheckpoint(stored);
            saves.push({ fileId, revisionId });
          }
        }
        return saves;
      },
    ),
  );
}
