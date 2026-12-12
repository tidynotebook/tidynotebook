import { syncProtocolVersion, type FrozenTaskItem } from '@tidynotebook/core';
import type { StagedSnapshot } from '@tidynotebook/sync';
import { guard, partitionRange } from '../database.ts';
import { validateSnapshot, validateSnapshotItem } from '../migrations.ts';
import type { LocalStoreContext } from './shared.ts';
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

export function stageSnapshot(
  ctx: LocalStoreContext,
  accountId: string,
  workspaceId: string,
  token: string,
  revisionIds: readonly string[],
  cursor: string,
  owner: string,
  taskItems: readonly FrozenTaskItem[] = [],
  syncVersion: number = syncProtocolVersion,
): Promise<readonly string[]> {
  const { serverOrigin, db, tables, nowIso } = ctx;
  return guard('staging a snapshot', () =>
    db.transaction(
      'rw',
      [tables.stagedSnapshots, tables.snapshotItems, tables.stagedTasks],
      async (): Promise<readonly string[]> => {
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
        const wanted = new Set(revisionIds);
        const kept = new Set<string>();
        const now = Date.parse(nowIso());
        for (const plan of earlier) {
          const key = [serverOrigin, accountId, workspaceId, plan.token];
          const items = (
            await tables.snapshotItems
              .where('[serverOrigin+accountId+workspaceId+token]')
              .equals(key)
              .toArray()
          ).map((row: unknown) => validateSnapshotItem(row));
          // A plan of another engine can still fill, for example in a
          // handover of the lease during a pass. Its revisions serve this
          // plan as copies and the plan stays. A plan of this engine, of an
          // earlier release, or one that nobody finished for a long time
          // goes (record 0176).
          const owned = stagingOwnedBy(plan, owner, now);
          if (owned)
            await tables.stagedTasks
              .where('[serverOrigin+accountId+workspaceId+token]')
              .equals(key)
              .delete();
          if (owned)
            await tables.snapshotItems
              .where('[serverOrigin+accountId+workspaceId+token]')
              .equals(key)
              .delete();
          for (const item of items) {
            if (!wanted.has(item.revisionId) || kept.has(item.revisionId))
              continue;
            await tables.snapshotItems.put({ ...item, token });
            kept.add(item.revisionId);
          }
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
        });
        return revisionIds.filter((revisionId) => !kept.has(revisionId));
      },
    ),
  );
}
