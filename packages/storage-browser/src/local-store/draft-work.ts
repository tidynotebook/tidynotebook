/**
 * The document work of a draft.
 *
 * A browser with no space refuses the write of a word to the document of its
 * note, and only the draft has the word then. The draft also keeps the document
 * of its editor, so the word joins the stored document later as the same
 * characters. Text alone would join as new characters: a word that another
 * device already has would be there two times, and text that this editor removed
 * would come back.
 *
 * No write of a draft drops this work before the stored document has it.
 */
import {
  applyDocumentUpdate,
  documentBounds,
  documentStateVector,
  mergeDocumentUpdates,
  observeDocument,
  observedCovers,
  stateVectorCovers,
} from '@tidynotebook/note-document';
import {
  isLocalStorageError,
  type Draft,
  type DraftWork,
  type NoteDocument,
} from '@tidynotebook/sync';
import { guard, type DraftRow } from '../database.ts';
import {
  readDocumentRow,
  writeDocumentRow,
  type DocumentKey,
} from './documents.ts';
import { draftsOfFile, hasWork, type LocalStoreContext } from './shared.ts';

/**
 * The work of a draft after one more write of it.
 *
 * A draft with no work can have the state of its editor, when its work had no
 * space. Its text then holds the earlier work of that editor, and the next open
 * writes this text as new characters, so the earlier work must not join too.
 *
 * Work past the bound of one update joins no document, so the draft keeps only
 * its text.
 */
function nextWork(
  held: DraftWork | null | undefined,
  { work, seenVector }: Draft,
): DraftWork | null {
  let next = work ?? held ?? null;
  try {
    if (held && work && held.epoch === work.epoch)
      next = {
        epoch: work.epoch,
        bytes: mergeDocumentUpdates([held.bytes, work.bytes]),
      };
    else if (
      held &&
      !work &&
      seenVector &&
      stateVectorCovers(seenVector, documentStateVector(held.bytes))
    )
      return null;
  } catch {
    // Damaged work joins no document, and the draft must open without it.
  }
  return next && next.bytes.length <= documentBounds.maxUpdateBytes
    ? next
    : null;
}

/** The stored form of a draft, which keeps the work of the `held` row. */
export const draftRow = (
  ctx: LocalStoreContext,
  draft: Draft,
  held: DraftRow | null,
  lastCheckpointId: string | null,
): DraftRow => ({
  serverOrigin: ctx.serverOrigin,
  accountId: draft.accountId,
  workspaceId: draft.workspaceId,
  workingCopyId: draft.workingCopyId,
  fileId: draft.fileId,
  baseRevisionId: draft.baseRevisionId,
  text: draft.text,
  path: draft.path,
  deleted: draft.deleted,
  sequence: draft.sequence,
  documentVector: draft.documentVector ?? null,
  seenVector: draft.seenVector ?? null,
  work: nextWork(held?.work, draft),
  lastCheckpointId,
  savedAt: ctx.nowIso(),
});

const observed = ({ epoch, bytes }: DraftWork) => ({
  epoch,
  state: observeDocument(bytes),
});

/**
 * Whether a write of `draft` without its work loses words or a removal. Beside
 * held work that its editor never had, an open writes its text as new
 * characters, so the words that both have would be there two times. A draft
 * that is older than the row writes no text at all.
 */
export function needsWork(held: DraftRow, draft: Draft): boolean {
  const { seenVector: seen, work } = draft;
  if (!seen || !work) return false;
  try {
    const isOlder = held.sequence > draft.sequence;
    if (held.work?.epoch === work.epoch) {
      const [kept, gone] = isOlder ? [held.work, work] : [work, held.work];
      return !observedCovers(observed(kept), observed(gone));
    }
    const vector = held.seenVector ?? held.documentVector;
    return isOlder && !(vector && stateVectorCovers(vector, seen));
  } catch {
    return false;
  }
}

/** The held draft with the work of a write that is older than it. */
export const withOlderWork = (held: DraftRow, older: Draft): DraftRow => ({
  ...held,
  work: nextWork(held.work, older),
});

const isEqual = (left: Uint8Array, right: Uint8Array): boolean =>
  left.length === right.length &&
  left.every((byte, index) => byte === right[index]);

