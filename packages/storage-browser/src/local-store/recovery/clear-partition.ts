import { accountWide } from '@tidynotebook/sync';
import { partitionRange } from '../../database.ts';
import {
  validateLegacyBase,
  validateLegacyDraft,
  validateLegacySave,
} from '../../legacy-records.ts';
import {
  validateAcceptedFile,
  validateCheckpoint,
  validateContent,
  validateCursor,
  validateDocument,
  validateDocumentUpdate,
  validateDraft,
  validatePreference,
  validateQueueRow,
  validateReceipt,
  validateRecovery,
  validateReview,
  validateSnapshot,
  validateSnapshotItem,
} from '../../migrations.ts';
import {
  matchesAccount,
  matchesPartition,
  signOutMarkerName,
  type AccountRow,
  type LocalStoreContext,
} from '../shared.ts';

/** Deletes every private row of one workspace partition. */
export async function clearWorkspacePartition(
  ctx: LocalStoreContext,
  accountId: string,
  workspaceId: string,
): Promise<void> {
  const { serverOrigin, tables } = ctx;
  for (const table of [
    tables.tasks,
    tables.completions,
    tables.stagedTasks,
    tables.taskQueue,
    tables.taskReceipts,
    tables.taskLists,
    tables.taskMembers,
  ])
    await table
      .where('[serverOrigin+accountId+workspaceId]')
      .equals([serverOrigin, accountId, workspaceId])
      .delete();
  for (const row of await tables.drafts.toArray()) {
    const parsed = validateDraft(row);
    if (matchesPartition(ctx, parsed, accountId, workspaceId))
      await tables.drafts.delete([
        parsed.serverOrigin,
        parsed.accountId,
        parsed.workspaceId,
        parsed.workingCopyId,
      ]);
  }
  for (const row of await tables.checkpoints.toArray()) {
    const parsed = validateCheckpoint(row);
    if (matchesPartition(ctx, parsed, accountId, workspaceId))
      await tables.checkpoints.delete([
        parsed.serverOrigin,
        parsed.accountId,
        parsed.workspaceId,
        parsed.revisionId,
      ]);
  }
  for (const row of await tables.contents.toArray()) {
    const parsed = validateContent(row);
    if (matchesPartition(ctx, parsed, accountId, workspaceId))
      await tables.contents.delete([
        parsed.serverOrigin,
        parsed.accountId,
        parsed.workspaceId,
        parsed.digest,
      ]);
  }
  for (const row of await tables.acceptedFiles.toArray()) {
    const parsed = validateAcceptedFile(row);
    if (matchesPartition(ctx, parsed, accountId, workspaceId))
      await tables.acceptedFiles.delete([
        parsed.serverOrigin,
        parsed.accountId,
        parsed.workspaceId,
        parsed.fileId,
      ]);
  }
  for (const row of await tables.queue.toArray()) {
    const parsed = validateQueueRow(row);
    if (matchesPartition(ctx, parsed, accountId, workspaceId))
      await tables.queue.delete([
        parsed.serverOrigin,
        parsed.accountId,
        parsed.workspaceId,
        parsed.mutationId,
      ]);
  }
  for (const row of await tables.receipts.toArray()) {
    const parsed = validateReceipt(row);
    if (matchesPartition(ctx, parsed, accountId, workspaceId))
      await tables.receipts.delete([
        parsed.serverOrigin,
        parsed.accountId,
        parsed.workspaceId,
        parsed.mutationId,
      ]);
  }
  for (const row of await tables.stagedSnapshots.toArray()) {
    const parsed = validateSnapshot(row);
    if (matchesPartition(ctx, parsed, accountId, workspaceId))
      await tables.stagedSnapshots.delete([
        parsed.serverOrigin,
        parsed.accountId,
        parsed.workspaceId,
        parsed.token,
      ]);
  }
  for (const row of await tables.snapshotItems.toArray()) {
    const parsed = validateSnapshotItem(row);
    if (matchesPartition(ctx, parsed, accountId, workspaceId))
      await tables.snapshotItems.delete([
        parsed.serverOrigin,
        parsed.accountId,
        parsed.workspaceId,
        parsed.token,
        parsed.revisionId,
      ]);
  }
  await tables.cursors.delete([serverOrigin, accountId, workspaceId]);
  // The document of a note holds its text, and the work of release 0.4
  // holds text as well, so both leave with the partition.
  const range = partitionRange(serverOrigin, accountId, workspaceId);
  await tables.documents
    .where('[serverOrigin+accountId+workspaceId+fileId]')
    .between(range.lower, range.upper, true, true)
    .delete();
  await tables.documentUpdates
    .where('[serverOrigin+accountId+workspaceId+fileId+updateId]')
    .between(range.lower, range.upper, true, true)
    .delete();
  await tables.legacySaves
    .where('[serverOrigin+accountId+workspaceId+mutationId]')
    .between(range.lower, range.upper, true, true)
    .delete();
  await tables.legacyBases
    .where('[serverOrigin+accountId+workspaceId+revisionId]')
    .between(range.lower, range.upper, true, true)
    .delete();
  await tables.legacyDrafts
    .where('[serverOrigin+accountId+workspaceId+workingCopyId]')
    .between(range.lower, range.upper, true, true)
    .delete();
  // A Review names a checkpoint or kept text of the partition, which go
  // with it, so the event goes too.
  await tables.reviews
    .where('[serverOrigin+accountId+workspaceId+reviewId]')
    .between(range.lower, range.upper, true, true)
    .delete();
  for (const row of await tables.recovery.toArray()) {
    const parsed = validateRecovery(row);
    if (matchesPartition(ctx, parsed, accountId, workspaceId))
      await tables.recovery.delete([
        parsed.serverOrigin,
        parsed.accountId,
        parsed.workspaceId,
        parsed.recoveryId,
      ]);
  }
  // Workspace preferences go, but the account-wide sign-out marker stays:
  // reconnect must see it before any private content is restored.
  for (const row of await tables.preferences.toArray()) {
    const parsed = validatePreference(row);
    if (!matchesPartition(ctx, parsed, accountId, workspaceId)) continue;
    if (parsed.workspaceId === accountWide && parsed.name === signOutMarkerName)
      continue;
    await tables.preferences.delete([
      parsed.serverOrigin,
      parsed.accountId,
      parsed.workspaceId,
      parsed.name,
    ]);
  }
}

