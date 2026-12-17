import { syncProtocolVersion, type FrozenTaskItem } from '@tidynotebook/core';
import type { SnapshotFile, StagedSnapshot } from '@tidynotebook/sync';
import {
  guard,
  partitionRange,
  type SnapshotItemRow,
  type SnapshotRow,
  type Tables,
} from '../database.ts';
import { validateSnapshot, validateSnapshotItem } from '../migrations.ts';
import { storedCursor, type LocalStoreContext } from './shared.ts';
import { findHeldFiles, refuseOlderPlan } from './snapshot-held.ts';
import { stageTaskItems } from './task-mirror.ts';

/**
 * How long a staging plan of another engine can fill before a new staging
 * takes it over. A first sync ends far sooner, so a plan this old belongs to
 * a tab that closed during its pass.
 */
const abandonedStagingMs = 60 * 60 * 1000;

/**
 * Whether a new staging of `owner` can take over an earlier plan: move its
 * revisions and remove it (record 0176).
 */
export function stagingOwnedBy(
  plan: StagedSnapshot,
  owner: string,
  now: number,
): boolean {
  const planOwner = plan.owner ?? null;
  if (planOwner === null || planOwner === owner) return true;
  const created = Date.parse(plan.createdAt);
  return Number.isNaN(created) || now - created >= abandonedStagingMs;
}

/** The revisions to copy from an earlier plan in one read. */
const copyBatchSize = 64;

/** Removes the staged revisions and tasks of one plan. */
async function clearStagedRows(tables: Tables, plan: SnapshotRow) {
  const key = [plan.serverOrigin, plan.accountId, plan.workspaceId, plan.token];
  for (const table of [tables.stagedTasks, tables.snapshotItems])
    await table
      .where('[serverOrigin+accountId+workspaceId+token]')
      .equals(key)
      .delete();
}

/**
 * Removes the staged rows that no activation can use any more, in the
 * transaction that made `active` the accepted state.
 *
 * The staged rows are a second copy of every note. A plan with an earlier
 * cursor than the active one goes with them, whoever staged it. Its row stays
 * while another engine can still ask for its activation, which then reads as
 * incomplete. A plan of another engine at the same cursor can still activate,
 * so it stays complete.
 */
export async function clearSpentStaging(
  tables: Tables,
  active: SnapshotRow,
  plans: readonly SnapshotRow[],
  now: number,
): Promise<void> {
  await clearStagedRows(tables, active);
  for (const plan of plans) {
    if (
      plan.token === active.token ||
      plan.serverOrigin !== active.serverOrigin ||
      plan.accountId !== active.accountId ||
      plan.workspaceId !== active.workspaceId ||
      (plan.state === 'staging' &&
        (BigInt(plan.cursor) > BigInt(active.cursor) ||
          (plan.cursor === active.cursor &&
            !stagingOwnedBy(plan, active.owner ?? '', now))))
    )
      continue;
    await clearStagedRows(tables, plan);
    if (
      plan.state !== 'staging' ||
      stagingOwnedBy(plan, active.owner ?? '', now)
    )
      await tables.stagedSnapshots.delete([
        plan.serverOrigin,
        plan.accountId,
        plan.workspaceId,
        plan.token,
      ]);
  }
}

export async function stageSnapshot(
  ctx: LocalStoreContext,
  accountId: string,
  workspaceId: string,
  token: string,
  revisionIds: readonly string[],
  cursor: string,
  baseCursor: string | null,
  owner: string,
  taskItems: readonly FrozenTaskItem[] = [],
  syncVersion: number = syncProtocolVersion,
  served: readonly SnapshotFile[] = [],
): Promise<readonly string[]> {
  const { serverOrigin, db, tables, nowIso } = ctx;
  const found = await findHeldFiles(
    ctx,
    accountId,
    workspaceId,
    served,
    cursor,
    syncVersion,
  );
  return guard('staging a snapshot', () =>
    db.transaction(
      'rw',
      [
        tables.cursors,
        tables.stagedSnapshots,
        tables.snapshotItems,
        tables.stagedTasks,
      ],
      async (): Promise<readonly string[]> => {
        const stored = await storedCursor(
          ctx,
          accountId,
          workspaceId,
          syncVersion,
        );
        refuseOlderPlan(stored, baseCursor, cursor);
        const heldFiles =
          stored === baseCursor && found.cursor === baseCursor
            ? found.files
            : [];
        const held = new Set(heldFiles.map(({ revisionId }) => revisionId));
        const range = partitionRange(serverOrigin, accountId, workspaceId);
        // A revision is immutable, so a body that an earlier staging of
        // this workspace stored serves this one too. A reload during a
        // first sync, and a save that went first (record 0176), then
        // read only what is still missing.
        const earlier = (
          await tables.stagedSnapshots
            .where('[serverOrigin+accountId+workspaceId+token]')
            .between(range.lower, range.upper, true, true)
            .toArray()
        )
          .map((row: unknown) => validateSnapshot(row))
          .filter((plan) => plan.state === 'staging');
        const wanted = new Set(
          revisionIds.filter((revisionId) => !held.has(revisionId)),
        );
        const kept = new Set<string>();
        const now = Date.parse(nowIso());
        for (const plan of earlier) {
          // Each read of a key is one request, so an interrupted plan is asked
          // only for the rows that it stored.
          const missing = (
            await tables.snapshotItems
              .where('[serverOrigin+accountId+workspaceId+token]')
              .equals([serverOrigin, accountId, workspaceId, plan.token])
              .primaryKeys()
          ).flatMap((key: unknown) => {
            const id: unknown = Array.isArray(key) ? key[4] : undefined;
            return typeof id === 'string' && wanted.has(id) && !kept.has(id)
              ? [id]
              : [];
          });
          const items: SnapshotItemRow[] = [];
          for (let at = 0; at < missing.length; at += copyBatchSize)
            for (const row of await tables.snapshotItems.bulkGet(
              missing
                .slice(at, at + copyBatchSize)
                .map((id) => [
                  serverOrigin,
                  accountId,
                  workspaceId,
                  plan.token,
                  id,
                ]),
            ))
              if (row !== undefined) items.push(validateSnapshotItem(row));
          // A plan of another engine can still fill, for example in a
          // handover of the lease during a pass. Its revisions serve this
          // plan as copies and the plan stays. A plan of this engine, of an
          // earlier release, or one that nobody finished for a long time
          // goes (record 0176).
          const owned = stagingOwnedBy(plan, owner, now);
          if (owned) await clearStagedRows(tables, plan);
          await tables.snapshotItems.bulkPut(
            items.map((item) => ({ ...item, token })),
          );
          for (const item of items) kept.add(item.revisionId);
          if (owned && plan.token !== token)
            await tables.stagedSnapshots.delete([
              serverOrigin,
              accountId,
              workspaceId,
              plan.token,
            ]);
        }
        await stageTaskItems(
          tables,
          { serverOrigin, accountId, workspaceId },
          token,
          taskItems,
        );
        await tables.stagedSnapshots.put({
          syncVersion,
          taskCount: taskItems.length,
          serverOrigin,
          accountId,
          workspaceId,
          token,
          revisionIds: [...revisionIds],
          cursor,
          state: 'staging',
          createdAt: nowIso(),
          owner,
          baseCursor,
          heldFiles,
        });
        return [...wanted].filter((revisionId) => !kept.has(revisionId));
      },
    ),
  );
}
