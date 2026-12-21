import type { LegacyReceipt, LocalChange } from '@tidynotebook/sync';
import type { CheckpointRow } from '../../database.ts';
import { validateLegacySave } from '../../legacy-records.ts';
import { validateAcceptedFile, validateCheckpoint } from '../../migrations.ts';
import { legacyPartitionSaves } from '../legacy.ts';
import type { LocalStoreContext } from '../shared.ts';
import { keepSave } from './kept-work.ts';

/**
 * Settles one moved save with what the server says about it. The caller opens
 * the transaction.
 */
export async function settleSave(
  ctx: LocalStoreContext,
  accountId: string,
  mutationId: string,
  receipt: LegacyReceipt,
  changes: LocalChange[],
): Promise<void> {
  const { serverOrigin, tables, nowIso } = ctx;
  const stored: unknown = await tables.legacySaves
    .where('[serverOrigin+accountId+mutationId]')
    .equals([serverOrigin, accountId, mutationId])
    .first();
  if (stored === undefined) return;
  const save = validateLegacySave(stored);
  if (receipt.kind === 'absent') {
    await tables.legacySaves.put({
      ...save,
      state: 'pending',
      digest: null,
    });
    return;
  }
  if (receipt.kind === 'other-request') {
    await keepSave(ctx, new Map(), save, 'mutation_reused', changes);
    return;
  }
  // The server accepted this save before release 0.4 read the
  // answer. It is never sent again: its checkpoints become
  // accepted, and the snapshot after the upgrade brings the heads.
  // Release 0.4 sent a run of unsent saves as one request under the
  // first identity, so every moved save whose revisions the answer
  // names was accepted with it and settles too.
  const accepted = new Set(receipt.result.revisionIds);
  const covered = (
    await legacyPartitionSaves(ctx, accountId, save.workspaceId)
  ).filter(
    (candidate) =>
      candidate.mutationId === mutationId ||
      (candidate.revisions.length > 0 &&
        candidate.revisions.every((revision) => accepted.has(revision.id))),
  );
  const newest = new Map<string, CheckpointRow>();
  for (const moved of covered) {
    const rows: unknown[] = await tables.checkpoints
      .where('[serverOrigin+accountId+workspaceId+mutationId]')
      .equals([serverOrigin, accountId, save.workspaceId, moved.mutationId])
      .toArray();
    for (const row of rows) {
      const checkpoint = validateCheckpoint(row);
      if (!accepted.has(checkpoint.revisionId)) continue;
      await tables.checkpoints.put({ ...checkpoint, accepted: true });
      const seen = newest.get(checkpoint.fileId);
      if (seen === undefined || checkpoint.sequence > seen.sequence)
        newest.set(checkpoint.fileId, checkpoint);
    }
    await tables.legacySaves.delete([
      serverOrigin,
      accountId,
      save.workspaceId,
      moved.mutationId,
    ]);
  }
  for (const [fileId, checkpoint] of newest) {
    const file: unknown = await tables.acceptedFiles.get([
      serverOrigin,
      accountId,
      save.workspaceId,
      fileId,
    ]);
    if (file !== undefined)
      await tables.acceptedFiles.put({
        ...validateAcceptedFile(file),
        acceptedHeadRevisionId: checkpoint.revisionId,
        acceptedHeadDigest: checkpoint.digest,
        acceptedPath: checkpoint.deleted ? null : checkpoint.path,
        updatedAt: nowIso(),
      });
    changes.push({
      accountId,
      workspaceId: save.workspaceId,
      fileId,
      kind: 'file',
    });
  }
  await tables.receipts.put({
    serverOrigin,
    accountId,
    workspaceId: save.workspaceId,
    mutationId,
    revisionIds: [...receipt.result.revisionIds],
    cursor: receipt.result.cursor,
    acknowledgedAt: nowIso(),
  });
}