export const isSameWork = (left: DraftRow, right: DraftRow): boolean =>
  left.work && right.work
    ? left.work.epoch === right.work.epoch &&
      isEqual(left.work.bytes, right.work.bytes)
    : !left.work && !right.work;

/**
 * The document with the work of the drafts of its note. The answer is the same
 * object when the document has all of the work, and `null` when no draft has
 * work that can join it.
 */
export function withDraftWork<Stored extends NoteDocument>(
  document: Stored,
  drafts: readonly DraftRow[],
): Stored | null {
  let joined: Stored | null = null;
  for (const { work } of drafts.filter(hasWork)) {
    if (work?.epoch !== document.epoch) continue;
    const { bytes }: NoteDocument = joined ?? document;
    const applied = applyDocumentUpdate(bytes, work.bytes);
    if (!applied.ok) continue;
    const next = applied.value.document;
    joined = isEqual(observeDocument(bytes), observeDocument(next))
      ? (joined ?? document)
      : { ...document, bytes: next };
  }
  return joined;
}

/** Whether a document has the work of a draft. */
export const hasDraftWork = (document: NoteDocument, draft: DraftRow) =>
  withDraftWork(document, [draft]) === document;

/** A draft after its work joined a document, or after it could join none. */
export function withoutWork(
  draft: DraftRow,
  joined: NoteDocument | null,
): DraftRow {
  const seen = draft.seenVector ?? null;
  const isHeld =
    joined &&
    seen &&
    hasDraftWork(joined, draft) &&
    stateVectorCovers(documentStateVector(joined.bytes), seen);
  return {
    ...draft,
    ...(isHeld && { documentVector: seen, seenVector: null }),
    work: null,
  };
}

/**
 * Moves the work of the drafts of some notes to their documents. Work that
 * cannot join goes, and the text of its draft stays as before. A browser that
 * has no space yet changes nothing, and the next call tries again.
 */
export async function moveDraftWork(
  ctx: LocalStoreContext,
  { accountId, workspaceId }: Pick<Draft, 'accountId' | 'workspaceId'>,
  fileIds: readonly string[],
): Promise<void> {
  const { serverOrigin, db, tables, publish } = ctx;
  const places = fileIds.map((id) => [
    serverOrigin,
    accountId,
    workspaceId,
    id,
  ]);
  const found = await guard('reading the drafts of a note', () =>
    tables.drafts
      .where('[serverOrigin+accountId+workspaceId+fileId]')
      .anyOf(places)
      .filter(hasWork)
      .toArray(),
  );
  for (const fileId of new Set(found.map((draft) => draft.fileId))) {
    const key = { serverOrigin, accountId, workspaceId, fileId };
    try {
      await guard('writing the document of a note', () =>
        db.transaction(
          'rw',
          [tables.drafts, tables.documents, tables.documentUpdates],
          async () => joinDraftWork(ctx, key),
        ),
      );
    } catch (failure: unknown) {
      if (!isLocalStorageError(failure) || failure.kind !== 'quota')
        throw failure;
      continue;
    }
    publish({ accountId, workspaceId, fileId, kind: 'document' });
  }
}

/**
 * Reads some notes with the work of their drafts. `read` names each note whose
 * drafts have work in `refused`, and only then a second read follows the move of
 * that work.
 */
export async function readWithWork<Answer>(
  ctx: LocalStoreContext,
  place: Pick<Draft, 'accountId' | 'workspaceId'>,
  read: (refused: string[]) => Promise<Answer>,
): Promise<Answer> {
  const refused: string[] = [];
  const answer = await read(refused);
  if (refused.length === 0) return answer;
  await moveDraftWork(ctx, place, refused);
  return read([]);
}

/**
 * Joins the work of the drafts of one note into its document. The caller runs
 * inside a transaction that covers the drafts and the documents.
 */
export async function joinDraftWork(
  ctx: LocalStoreContext,
  key: DocumentKey,
): Promise<void> {
  const { tables } = ctx;
  const row = await readDocumentRow(tables, key);
  if (row === null) return;
  const { accountId, workspaceId, fileId } = key;
  const drafts = await draftsOfFile(ctx, accountId, workspaceId, fileId);
  const joined = withDraftWork(row, drafts);
  if (joined !== null && joined !== row)
    await writeDocumentRow(tables, { ...joined, unversioned: true });
  for (const draft of drafts.filter(hasWork))
    await tables.drafts.put(withoutWork(draft, joined));
}
