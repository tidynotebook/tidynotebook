import { partitionRange } from '../../database.ts';
import { validateAcceptedFile, validateCheckpoint } from '../../migrations.ts';
import { lostTaskRows } from '../lost-task-rows.ts';
import { matchesPartition, type LocalStoreContext } from '../shared.ts';

/**
 * Deletes the unsent work of one partition and keeps what the server accepted.
 */
export async function clearWorkspaceWrites(
  ctx: LocalStoreContext,
  accountId: string,
  workspaceId: string,
): Promise<void> {
  const { serverOrigin, tables } = ctx;
  for (const row of await tables.acceptedFiles.toArray()) {
    const file = validateAcceptedFile(row);
    if (!matchesPartition(ctx, file, accountId, workspaceId)) continue;
    if (file.acceptedHeadRevisionId === null)
      await tables.acceptedFiles.delete([
        serverOrigin,
        accountId,
        workspaceId,
        file.fileId,
      ]);
    else
      await tables.acceptedFiles.put({
        ...file,
        localHeadRevisionId: null,
        path: file.acceptedPath ?? file.path,
        deleted: file.acceptedPath === null,
      });
  }
  const range = partitionRange(serverOrigin, accountId, workspaceId);
  const partitions = [
    tables.drafts.where('[serverOrigin+accountId+workspaceId+workingCopyId]'),
    tables.queue.where('[serverOrigin+accountId+workspaceId+mutationId]'),
    tables.taskQueue.where('[serverOrigin+accountId+workspaceId+mutationId]'),
    tables.documents.where('[serverOrigin+accountId+workspaceId+fileId]'),
    tables.documentUpdates.where(
      '[serverOrigin+accountId+workspaceId+fileId+updateId]',
    ),
    tables.recovery.where('[serverOrigin+accountId+workspaceId+recoveryId]'),
    tables.legacySaves.where('[serverOrigin+accountId+workspaceId+mutationId]'),
    tables.legacyDrafts.where(
      '[serverOrigin+accountId+workspaceId+workingCopyId]',
    ),
  ];
  for (const partition of partitions)
    await partition.between(range.lower, range.upper, true, true).delete();
  // The next snapshot brings each to-do that the server has.
  for (const { task } of await lostTaskRows(
    tables,
    serverOrigin,
    accountId,
    workspaceId,
  ))
    await tables.tasks.delete([serverOrigin, accountId, workspaceId, task.id]);
  for (const row of await tables.checkpoints.toArray()) {
    const checkpoint = validateCheckpoint(row);
    if (
      matchesPartition(ctx, checkpoint, accountId, workspaceId) &&
      !checkpoint.accepted
    )
      await tables.checkpoints.delete([
        serverOrigin,
        accountId,
        workspaceId,
        checkpoint.revisionId,
      ]);
  }
  await tables.cursors.delete([serverOrigin, accountId, workspaceId]);
}
