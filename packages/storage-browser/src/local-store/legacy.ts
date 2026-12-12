import type { LocalStore, LegacySave } from '@tidynotebook/sync';
import {
  guard,
  partitionRange,
  accountRange,
  type LegacySaveRow,
} from '../database.ts';
import { validateLegacyDraft, validateLegacySave } from '../legacy-records.ts';
import type { LocalStoreContext } from './shared.ts';

/** The moved saves of one partition, in their order. */
export async function legacyPartitionSaves(
  ctx: LocalStoreContext,
  accountId: string,
  workspaceId: string,
): Promise<LegacySaveRow[]> {
  const { serverOrigin, tables } = ctx;
  const range = partitionRange(serverOrigin, accountId, workspaceId);
  const rows: unknown[] = await tables.legacySaves
    .where('[serverOrigin+accountId+workspaceId+sequence]')
    .between(range.lower, range.upper, true, true)
    .toArray();
  return rows.map((row: unknown) => validateLegacySave(row));
}

/** Every workspace of one account that still holds work to place. */
export async function legacyWorkspaces(
  ctx: LocalStoreContext,
  accountId: string,
): Promise<readonly string[]> {
  const range = accountRange(ctx.serverOrigin, accountId);
  const found = new Set<string>();
  const saves: unknown[] = await ctx.tables.legacySaves
    .where('[serverOrigin+accountId+mutationId]')
    .between(range.lower, range.upper, true, true)
    .toArray();
  for (const row of saves) found.add(validateLegacySave(row).workspaceId);
  const drafts: unknown[] = await ctx.tables.legacyDrafts
    .where('[serverOrigin+accountId+workspaceId+workingCopyId]')
    .between(range.lower, range.upper, true, true)
    .toArray();
  for (const row of drafts) found.add(validateLegacyDraft(row).workspaceId);
  return [...found];
}

export function createLegacySlice(
  ctx: LocalStoreContext,
): Pick<LocalStore, 'legacySaves' | 'settleLegacySave' | 'placeLegacyWork'> {
  const { serverOrigin, db, tables } = ctx;
  const placement = async () =>
    (await import('./legacy-placement.ts')).createLegacyPlacement(ctx);
  return {
    legacySaves(
      accountId: string,
      workspaceId: string,
    ): Promise<readonly LegacySave[]> {
      return guard('reading the saves of an earlier version', () =>
        db.transaction('r', tables.legacySaves, async () =>
          (await legacyPartitionSaves(ctx, accountId, workspaceId)).map(
            (save) => ({
              mutationId: save.mutationId,
              state: save.state,
              digest: save.digest,
            }),
          ),
        ),
      );
    },

    async settleLegacySave(...args) {
      return (await placement()).settleLegacySave(...args);
    },
    async placeLegacyWork(accountId, workspaceId) {
      // The engine asks on every cycle, and a store that never held release
      // 0.4 has nothing to place, so a read decides before any write opens.
      const range = partitionRange(serverOrigin, accountId, workspaceId);
      const held = await guard('reading the work of an earlier version', () =>
        db.transaction(
          'r',
          [tables.legacySaves, tables.legacyDrafts],
          async () =>
            (await tables.legacySaves
              .where('[serverOrigin+accountId+workspaceId+mutationId]')
              .between(range.lower, range.upper, true, true)
              .count()) +
            (await tables.legacyDrafts
              .where('[serverOrigin+accountId+workspaceId+workingCopyId]')
              .between(range.lower, range.upper, true, true)
              .count()),
        ),
      );
      if (held === 0) return { waiting: 0 };
      return (await placement()).placeLegacyWork(accountId, workspaceId);
    },
  };
}
