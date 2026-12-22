import type { DocumentSave, RevisionInput } from '@tidynotebook/core';
import { readDocumentText } from '@tidynotebook/note-document';
import { partitionRange, type LegacySaveRow } from '../../database.ts';
import { validateRecovery } from '../../migrations.ts';
import {
  deletionSave,
  foldTextIntoDocument,
  readDocumentRow,
  writeDocumentRow,
} from '../documents.ts';
import { legacyPartitionSaves } from '../legacy.ts';
import { expectedHeadOfParent, type LocalStoreContext } from '../shared.ts';
import {
  keepSave,
  removeSave,
  unplacedWorkCode,
  type PlacementState,
} from './kept-work.ts';
import { baseTextOf, heldByServer, joinedText } from './texts.ts';

/** What placement decided for one moved save. */
type SavePlan =
  | { readonly kind: 'wait' }
  | { readonly kind: 'unplaced' }
  | {
      readonly kind: 'placed';
      /** The joined text of each revision, or `null` for no text. */
      readonly texts: readonly (string | null)[];
      /** Whether the server holds each note, by file. */
      readonly onServer: ReadonlyMap<string, boolean>;
    };

/**
 * Decides where the texts of one moved save belong, without a write.
 *
 * Each revision joins its base, its text, and the text of the document as
 * the earlier revisions of the same save leave it. A note that the server
 * holds and whose document is not here waits for the snapshot, and after
 * the snapshot it cannot be placed at all.
 */
async function planSave(
  ctx: LocalStoreContext,
  save: LegacySaveRow,
  snapshotRead: boolean,
  unplaced: ReadonlySet<string>,
): Promise<SavePlan> {
  const { serverOrigin, tables } = ctx;
  const { accountId, workspaceId } = save;
  const documentText = new Map<string, string>();
  const onServer = new Map<string, boolean>();
  const texts: (string | null)[] = [];
  for (const revision of save.revisions) {
    if (revision.content.kind !== 'markdown') {
      texts.push(null);
      continue;
    }
    const { fileId } = revision;
    if (unplaced.has(fileId)) return { kind: 'unplaced' };
    if (!documentText.has(fileId)) {
      const row = await readDocumentRow(tables, {
        serverOrigin,
        accountId,
        workspaceId,
        fileId,
      });
      const held =
        (await heldByServer(ctx, accountId, workspaceId, fileId)) ||
        (save.expectedHeads[fileId] ?? null) !== null;
      if (row === null && held)
        return snapshotRead ? { kind: 'unplaced' } : { kind: 'wait' };
      documentText.set(fileId, row === null ? '' : readDocumentText(row.bytes));
      onServer.set(fileId, held);
    }
    if (revision.deleted) {
      // A deletion states what the device had seen. The document holds work
      // that release 0.4 never saw when its text differs from the text that
      // the deletion was written over, and a deletion must not hide such
      // work (record 0083). The note then stays.
      const seen = await baseTextOf(
        ctx,
        accountId,
        workspaceId,
        revision.parents[0] ?? null,
      );
      if (seen === null || seen !== documentText.get(fileId))
        return { kind: 'unplaced' };
      texts.push(null);
      continue;
    }
    const joined = joinedText(
      await baseTextOf(
        ctx,
        accountId,
        workspaceId,
        revision.parents[0] ?? null,
      ),
      revision.content.text,
      documentText.get(fileId) ?? '',
    );
    if (joined === null) return { kind: 'unplaced' };
    documentText.set(fileId, joined);
    texts.push(joined);
  }
  return { kind: 'placed', texts, onServer };
}

/**
 * Writes the placed revisions of one moved save and queues it again.
 *
 * The save keeps its identity, its preconditions, and its order, so a later
 * save of the same note still follows it.
 */
