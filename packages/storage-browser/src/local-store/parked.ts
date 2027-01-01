/**
 * The parked saves of the queue.
 *
 * A parked save is a queue entry that the server refused for good. The server
 * holds no revision of it, so no later save may name it as a parent, and a
 * later save that carries all of its work makes its row in Needs attention
 * stale. The rule of which save supersedes which lives in
 * `@tidynotebook/sync` (`supersededSaves`). This module applies it inside the
 * transaction of the caller: `markConflict` and `acknowledge` of `queue.ts`.
 */
import type { RevisionInput } from '@tidynotebook/core';
import type { Draft, LocalChange } from '@tidynotebook/sync';
import { supersededSaves } from '@tidynotebook/sync';
import { observedCovers } from '@tidynotebook/note-document';
import { partitionRange, type QueueRow } from '../database.ts';
import {
  validateCheckpoint,
  validateQueueRow,
  validateRecovery,
} from '../migrations.ts';
import { forgetKeptText } from './reviews.ts';
import {
  forgetMutationWork,
  parentOfNextSave,
  type LocalStoreContext,
} from './shared.ts';

/** Every queue row of one partition, in submission order. */
export async function queueRowsOf(
  ctx: LocalStoreContext,
  accountId: string,
  workspaceId: string,
): Promise<QueueRow[]> {
  const range = partitionRange(ctx.serverOrigin, accountId, workspaceId);
  const rows: unknown[] = await ctx.tables.queue
    .where('[serverOrigin+accountId+workspaceId+sequence]')
    .between(range.lower, range.upper, true, true)
    .toArray();
  return rows.map((row: unknown) => validateQueueRow(row));
}

/**
 * The deletion that a new save on `parentId` ends, or `null`.
 *
 * The server refused the restore of the note, so the save builds on the
 * deletion itself and brings the note back in its place.
 */
export async function deletionToEnd(
  ctx: LocalStoreContext,
  accountId: string,
  workspaceId: string,
  fileId: string,
  parentId: string | null,
): Promise<string | null> {
  if (parentId === null) return null;
  const rows = await queueRowsOf(ctx, accountId, workspaceId);
  const isRefusedRestore = rows.some(
    ({ state, input }) =>
      state === 'conflict' &&
      input.revisions.some(
        (revision) =>
          revision.fileId === fileId && revision.restoredFrom === parentId,
      ),
  );
  return isRefusedRestore ? parentId : null;
}

/** The parent of the next save of a working copy, and the deletion it ends. */
export async function placeOfNextSave(
  ctx: LocalStoreContext,
  { accountId, workspaceId, fileId, deleted }: Draft,
  anchor: string | null,
): Promise<{ parentId: string | null; restoredFrom: string | null }> {
  const parentId = await parentOfNextSave(ctx, accountId, workspaceId, anchor);
  const restoredFrom =
    deleted || parentId === anchor
      ? null
      : await deletionToEnd(ctx, accountId, workspaceId, fileId, parentId);
  return { parentId, restoredFrom };
}

/**
 * Moves each unsent save off the revisions of one parked save.
 *
 * A save that waits with no frozen digest and names a parked revision as a
 * parent takes the nearest revision of its chain that is not parked, and the
 * head that the parked save named, which can be older than that parent (see
 * `advanceFollowers` in `placed-saves.ts`). Its checkpoint names the same parent,
 * so the local record states the request. The save after a parked restore is
 * the restore from then on. A save whose digest is frozen keeps
 * its body. The caller has already marked the save parked, and runs inside a
 * transaction that covers the queue and the checkpoints.
 */
async function moveChildrenOffParked(
  ctx: LocalStoreContext,
  parked: QueueRow,
): Promise<LocalChange[]> {
  const { serverOrigin, tables } = ctx;
  const { accountId, workspaceId } = parked;
  const parkedRevisions = new Map(
    parked.input.revisions.map(({ id, restoredFrom }) => [id, restoredFrom]),
  );
  const changes: LocalChange[] = [];
  for (const row of await queueRowsOf(ctx, accountId, workspaceId)) {
    if (row.mutationId === parked.mutationId) continue;
    if (row.state !== 'pending' || row.digest !== null) continue;
    if (
      !row.input.revisions.some((revision) =>
        revision.parents.some((parent) => parkedRevisions.has(parent)),
      )
    )
      continue;
    const expectedHeads = { ...row.input.expectedHeads };
    const revisions: RevisionInput[] = [];
    for (const revision of row.input.revisions) {
      const parent = revision.parents[0] ?? null;
      if (parent === null || !parkedRevisions.has(parent)) {
        revisions.push(revision);
        continue;
      }
      const moved = await parentOfNextSave(ctx, accountId, workspaceId, parent);
      const parents = moved === null ? [] : [moved];
      const ended = parkedRevisions.get(parent) ?? null;
      const own =
        revision.restoredFrom === parent ? null : revision.restoredFrom;
      revisions.push({
        ...revision,
        parents,
        restoredFrom:
          !revision.deleted && ended !== null && ended === moved ? ended : own,
      });
      expectedHeads[revision.fileId] =
        parked.input.expectedHeads[revision.fileId] ?? null;
      const stored: unknown = await tables.checkpoints.get([
        serverOrigin,
        accountId,
        workspaceId,
        revision.id,
      ]);
      if (stored !== undefined)
        await tables.checkpoints.put({
          ...validateCheckpoint(stored),
          parents,
        });
    }
    await tables.queue.put({
      ...row,
      input: { ...row.input, expectedHeads, revisions },
    });
    changes.push({
      accountId,
      workspaceId,
      fileId: row.input.revisions[0]?.fileId ?? null,
      kind: 'queue',
    });
  }
  return changes;
}

