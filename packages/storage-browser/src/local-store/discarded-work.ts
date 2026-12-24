import { Dexie } from 'dexie';
import { contentDigest } from '@tidynotebook/core';
import { readDocumentText } from '@tidynotebook/note-document';
import type { LocalChange } from '@tidynotebook/sync';
import type { QueueRow } from '../database.ts';
import { validateAcceptedFile } from '../migrations.ts';
import { readDocumentRow, writeDocumentRow } from './documents.ts';
import { queueRowsOf } from './parked.ts';
import {
  draftsOfFile,
  forgetMutationWork,
  type LocalStoreContext,
} from './shared.ts';

/**
 * Marks the note of a discarded save when its document still holds work of
 * this device that no save carries.
 *
 * Discard ends the save, and the note keeps its text. Without the mark, a note
 * that no draft leads shows words that the server lacks, and nothing sends them
 * until the next key. The mark makes the next open write a version, as it does
 * after a crash. No start of the app does, because the person gave the save up.
 */
async function markDiscardedWork(
  ctx: LocalStoreContext,
  entry: QueueRow,
): Promise<void> {
  const { serverOrigin, tables } = ctx;
  const { accountId, workspaceId } = entry;
  const rows = await queueRowsOf(ctx, accountId, workspaceId);
  const fileIds = new Set(entry.input.revisions.map(({ fileId }) => fileId));
  for (const fileId of fileIds) {
    // A later save with text holds the document as it was after this one. A
    // move carries no text.
    const isCarried = rows.some(
      ({ sequence, input }) =>
        sequence > entry.sequence &&
        input.revisions.some(
          (revision) =>
            revision.fileId === fileId &&
            revision.content.kind === 'markdown' &&
            revision.content.document.work.kind === 'update',
        ),
    );
    if (isCarried) continue;
    const key = { serverOrigin, accountId, workspaceId, fileId };
    const row = await readDocumentRow(tables, key);
    const stored: unknown = await tables.acceptedFiles.get([
      serverOrigin,
      accountId,
      workspaceId,
      fileId,
    ]);
    if (row === null || stored === undefined) continue;
    const file = validateAcceptedFile(stored);
    const text = readDocumentText(row.bytes);
    // Another device moved the note to Trash, and this one still shows it. To
    // open it is only to read, so that must not bring it back for everyone. A
    // draft would do the same, and the document holds its words.
    if (
      !file.deleted &&
      file.acceptedHeadRevisionId !== null &&
      file.acceptedPath === null
    ) {
      for (const draft of await draftsOfFile(
        ctx,
        accountId,
        workspaceId,
        fileId,
      ))
        if (draft.text === text)
          await tables.drafts.delete([
            serverOrigin,
            accountId,
            workspaceId,
            draft.workingCopyId,
          ]);
      continue;
    }
    const digest = await Dexie.waitFor(contentDigest(text));
    if (digest !== file.acceptedHeadDigest)
      await writeDocumentRow(tables, {
        ...row,
        unversioned: true,
        // Words that no save carried were not in the discarded one.
        discarded: row.unversioned !== true || row.discarded === true,
      });
  }
}

/**
 * Removes one queued save and the work that it left on this device. With
 * `drop`, the person gave the save up, so its name leaves the drafts too.
 *
 * The caller runs inside a transaction that covers the queue, the checkpoints,
 * the accepted files, the drafts, the documents and their updates. The answer
 * names the files that changed.
 */
export async function discardSave(
  ctx: LocalStoreContext,
  entry: QueueRow,
  name: 'keep' | 'drop',
): Promise<LocalChange[]> {
  const { serverOrigin, tables } = ctx;
  const { accountId, workspaceId, mutationId } = entry;
  await tables.queue.delete([serverOrigin, accountId, workspaceId, mutationId]);
  const changes = await forgetMutationWork(
    ctx,
    accountId,
    workspaceId,
    mutationId,
    entry.input.revisions,
    name === 'drop' ? 'drop name' : 'follow',
  );
  if (name === 'drop') await markDiscardedWork(ctx, entry);
  return changes;
}