/** Deletes the account-wide settings of one account, keeping the marker. */
export async function clearAccountWideSettings(
  ctx: LocalStoreContext,
  accountId: string,
): Promise<void> {
  const { tables } = ctx;
  for (const row of await tables.preferences.toArray()) {
    const parsed = validatePreference(row);
    if (!matchesAccount(ctx, parsed, accountId)) continue;
    if (parsed.workspaceId !== accountWide) continue;
    if (parsed.name === signOutMarkerName) continue;
    await tables.preferences.delete([
      parsed.serverOrigin,
      parsed.accountId,
      parsed.workspaceId,
      parsed.name,
    ]);
  }
}

/** Deletes every workspace partition of one account, keeping the marker. */
export async function clearAccountPartition(
  ctx: LocalStoreContext,
  accountId: string,
): Promise<readonly string[]> {
  const { tables } = ctx;
  const workspaces = new Set<string>();
  const collect = (row: AccountRow): void => {
    if (matchesAccount(ctx, row, accountId)) workspaces.add(row.workspaceId);
  };
  for (const table of [
    tables.tasks,
    tables.completions,
    tables.stagedTasks,
    tables.taskQueue,
    tables.taskReceipts,
    tables.taskLists,
    tables.taskMembers,
  ])
    for (const row of await table.toArray()) collect(row);
  for (const row of await tables.drafts.toArray()) collect(validateDraft(row));
  for (const row of await tables.checkpoints.toArray())
    collect(validateCheckpoint(row));
  for (const row of await tables.contents.toArray())
    collect(validateContent(row));
  for (const row of await tables.acceptedFiles.toArray())
    collect(validateAcceptedFile(row));
  for (const row of await tables.queue.toArray())
    collect(validateQueueRow(row));
  for (const row of await tables.receipts.toArray())
    collect(validateReceipt(row));
  for (const row of await tables.stagedSnapshots.toArray())
    collect(validateSnapshot(row));
  for (const row of await tables.snapshotItems.toArray())
    collect(validateSnapshotItem(row));
  for (const row of await tables.cursors.toArray())
    collect(validateCursor(row));
  for (const row of await tables.recovery.toArray())
    collect(validateRecovery(row));
  for (const row of await tables.preferences.toArray())
    collect(validatePreference(row));
  for (const row of await tables.documents.toArray())
    collect(validateDocument(row));
  for (const row of await tables.documentUpdates.toArray())
    collect(validateDocumentUpdate(row));
  for (const row of await tables.legacySaves.toArray())
    collect(validateLegacySave(row));
  for (const row of await tables.legacyBases.toArray())
    collect(validateLegacyBase(row));
  for (const row of await tables.legacyDrafts.toArray())
    collect(validateLegacyDraft(row));
  for (const row of await tables.reviews.toArray())
    collect(validateReview(row));
  workspaces.delete(accountWide);
  for (const workspaceId of workspaces)
    await clearWorkspacePartition(ctx, accountId, workspaceId);
  await clearAccountWideSettings(ctx, accountId);
  return [...workspaces];
}
