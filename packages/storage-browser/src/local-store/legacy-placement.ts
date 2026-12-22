/**
 * The placement area of the local store (record 0088).
 *
 * The upgrade from release 0.4 moves each queued save that holds text, and
 * marks each draft, because text becomes work only against the document that
 * the server holds. This area places that work when the document is here.
 *
 * Placement joins three texts with `recoverLegacyText` of
 * `@tidynotebook/note-document`: the text that the work started from, the text of
 * the work, and the text that the document holds now. The joined text becomes
 * work on the document, so an edit that another device made meanwhile stays.
 * A moved save keeps its identity, its revisions and its order, and returns
 * to the queue. Work that the three texts cannot place goes to the recovery
 * area in the same transaction that removes it, so nothing is lost and a
 * retry makes no copy (record 0084).
 */
import type {
  LegacyReceipt,
  LocalChange,
  LocalStore,
} from '@tidynotebook/sync';
import { guard, partitionRange } from '../database.ts';
import { placeDrafts } from './legacy-placement/drafts.ts';
import type { PlacementState } from './legacy-placement/kept-work.ts';
import { settleSave } from './legacy-placement/receipt.ts';
import { placeSaves } from './legacy-placement/saves.ts';
import type { LocalStoreContext } from './shared.ts';

type LegacySlice = Pick<LocalStore, 'settleLegacySave' | 'placeLegacyWork'>;

export function createLegacyPlacement(ctx: LocalStoreContext): LegacySlice {
  const { serverOrigin, db, tables, publish } = ctx;

  return {
    async settleLegacySave(
      accountId: string,
      mutationId: string,
      receipt: LegacyReceipt,
    ): Promise<void> {
      const changes: LocalChange[] = [];
      await guard('settling a save of an earlier version', () =>
        db.transaction(
          'rw',
          [
            tables.legacySaves,
            tables.queue,
            tables.checkpoints,
            tables.acceptedFiles,
            tables.drafts,
            tables.receipts,
            tables.recovery,
            tables.reviews,
          ],
          async () => settleSave(ctx, accountId, mutationId, receipt, changes),
        ),
      );
      for (const change of changes) publish(change);
    },

    async placeLegacyWork(
      accountId: string,
      workspaceId: string,
    ): Promise<{ readonly waiting: number }> {
      const range = partitionRange(serverOrigin, accountId, workspaceId);
      const changes: LocalChange[] = [];
      const waiting = await guard(
        'placing the work of an earlier version',
        () =>
          db.transaction(
            'rw',
            [
              tables.legacySaves,
              tables.legacyBases,
              tables.legacyDrafts,
              tables.queue,
              tables.checkpoints,
              tables.contents,
              tables.acceptedFiles,
              tables.drafts,
              tables.documents,
              tables.documentUpdates,
              tables.recovery,
              tables.reviews,
              tables.cursors,
            ],
            async (): Promise<number> => {
              // The upgrade removed every cursor, so a cursor here means that
              // a snapshot ran since then and brought every document it has.
              const cursor: unknown = await tables.cursors.get([
                serverOrigin,
                accountId,
                workspaceId,
              ]);
              const state: PlacementState = {
                snapshotRead: cursor !== undefined,
                blocked: new Set(),
                unplaced: new Set(),
                kept: new Map(),
                changes,
              };
              const saves = await placeSaves(
                ctx,
                accountId,
                workspaceId,
                state,
              );
              const drafts = await placeDrafts(
                ctx,
                accountId,
                workspaceId,
                state,
              );
              if (saves + drafts === 0) {
                await tables.legacyBases
                  .where('[serverOrigin+accountId+workspaceId+revisionId]')
                  .between(range.lower, range.upper, true, true)
                  .delete();
              }
              return saves + drafts;
            },
          ),
      );
      for (const change of changes) publish(change);
      return { waiting };
    },
  };
}
