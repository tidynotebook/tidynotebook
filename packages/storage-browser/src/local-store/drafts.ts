/**
 * The drafts area of the local store.
 *
 * A draft is recovery data, not a server version. A draft save is one short
 * transaction, so recovery state becomes durable promptly: it writes one draft
 * record and reads the file row only to keep a deletion that the store already
 * holds. `readCachedNote` reconciles a draft with the accepted head and the
 * local head, and drops a draft that says nothing the accepted head does not
 * already say.
 */
import { documentStateVector } from '@tidynotebook/note-document';
import type { Draft, LocalStore } from '@tidynotebook/sync';
import { guard, type DraftRow } from '../database.ts';
import { validateAcceptedFile, validateDraft } from '../migrations.ts';
import { readDocumentRow, refuseMissing } from './documents.ts';
import { readCachedNote } from './drafts/cached-note.ts';
import { dropDraft } from './drafts/drop-draft.ts';
import {
  draftRow,
  localVersion,
  statedPath,
  storedCursor,
  type LocalStoreContext,
} from './shared.ts';

export type DraftsSlice = Pick<
  LocalStore,
  'saveDraft' | 'readDraft' | 'readCachedNote' | 'rebaseDraft' | 'dropDraft'
>;

/**
 * Refuses the draft of an open editor after the data of its account left this
 * device. A missing document alone says too little, because a note that is
 * deleted for good loses it too, and its last words must stay.
 */
async function refuseAfterClear(
  ctx: LocalStoreContext,
  { accountId, workspaceId, fileId }: Draft,
): Promise<void> {
  if ((await storedCursor(ctx, accountId, workspaceId)) !== null) return;
  const document: unknown = await ctx.tables.documents.get([
    ctx.serverOrigin,
    accountId,
    workspaceId,
    fileId,
  ]);
  if (document === undefined) refuseMissing(null);
}

/**
 * Moves one draft to the accepted head. The caller runs inside a transaction
 * that covers the drafts, the files, the versions and the documents.
 */
async function rebasedDraft(
  ctx: LocalStoreContext,
  accountId: string,
  workspaceId: string,
  workingCopyId: string,
): Promise<DraftRow | null> {
  const { serverOrigin, tables, nowIso } = ctx;
  const stored: unknown = await tables.drafts.get([
    serverOrigin,
    accountId,
    workspaceId,
    workingCopyId,
  ]);
  if (stored === undefined) return null;
  const draft = validateDraft(stored);
  const storedFile: unknown = await tables.acceptedFiles.get([
    serverOrigin,
    accountId,
    workspaceId,
    draft.fileId,
  ]);
  if (storedFile === undefined) return null;
  const file = validateAcceptedFile(storedFile);
  const local = await localVersion(ctx, file);
  // On the accepted head, a path that this device only carried
  // would undo a rename of another device.
  const carried =
    draft.path === file.path && (local === null || local.accepted);
  const document = await readDocumentRow(tables, draft);
  const next: DraftRow = {
    ...draft,
    path: (carried ? file.acceptedPath : null) ?? draft.path,
    baseRevisionId: file.acceptedHeadRevisionId,
    // The draft keeps its text and drops its old local parent, so
    // the next checkpoint names the accepted head the server has.
    lastCheckpointId: null,
    seenVector: document === null ? null : documentStateVector(document.bytes),
    savedAt: nowIso(),
  };
  await tables.drafts.put(next);
  return next;
}

export function createDraftsSlice(ctx: LocalStoreContext): DraftsSlice {
  const { serverOrigin, db, tables, publish } = ctx;

  /** The editor view of a stored draft. */
  const draftOf = (row: DraftRow): Draft => ({
    accountId: row.accountId,
    workspaceId: row.workspaceId,
    workingCopyId: row.workingCopyId,
    fileId: row.fileId,
    baseRevisionId: row.baseRevisionId,
    text: row.text,
    path: row.path,
    deleted: row.deleted,
    sequence: row.sequence,
    ...(row.documentVector === null || row.documentVector === undefined
      ? {}
      : { documentVector: row.documentVector }),
  });

  return {
    async saveDraft(draft: Draft, wasStored = false): Promise<void> {
      await guard('saving a draft', () =>
        db.transaction(
          'rw',
          [
            tables.drafts,
            tables.acceptedFiles,
            tables.checkpoints,
            tables.documents,
            tables.cursors,
          ],
          async () => {
            if (wasStored) await refuseAfterClear(ctx, draft);
            const stored: unknown = await tables.drafts.get([
              serverOrigin,
              draft.accountId,
              draft.workspaceId,
              draft.workingCopyId,
            ]);
            const current = stored === undefined ? null : validateDraft(stored);
            // A save that arrives after a newer one must not undo it.
            if (current !== null && current.sequence > draft.sequence) return;
            // A draft never states a file live that the store holds as
            // deleted. The text is kept, because a draft is recovery data,
            // but the tombstone stays until a restore clears it.
            const storedFile: unknown = await tables.acceptedFiles.get([
              serverOrigin,
              draft.accountId,
              draft.workspaceId,
              draft.fileId,
            ]);
            const file =
              storedFile === undefined
                ? null
                : validateAcceptedFile(storedFile);
            const deleted =
              draft.deleted ||
              (current?.deleted ?? false) ||
              (file?.deleted ?? false);
            const path = await statedPath(
              ctx,
              file,
              draft,
              current?.lastCheckpointId ?? draft.baseRevisionId,
            );
            await tables.drafts.put(
              draftRow(
                ctx,
                { ...draft, path, deleted },
                current?.lastCheckpointId ?? null,
              ),
            );
          },
        ),
      );
      publish({
        accountId: draft.accountId,
        workspaceId: draft.workspaceId,
        fileId: draft.fileId,
        kind: 'draft',
      });
    },

    readDraft(
      accountId: string,
      workspaceId: string,
      workingCopyId: string,
    ): Promise<Draft | null> {
      return guard('reading a draft', () =>
        db.transaction('r', tables.drafts, async () => {
          const stored: unknown = await tables.drafts.get([
            serverOrigin,
            accountId,
            workspaceId,
            workingCopyId,
          ]);
          return stored === undefined ? null : draftOf(validateDraft(stored));
        }),
      );
    },

    readCachedNote: (accountId, workspaceId, fileId) =>
      readCachedNote(ctx, accountId, workspaceId, fileId),

    async rebaseDraft(
      accountId: string,
      workspaceId: string,
      workingCopyId: string,
    ): Promise<void> {
      const rebased = await guard('rebasing a draft', () =>
        db.transaction(
          'rw',
          [
            tables.drafts,
            tables.acceptedFiles,
            tables.checkpoints,
            tables.documents,
            tables.documentUpdates,
          ],
          async () => rebasedDraft(ctx, accountId, workspaceId, workingCopyId),
        ),
      );
      if (rebased === null) return;
      publish({
        accountId,
        workspaceId,
        fileId: rebased.fileId,
        kind: 'draft',
      });
    },

    dropDraft: (accountId, workspaceId, workingCopyId, recovery) =>
      dropDraft(ctx, accountId, workspaceId, workingCopyId, recovery),
  };
}
