import type { LocalChange } from '@tidynotebook/sync';
import type { LegacySaveRow } from '../../database.ts';
import { recordRecoveryReview } from '../reviews.ts';
import { forgetMutationWork, type LocalStoreContext } from '../shared.ts';

/**
 * The code of kept work that placement could not join.
 *
 * The Needs attention list reads it as one sentence, like a refusal code of
 * the server.
 */
export const unplacedWorkCode = 'unplaced_work';

/** The record that last kept a text of one note in this placement run. */
export type KeptText = {
  readonly revisionId: string | null;
  readonly recoveryId: string;
};

/** What the placement of one partition carries from one piece to the next. */
export type PlacementState = {
  /** Whether a snapshot brought every document that the server has. */
  readonly snapshotRead: boolean;
  /** The files whose earlier work still waits. */
  readonly blocked: Set<string>;
  /** The files whose earlier work could not be joined. */
  readonly unplaced: Set<string>;
  readonly kept: Map<string, KeptText>;
  readonly changes: LocalChange[];
};

/**
 * Keeps one text in the recovery area.
 *
 * A text that follows the text last kept for the same note, in the same
 * chain of saves, replaces it in the same record, because it holds that
 * earlier work too. A text of another working copy gets its own record, so
 * no kept text is lost. The note offers Review of the kept text, so one
 * action reaches it (record 0087).
 */
export async function keep(
  ctx: LocalStoreContext,
  kept: Map<string, KeptText>,
  changes: LocalChange[],
  accountId: string,
  workspaceId: string,
  entry: {
    readonly fileId: string;
    readonly path: string;
    readonly text: string;
    readonly code: string;
    readonly mutationId: string | null;
    /** The revision this text is, or `null` for a draft. */
    readonly revisionId: string | null;
    /** The revision this text follows, or `null`. */
    readonly follows: string | null;
  },
): Promise<void> {
  const { serverOrigin, tables, nowIso, newId } = ctx;
  const earlier = kept.get(entry.fileId);
  const recoveryId =
    earlier !== undefined &&
    earlier.revisionId !== null &&
    earlier.revisionId === entry.follows
      ? earlier.recoveryId
      : newId();
  kept.set(entry.fileId, { revisionId: entry.revisionId, recoveryId });
  await tables.recovery.put({
    serverOrigin,
    accountId,
    workspaceId,
    recoveryId,
    fileId: entry.fileId,
    path: entry.path,
    text: entry.text,
    reason: 'save_refused',
    code: entry.code,
    // Work of release 0.4 that could not be placed is no refused note.
    noteRefusal: null,
    mutationId: entry.mutationId,
    createdAt: nowIso(),
  });
  await recordRecoveryReview(
    ctx,
    accountId,
    workspaceId,
    entry.fileId,
    recoveryId,
  );
  changes.push({
    accountId,
    workspaceId,
    fileId: entry.fileId,
    kind: 'review',
  });
}

/** Removes one moved save and the local work that only it held. */
export async function removeSave(
  ctx: LocalStoreContext,
  save: LegacySaveRow,
  changes: LocalChange[],
): Promise<void> {
  const { serverOrigin, tables } = ctx;
  await tables.legacySaves.delete([
    serverOrigin,
    save.accountId,
    save.workspaceId,
    save.mutationId,
  ]);
  changes.push(
    ...(await forgetMutationWork(
      ctx,
      save.accountId,
      save.workspaceId,
      save.mutationId,
      save.revisions,
      'stay',
    )),
  );
}

/** Keeps every text that one moved save changed, then removes the save. */
export async function keepSave(
  ctx: LocalStoreContext,
  kept: Map<string, KeptText>,
  save: LegacySaveRow,
  code: string,
  changes: LocalChange[],
): Promise<void> {
  for (const revision of save.revisions) {
    if (revision.content.kind !== 'markdown' || revision.deleted) continue;
    await keep(ctx, kept, changes, save.accountId, save.workspaceId, {
      fileId: revision.fileId,
      path: revision.path,
      text: revision.content.text,
      code,
      mutationId: save.mutationId,
      revisionId: revision.id,
      follows: revision.parents[0] ?? null,
    });
  }
  await removeSave(ctx, save, changes);
  changes.push({
    accountId: save.accountId,
    workspaceId: save.workspaceId,
    fileId: save.revisions[0]?.fileId ?? null,
    kind: 'conflict',
  });
}
