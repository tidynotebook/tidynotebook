/**
 * The recovery area of the local store, and the private-data reset.
 *
 * The recovery table backs the Needs attention list: a kept copy is durable
 * change data that other views must learn about. `clearPrivateData` erases
 * one workspace partition or a whole account on sign-out, but keeps the
 * account-wide sign-out marker so reconnect sees it first.
 * `clearIdleAccounts` erases the partitions of absent accounts that hold no
 * work when another account signs in (record 0113).
 */
import type {
  LocalStore,
  RecoveryInput,
  RecoveryRecord,
} from '@tidynotebook/sync';
import { guard, partitionRange } from '../database.ts';
import { validateRecovery } from '../migrations.ts';
import { accessCopies } from './recovery/access-copies.ts';
import {
  clearAccountPartition,
  clearWorkspacePartition,
} from './recovery/clear-partition.ts';
import { clearWorkspaceWrites } from './recovery/clear-writes.ts';
import { clearIdlePartitions } from './recovery/idle-accounts.ts';
import { privateTables } from './recovery/private-tables.ts';
import { forgetReviews } from './reviews.ts';
import { writeRecovery, type LocalStoreContext } from './shared.ts';

export type RecoverySlice = Pick<
  LocalStore,
  | 'recover'
  | 'addRecovery'
  | 'removeRecovery'
  | 'clearPrivateData'
  | 'clearIdleAccounts'
  | 'workspaceAccessCopies'
  | 'clearWorkspaceAccess'
>;

export function createRecoverySlice(ctx: LocalStoreContext): RecoverySlice {
  const { serverOrigin, db, tables, publish } = ctx;

  return {
    workspaceAccessCopies(accountId, workspaceId) {
      return guard('reading work after workspace access changed', () =>
        db.transaction('r', privateTables(tables), async () =>
          accessCopies(ctx, accountId, workspaceId),
        ),
      );
    },

    async clearWorkspaceAccess(accountId, workspaceId, expected, removed) {
      const cleared = await guard(
        'clearing work after workspace access changed',
        () =>
          db.transaction('rw', privateTables(tables), async () => {
            const current = await accessCopies(ctx, accountId, workspaceId);
            if (JSON.stringify(current) !== JSON.stringify(expected))
              return false;
            if (removed)
              await clearWorkspacePartition(ctx, accountId, workspaceId);
            else await clearWorkspaceWrites(ctx, accountId, workspaceId);
            return true;
          }),
      );
      if (cleared)
        publish({
          accountId,
          workspaceId,
          fileId: null,
          kind: 'reset',
          accessReset: removed ? 'removed' : 'viewer',
        });
      return cleared;
    },
    recover(
      accountId: string,
      workspaceId: string,
    ): Promise<readonly RecoveryRecord[]> {
      return guard('reading the recovery area', () =>
        db.transaction('r', tables.recovery, async () => {
          const range = partitionRange(serverOrigin, accountId, workspaceId);
          const rows: unknown[] = await tables.recovery
            .where('[serverOrigin+accountId+workspaceId+createdAt]')
            .between(range.lower, range.upper, true, true)
            .toArray();
          return rows.map((row: unknown) => validateRecovery(row));
        }),
      );
    },

    async addRecovery(
      accountId: string,
      workspaceId: string,
      entry: RecoveryInput,
    ): Promise<RecoveryRecord> {
      const record = await guard('keeping a recovery copy', () =>
        db.transaction('rw', tables.recovery, () =>
          writeRecovery(ctx, accountId, workspaceId, entry),
        ),
      );
      // The Needs attention list reads this table, so a kept copy is a
      // durable change that other views must learn about.
      publish({
        accountId,
        workspaceId,
        fileId: record.fileId,
        kind: 'conflict',
      });
      return record;
    },

    async removeRecovery(
      accountId: string,
      workspaceId: string,
      recoveryId: string,
    ): Promise<void> {
      const removed = await guard('removing a recovery copy', () =>
        db.transaction(
          'rw',
          [tables.recovery, tables.reviews],
          async (): Promise<string | null> => {
            const stored: unknown = await tables.recovery.get([
              serverOrigin,
              accountId,
              workspaceId,
              recoveryId,
            ]);
            if (stored === undefined) return null;
            const record = validateRecovery(stored);
            await tables.recovery.delete([
              serverOrigin,
              accountId,
              workspaceId,
              recoveryId,
            ]);
            // No note may offer a comparison with text that is gone.
            await forgetReviews(
              ctx,
              accountId,
              workspaceId,
              record.fileId,
              recoveryId,
            );
            return record.fileId;
          },
        ),
      );
      if (removed === null) return;
      publish({ accountId, workspaceId, fileId: removed, kind: 'conflict' });
      publish({ accountId, workspaceId, fileId: removed, kind: 'review' });
    },

    async clearPrivateData(
      accountId: string,
      workspaceId?: string,
    ): Promise<void> {
      const clearedWorkspaces = await guard('clearing private local data', () =>
        db.transaction('rw', privateTables(tables), async () => {
          if (workspaceId === undefined) {
            return clearAccountPartition(ctx, accountId);
          } else {
            await clearWorkspacePartition(ctx, accountId, workspaceId);
            return [workspaceId];
          }
        }),
      );
      for (const clearedWorkspaceId of clearedWorkspaces)
        publish({
          accountId,
          workspaceId: clearedWorkspaceId,
          fileId: null,
          kind: 'reset',
        });
    },

    async clearIdleAccounts(
      signedInAccountId: string | null,
    ): Promise<readonly string[]> {
      const outcome = await guard('clearing the data of absent accounts', () =>
        db.transaction('rw', privateTables(tables), async () =>
          clearIdlePartitions(ctx, signedInAccountId),
        ),
      );
      for (const { accountId, workspaceId } of outcome.cleared)
        publish({ accountId, workspaceId, fileId: null, kind: 'reset' });
      return outcome.kept;
    },
  };
}
