/** What a Retry takes out of Needs attention, in one transaction. */
import type {
  LocalChange,
  ObservedSave,
  ParkedSaveKey,
  ParkedWork,
} from '@tidynotebook/sync';
import { observedOf } from '@tidynotebook/sync';
import { observeDocument, observedCovers } from '@tidynotebook/note-document';
import { guard, type DocumentRow, type QueueRow } from '../database.ts';
import { validateAcceptedFile, validateQueueRow } from '../migrations.ts';
import { discardSave } from './discarded-work.ts';
import { readDocumentRow, writeDocumentRow } from './documents.ts';
import { forgetKeptText } from './reviews.ts';
import type { LocalStoreContext } from './shared.ts';

type NoteKey = Pick<DocumentRow, 'accountId' | 'workspaceId' | 'fileId'>;

function workOf(
  entry: QueueRow,
  row: DocumentRow | null,
  fileId: string,
): ParkedWork {
  const revisions = entry.input.revisions.filter(
    (revision) => revision.fileId === fileId,
  );
  if (revisions.at(-1)?.deleted === true) return { kind: 'deletion' };
  if (row === null || revisions.length === 0) return { kind: 'text' };
  const { epoch } = row;
  const isName = revisions.every(
    ({ content }) =>
      content.kind === 'markdown' && content.document.work.kind === 'none',
  );
  if (isName) return { kind: 'name', epoch };
  const held: ObservedSave = { epoch, state: observeDocument(row.bytes) };
  const isHeld = revisions.every((revision) => {
    const saved = observedOf(revision);
    return saved !== null && observedCovers(held, saved);
  });
  return isHeld ? { kind: 'document', epoch } : { kind: 'text' };
}

type TrashPlace = {
  /** Whether the note is in Trash on this device, which can restore it there. */
  readonly here: boolean;
  /** Whether the newest version that the server gave is a deletion. */
  readonly onServer: boolean;
};

async function trashPlaceOf(
  { serverOrigin, tables }: LocalStoreContext,
  { accountId, workspaceId, fileId }: NoteKey,
): Promise<TrashPlace> {
  const stored: unknown = await tables.acceptedFiles.get([
    serverOrigin,
    accountId,
    workspaceId,
    fileId,
  ]);
  if (stored === undefined) return { here: false, onServer: false };
  const file = validateAcceptedFile(stored);
  return {
    here: file.deleted,
    onServer:
      file.acceptedHeadRevisionId !== null && file.acceptedPath === null,
  };
}

/**
 * Takes one parked save out of the queue, and its kept text with it when the
 * note holds the work. An app that stops after this transaction thus leaves no
 * old text that a later Retry could write over the note.
 */
export async function takeParked(
  ctx: LocalStoreContext,
  accountId: string,
  workspaceId: string,
  { mutationId, fileId, recoveryId }: ParkedSaveKey,
): Promise<ParkedWork> {
  const { serverOrigin, db, tables, publish } = ctx;
  const note = { accountId, workspaceId, fileId };
  const changes: LocalChange[] = [];
  const work = await guard('taking a parked save', () =>
    db.transaction(
      'rw',
      [
        tables.queue,
        tables.checkpoints,
        tables.acceptedFiles,
        tables.drafts,
        tables.documents,
        tables.documentUpdates,
        tables.recovery,
        tables.reviews,
      ],
      async (): Promise<ParkedWork> => {
        const stored: unknown = await tables.queue.get([
          serverOrigin,
          accountId,
          workspaceId,
          mutationId,
        ]);
        const entry = stored === undefined ? null : validateQueueRow(stored);
        const row = await readDocumentRow(tables, { serverOrigin, ...note });
        if (entry?.state !== 'conflict')
          return { kind: row === null ? 'text' : 'gone' };
        const taken = workOf(entry, row, fileId);
        const isRestore = entry.input.revisions.some(
          (revision) =>
            revision.fileId === fileId && revision.restoredFrom !== null,
        );
        // A note that only another device deleted is live here, so Trash does
        // not list it. Its words go to the server, which then brings it back.
        if (
          taken.kind !== 'deletion' &&
          !isRestore &&
          (await trashPlaceOf(ctx, note)).here
        )
          return { kind: 'trashed' };
        changes.push(...(await discardSave(ctx, entry, 'keep')), {
          ...note,
          kind: 'queue',
        });
        // Without its restore the note is in Trash again.
        const { here, onServer } = await trashPlaceOf(ctx, note);
        if (isRestore && (here || onServer)) {
          changes.push(...(await forgetKeptText(ctx, { ...note, recoveryId })));
          return { kind: 'restore' };
        }
        if (taken.kind === 'text') return taken;
        // The words of the save are now in no save. The mark lets the next
        // start send them when the Retry stops here.
        if (taken.kind === 'document' && row !== null)
          await writeDocumentRow(tables, {
            ...row,
            unversioned: true,
            discarded: false,
          });
        changes.push(...(await forgetKeptText(ctx, { ...note, recoveryId })));
        return taken;
      },
    ),
  );
  for (const change of changes) publish(change);
  return work;
}
