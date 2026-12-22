import { LocalStorageError, type LocalStore } from '@tidynotebook/sync';
import { guard, partitionRange, type DraftRow } from '../../database.ts';
import {
  validateAcceptedFile,
  validateDraft,
  validateQueueRow,
  validateRecovery,
} from '../../migrations.ts';
import { draftsOfFile, type LocalStoreContext } from '../shared.ts';

type DraftRecovery = NonNullable<Parameters<LocalStore['dropDraft']>[3]>;

/** Refuses a recovery that read another state of the draft. */
function assertUnchanged(
  draft: DraftRow,
  expected: DraftRecovery['expected'],
): void {
  const expectedVector = expected.documentVector ?? null;
  const currentVector = draft.documentVector ?? null;
  const vectorChanged =
    expectedVector === null
      ? currentVector !== null
      : currentVector === null ||
        expectedVector.length !== currentVector.length ||
        expectedVector.some((byte, index) => currentVector[index] !== byte);
  if (
    expected.accountId !== draft.accountId ||
    expected.workspaceId !== draft.workspaceId ||
    expected.workingCopyId !== draft.workingCopyId ||
    expected.fileId !== draft.fileId ||
    expected.sequence !== draft.sequence ||
    expected.text !== draft.text ||
    expected.path !== draft.path ||
    expected.baseRevisionId !== draft.baseRevisionId ||
    expected.deleted !== draft.deleted ||
    vectorChanged
  )
    throw new LocalStorageError(
      'stale',
      'the draft changed before recovery completed',
    );
}

/** Keeps the text of a draft in the recovery area before the draft goes. */
async function keepDraft(
  ctx: LocalStoreContext,
  draft: DraftRow,
  recovery: DraftRecovery,
): Promise<void> {
  const { serverOrigin, tables, nowIso } = ctx;
  const { accountId, workspaceId } = draft;
  assertUnchanged(draft, recovery.expected);
  await tables.recovery.put(
    validateRecovery({
      serverOrigin,
      accountId,
      workspaceId,
      recoveryId: recovery.recoveryId,
      fileId: draft.fileId,
      path: draft.path,
      text: recovery.text ?? draft.text,
      reason: 'stale_draft',
      code: null,
      noteRefusal: null,
      mutationId: null,
      createdAt: nowIso(),
    }),
  );
}

/**
 * Gives the next open of a note to its accepted head, and answers whether it
 * did.
 *
 * A stale draft kept the old local head while the feed moved
 * the accepted head. Once its owner discards the last working
 * copy, with no queued version left, the accepted head owns the
 * next open. Otherwise a clean editor would save over the old
 * local head and create a new version for already accepted text.
 */
async function handOffToAccepted(
  ctx: LocalStoreContext,
  draft: DraftRow,
): Promise<boolean> {
  const { serverOrigin, tables, nowIso } = ctx;
  const { accountId, workspaceId } = draft;
  const remaining = await draftsOfFile(
    ctx,
    accountId,
    workspaceId,
    draft.fileId,
  );
  const queued: unknown[] = await tables.queue
    .where('[serverOrigin+accountId+workspaceId+sequence]')
    .between(
      partitionRange(serverOrigin, accountId, workspaceId).lower,
      partitionRange(serverOrigin, accountId, workspaceId).upper,
      true,
      true,
    )
    .toArray();
  const pending = queued.some((row) =>
    validateQueueRow(row).input.revisions.some(
      (revision) => revision.fileId === draft.fileId,
    ),
  );
  const held: unknown = await tables.acceptedFiles.get([
    serverOrigin,
    accountId,
    workspaceId,
    draft.fileId,
  ]);
  if (remaining.length === 0 && !pending && held !== undefined) {
    const file = validateAcceptedFile(held);
    if (
      file.acceptedHeadRevisionId !== null &&
      file.acceptedPath !== null &&
      !file.deleted &&
      (file.localHeadRevisionId !== file.acceptedHeadRevisionId ||
        file.path !== file.acceptedPath)
    ) {
      await tables.acceptedFiles.put({
        ...file,
        path: file.acceptedPath,
        localHeadRevisionId: file.acceptedHeadRevisionId,
        updatedAt: nowIso(),
      });
      return true;
    }
  }
  return false;
}

export async function dropDraft(
  ctx: LocalStoreContext,
  accountId: string,
  workspaceId: string,
  workingCopyId: string,
  recovery?: Parameters<LocalStore['dropDraft']>[3],
): Promise<void> {
  const { serverOrigin, db, tables, publish } = ctx;
  const removed = await guard('removing a draft', () =>
    db.transaction(
      'rw',
      [tables.drafts, tables.acceptedFiles, tables.queue, tables.recovery],
      async (): Promise<{ fileId: string; handedOff: boolean } | null> => {
        const stored: unknown = await tables.drafts.get([
          serverOrigin,
          accountId,
          workspaceId,
          workingCopyId,
        ]);
        if (stored === undefined) return null;
        const draft = validateDraft(stored);
        if (recovery !== undefined) await keepDraft(ctx, draft, recovery);
        await tables.drafts.delete([
          serverOrigin,
          accountId,
          workspaceId,
          workingCopyId,
        ]);
        const handedOff = await handOffToAccepted(ctx, draft);
        return { fileId: draft.fileId, handedOff };
      },
    ),
  );
  if (removed === null) return;
  publish({
    accountId,
    workspaceId,
    fileId: removed.fileId,
    kind: 'draft',
  });
  if (recovery !== undefined)
    publish({
      accountId,
      workspaceId,
      fileId: removed.fileId,
      kind: 'conflict',
    });
  if (removed.handedOff)
    publish({
      accountId,
      workspaceId,
      fileId: removed.fileId,
      kind: 'file',
    });
}