async function queueSave(
  ctx: LocalStoreContext,
  save: LegacySaveRow,
  plan: Extract<SavePlan, { kind: 'placed' }>,
): Promise<void> {
  const { serverOrigin, tables } = ctx;
  const { accountId, workspaceId } = save;
  const revisions: RevisionInput[] = [];
  for (const [index, revision] of save.revisions.entries()) {
    const moved = { ...revision, parents: [...revision.parents] };
    if (revision.content.kind === 'attachment') {
      revisions.push({ ...moved, content: revision.content });
      continue;
    }
    const key = {
      serverOrigin,
      accountId,
      workspaceId,
      fileId: revision.fileId,
    };
    const noteExists = plan.onServer.get(revision.fileId) ?? true;
    let document: DocumentSave;
    if (revision.deleted) {
      document = await deletionSave(tables, key, noteExists);
    } else {
      const folded = await foldTextIntoDocument(
        tables,
        key,
        plan.texts[index] ?? '',
        noteExists,
      );
      await writeDocumentRow(tables, folded.row);
      document = folded.save;
    }
    revisions.push({ ...moved, content: { kind: 'markdown', document } });
  }
  // Each precondition names the accepted revision that the parent chain of
  // the note descends from, as a new save does (record 0073). A moved save
  // whose parent the server accepted in the meantime names that parent.
  const expectedHeads: Record<string, string | null> = {};
  for (const revision of save.revisions)
    if (!(revision.fileId in expectedHeads))
      expectedHeads[revision.fileId] = await expectedHeadOfParent(
        ctx,
        accountId,
        workspaceId,
        revision.parents[0] ?? null,
      );
  await tables.queue.put({
    serverOrigin,
    accountId,
    workspaceId,
    mutationId: save.mutationId,
    sequence: save.sequence,
    input: {
      workspaceId,
      mutationId: save.mutationId,
      deviceId: save.deviceId,
      expectedHeads,
      revisions,
    },
    state: 'pending',
    digest: null,
    errorCode: null,
    createdAt: save.createdAt,
  });
  await tables.legacySaves.delete([
    serverOrigin,
    accountId,
    workspaceId,
    save.mutationId,
  ]);
}

/**
 * Places the moved saves of one partition, in their order.
 *
 * A save that release 0.4 may have sent waits for its receipt, and every
 * later save of the same note waits behind it. The answer counts the saves
 * that wait.
 */
export async function placeSaves(
  ctx: LocalStoreContext,
  accountId: string,
  workspaceId: string,
  state: PlacementState,
): Promise<number> {
  const { serverOrigin, tables } = ctx;
  let waiting = 0;
  const range = partitionRange(serverOrigin, accountId, workspaceId);
  for (const save of await legacyPartitionSaves(ctx, accountId, workspaceId)) {
    const files = [
      ...new Set(save.revisions.map((revision) => revision.fileId)),
    ];
    // The server refused this save for good, and release 0.4 kept its text
    // in the recovery area when it did. It wrote the two in separate
    // transactions, so a copy that is not there is kept now.
    if (save.state === 'conflict') {
      const copies: unknown[] = await tables.recovery
        .where('[serverOrigin+accountId+workspaceId+recoveryId]')
        .between(range.lower, range.upper, true, true)
        .toArray();
      const copied = copies.some(
        (row: unknown) => validateRecovery(row).mutationId === save.mutationId,
      );
      if (copied) await removeSave(ctx, save, state.changes);
      else
        await keepSave(
          ctx,
          state.kept,
          save,
          save.errorCode ?? unplacedWorkCode,
          state.changes,
        );
      continue;
    }
    const plan =
      save.state === 'sending' || files.some((file) => state.blocked.has(file))
        ? ({ kind: 'wait' } as const)
        : await planSave(ctx, save, state.snapshotRead, state.unplaced);
    if (plan.kind === 'wait') {
      for (const file of files) state.blocked.add(file);
      waiting += 1;
      continue;
    }
    if (plan.kind === 'unplaced') {
      for (const file of files) state.unplaced.add(file);
      await keepSave(ctx, state.kept, save, unplacedWorkCode, state.changes);
      continue;
    }
    await queueSave(ctx, save, plan);
    state.changes.push({
      accountId,
      workspaceId,
      fileId: files[0] ?? null,
      kind: 'queue',
    });
  }
  return waiting;
}