/**
 * Whether the person already took back each deletion of one parked save. Its
 * restore waits in the queue, so nobody must decide on the deletion.
 */
async function isTakenBack(
  ctx: LocalStoreContext,
  { accountId, workspaceId, input }: QueueRow,
): Promise<boolean> {
  if (!input.revisions.every((revision) => revision.deleted)) return false;
  const rows = await queueRowsOf(ctx, accountId, workspaceId);
  const ended = new Set(
    rows.flatMap((row) =>
      row.input.revisions.map((revision) => revision.restoredFrom),
    ),
  );
  return input.revisions.every((revision) => ended.has(revision.id));
}

/**
 * Gives the deletion that a removed restore ended to the refused save that
 * replaces it, so Retry and Discard of that save know that the note is in Trash
 * on the server.
 */
async function keepEndedDeletion(
  { serverOrigin, tables }: LocalStoreContext,
  { accountId, workspaceId, mutationId }: QueueRow,
  removed: readonly QueueRow[],
): Promise<void> {
  const ended = new Map(
    removed.flatMap(({ input }) =>
      input.revisions.flatMap(({ fileId, restoredFrom }) =>
        restoredFrom === null ? [] : [[fileId, restoredFrom] as const],
      ),
    ),
  );
  if (ended.size === 0) return;
  const stored: unknown = await tables.queue.get([
    serverOrigin,
    accountId,
    workspaceId,
    mutationId,
  ]);
  if (stored === undefined) return;
  const row = validateQueueRow(stored);
  await tables.queue.put({
    ...row,
    input: {
      ...row.input,
      revisions: row.input.revisions.map((revision) => ({
        ...revision,
        restoredFrom:
          revision.restoredFrom ?? ended.get(revision.fileId) ?? null,
      })),
    },
  });
}

/** Removes each parked save that one later save supersedes. */
export async function dropSupersededSaves(
  ctx: LocalStoreContext,
  later: QueueRow,
): Promise<LocalChange[]> {
  const { accountId, workspaceId } = later;
  const rows = await queueRowsOf(ctx, accountId, workspaceId);
  const superseded = new Set(
    supersededSaves(
      later.input,
      rows.map((row) => ({
        accountId: row.accountId,
        input: row.input,
        state: row.state,
        digest: row.digest,
        errorCode: row.errorCode,
      })),
      observedCovers,
    ),
  );
  const removed = rows.filter((row) => superseded.has(row.mutationId));
  if (removed.length === 0) return [];
  if (later.state === 'conflict') await keepEndedDeletion(ctx, later, removed);
  return dropParkedSaves(ctx, later, removed);
}

/**
 * Removes parked saves of one workspace that nobody must decide on.
 *
 * Each entry, its checkpoints and its kept text leave together, and each
 * working copy that named one of its checkpoints moves to the nearest one that
 * stays. Another save holds every insertion and deletion of it, or it is a
 * deletion, so no word leaves with it. The caller runs inside a transaction
 * that covers the queue, the checkpoints, the accepted files, the drafts, the
 * recovery area and the Reviews.
 */
async function dropParkedSaves(
  ctx: LocalStoreContext,
  { accountId, workspaceId }: Pick<QueueRow, 'accountId' | 'workspaceId'>,
  parked: readonly QueueRow[],
): Promise<LocalChange[]> {
  const { serverOrigin, tables } = ctx;
  const mutationIds = new Set(parked.map((row) => row.mutationId));
  const changes: LocalChange[] = [];
  for (const row of parked) {
    await tables.queue.delete([
      serverOrigin,
      accountId,
      workspaceId,
      row.mutationId,
    ]);
    changes.push(
      ...(await forgetMutationWork(
        ctx,
        accountId,
        workspaceId,
        row.mutationId,
        row.input.revisions,
        'follow',
      )),
    );
    changes.push({
      accountId,
      workspaceId,
      fileId: row.input.revisions[0]?.fileId ?? null,
      kind: 'queue',
    });
  }
  const range = partitionRange(serverOrigin, accountId, workspaceId);
  const kept: unknown[] = await tables.recovery
    .where('[serverOrigin+accountId+workspaceId+recoveryId]')
    .between(range.lower, range.upper, true, true)
    .toArray();
  for (const value of kept) {
    const record = validateRecovery(value);
    if (record.mutationId === null || !mutationIds.has(record.mutationId))
      continue;
    changes.push(...(await forgetKeptText(ctx, record)));
  }
  return changes;
}

/**
 * Leaves no later save on a parked one, and no parked save that nobody must
 * decide on. The newest refused text of a note stands for the ones it carries.
 * The caller runs inside the transaction that parks the save.
 */
export async function settleParked(
  ctx: LocalStoreContext,
  parked: QueueRow,
): Promise<LocalChange[]> {
  const takenBack = await isTakenBack(ctx, parked);
  const moved = await moveChildrenOffParked(ctx, parked);
  const dropped = takenBack
    ? await dropParkedSaves(ctx, parked, [parked])
    : await dropSupersededSaves(ctx, parked);
  return [...moved, ...dropped];
}
