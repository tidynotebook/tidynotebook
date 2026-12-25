/**
 * The document of each note on this device.
 *
 * A save carries work, not text. This module holds the one place where the
 * text of a working copy becomes that work: the device folds its text into
 * its own document and sends the update that follows the state the server
 * already has. Two devices that write at the same time therefore keep both
 * edits, because each update names the characters it touches.
 *
 * Every write reads the stored document again inside the same transaction and
 * merges into it. A tab never replaces the row with a buffer that it read
 * earlier, so two tabs that write before either reads the other cannot lose
 * work.
 *
 * The open editor appends the update of each frame to `documentUpdates` with
 * no decode. `readDocumentRow` returns the row with the updates of its
 * generation folded in, and `writeDocumentRow` folds them into the row that it
 * writes and removes them, so every reader and every writer sees the work of
 * every key. A transaction that reads or writes a document therefore covers
 * `documentUpdates` as well.
 */
import { Dexie } from 'dexie';
import {
  advanceCoverage,
  applyDocumentUpdate,
  documentStateVector,
  encodeDocumentDelta,
  mergeDocumentUpdates,
  mergeStateVectors,
  observeDocument,
  observedCovers,
  readDocumentText,
  replaceDocumentText,
  startDocument,
  stateVectorCovers,
} from '@tidynotebook/note-document';
import {
  contentDigest,
  type DocumentSave,
  type RevisionInput,
} from '@tidynotebook/core';
import {
  LocalStorageError,
  type CheckpointSource,
  type ServerDocumentWork as FeedDocumentWork,
} from '@tidynotebook/sync';
import {
  partitionRange,
  type DocumentRow,
  type DocumentUpdateRow,
  type DraftRow,
  type SnapshotItemRow,
  type Tables,
} from '../database.ts';
import {
  validateAcceptedFile,
  validateDocument,
  validateDocumentUpdate,
  validateQueueRow,
} from '../migrations.ts';

/** The key of one document row. */
export type DocumentKey = {
  readonly serverOrigin: string;
  readonly accountId: string;
  readonly workspaceId: string;
  readonly fileId: string;
};

/** The updates of one note that wait to be folded into its document. */
export function pendingDocumentUpdates(
  tables: Tables,
  key: DocumentKey,
): Promise<readonly DocumentUpdateRow[]> {
  return tables.documentUpdates
    .where('[serverOrigin+accountId+workspaceId+fileId]')
    .equals([key.serverOrigin, key.accountId, key.workspaceId, key.fileId])
    .toArray()
    .then((rows) => rows.map((row: unknown) => validateDocumentUpdate(row)));
}

/**
 * The pending updates of a note past which an append folds them into the
 * document. A read decodes the document and applies each update, so the
 * bound keeps that work small, and the fold costs one decode for many keys.
 */
const pendingUpdateBound = { count: 64, bytes: 64 * 1024 } as const;

/** Whether the pending updates of a note are due for a fold. */
export function pendingUpdatesPassBound(
  updates: readonly DocumentUpdateRow[],
): boolean {
  if (updates.length >= pendingUpdateBound.count) return true;
  let bytes = 0;
  for (const update of updates) bytes += update.bytes.byteLength;
  return bytes >= pendingUpdateBound.bytes;
}

/** The updates as one, or `null` when one of them is not an update. */
function mergedUpdate(
  updates: readonly DocumentUpdateRow[],
): Uint8Array | null {
  try {
    return mergeDocumentUpdates(updates.map((update) => update.bytes));
  } catch {
    // Yjs throws on bytes that do not decode. The fold then applies the
    // updates one by one, and the door of the document refuses those bytes.
    return null;
  }
}

/**
 * Applies the updates of one generation to a document, once each.
 *
 * The updates of one note are one merged update in the common case. An
 * update that the document cannot take, for example work that builds on an
 * append that failed, makes the merged update fail as a whole, so the fold
 * then applies one update at a time and repeats while one more applies. The
 * order of the rows is not the order of the writes, and a later pass takes
 * an update whose dependency an earlier pass applied. An update that never
 * applies is left out: it cannot become text, and a fold that refused the
 * whole row made the note unreadable and stopped the sync. The editor that
 * wrote it holds the work and writes its whole document, and its draft states
 * no vector meanwhile, so the draft text is the recovery copy.
 */
function foldUpdates(
  bytes: Uint8Array,
  updates: readonly DocumentUpdateRow[],
): Uint8Array {
  if (updates.length === 0) return bytes;
  const merged = mergedUpdate(updates);
  if (merged !== null) {
    const applied = applyDocumentUpdate(bytes, merged);
    if (applied.ok) return applied.value.document;
  }
  let document = bytes;
  let waiting = [...updates];
  let progressed = true;
  while (progressed && waiting.length > 0) {
    progressed = false;
    const refused: DocumentUpdateRow[] = [];
    for (const update of waiting) {
      const applied = applyDocumentUpdate(document, update.bytes);
      if (applied.ok) {
        document = applied.value.document;
        progressed = true;
      } else refused.push(update);
    }
    waiting = refused;
  }
  return document;
}

/** The stored row alone, without its pending updates. */
export function readStoredDocumentRow(
  tables: Tables,
  key: DocumentKey,
): Promise<DocumentRow | null> {
  return tables.documents
    .get([key.serverOrigin, key.accountId, key.workspaceId, key.fileId])
    .then((stored: unknown) =>
      stored === undefined ? null : validateDocument(stored),
    );
}

/**
 * Reads the document of one note with every update of its generation, or
 * `null` when the device holds neither.
 *
 * A note that this device started and whose first write is still pending
 * reads as an empty document with those updates. An update that the document
 * cannot take is left out, so the read never fails on it.
 */
export async function readDocumentRow(
  tables: Tables,
  key: DocumentKey,
): Promise<DocumentRow | null> {
  const row = await readStoredDocumentRow(tables, key);
  return foldDocumentRow(key, row, await pendingDocumentUpdates(tables, key));
}

/**
 * Whether a draft can hold words that no save carried. An earlier release put
 * the words of a draft in the version of a new name, also when the document
 * lacked them, and the save of a name carries no words. So the text of that
 * version is no proof that the server has the words. `held` is the text of the
 * document.
 */
export const isBeyondDocument = (draft: DraftRow, held: string): boolean =>
  !draft.deleted &&
  draft.documentVector == null &&
  draft.lastCheckpointId !== null &&
  !held.includes(draft.text);

/** `isBeyondDocument` with the document as this device stores it. */
export const isDraftUnproven =
  (tables: Tables) =>
  async (draft: DraftRow): Promise<boolean> => {
    // Few drafts name no document state, so most ask for no document.
    if (!isBeyondDocument(draft, '')) return false;
    const row = await readDocumentRow(tables, draft);
    return row !== null && isBeyondDocument(draft, readDocumentText(row.bytes));
  };

/** Joins a stored document and updates from the same read transaction. */
export function foldDocumentRow(
  key: DocumentKey,
  row: DocumentRow | null,
  updates: readonly DocumentUpdateRow[],
): DocumentRow | null {
  const epoch = generationOf(row);
  const pending = updates.filter((update) => update.epoch === epoch);
  if (row === null && pending.length === 0) return null;
  const base: DocumentRow = row ?? {
    ...key,
    bytes: startDocument(''),
    epoch,
    // A note that this device starts has sent nothing yet.
    appliedVector: documentStateVector(startDocument('')),
    unversioned: false,
  };
  return {
    ...base,
    bytes: foldUpdates(base.bytes, pending),
    discarded: pending.length === 0 && base.discarded === true,
  };
}

/**
 * Whether a document holds work of an editor of this device that no version
 * holds. `updates` are the updates of the note that wait.
 */
export function holdsUnversionedWork(
  row: DocumentRow | null,
  updates: readonly DocumentUpdateRow[],
): boolean {
  const epoch = generationOf(row);
  return (
    row?.unversioned === true ||
    updates.some((update) => update.epoch === epoch)
  );
}

/** The mark of a document after `isOwn` work of this device joined it. */
export const markAfter = (
  row: DocumentRow | null,
  isOwn: boolean,
): boolean | undefined =>
  isOwn ? true : row === null ? false : row.unversioned;

/**
 * Whether a document can hold such work, because it is marked or because an
 * earlier release wrote it with no mark.
 */
export const canHoldUnversionedWork = (
  row: DocumentRow,
  updates: readonly DocumentUpdateRow[],
): boolean =>
  row.unversioned === undefined || holdsUnversionedWork(row, updates);

/**
 * The text of a document that an earlier release wrote with no mark, when it
 * holds insertions that the server is not known to hold. The answer is `null`
 * for every other document.
 */
export function unmarkedText(row: DocumentRow): string | null {
  if (row.unversioned !== undefined) return null;
  try {
    const seen = documentStateVector(row.bytes);
    return stateVectorCovers(coverageAfter(row, []), seen)
      ? null
      : readDocumentText(row.bytes);
  } catch {
    // Bytes that do not decode hold no words that a person can get back.
    return null;
  }
}

/** Whether a document with no mark has another text than its accepted head. */
async function holdsUnmarkedWork(
  tables: Tables,
  row: DocumentRow,
): Promise<boolean> {
  const text = unmarkedText(row);
  if (text === null) return false;
  const stored: unknown = await tables.acceptedFiles.get([
    row.serverOrigin,
    row.accountId,
    row.workspaceId,
    row.fileId,
  ]);
  if (stored === undefined) return true;
  const file = validateAcceptedFile(stored);
  return (
    file.deleted ||
    (await Dexie.waitFor(contentDigest(text))) !== file.acceptedHeadDigest
  );
}

/** The notes of one partition whose document holds such work. */
export async function notesWithUnversionedWork(
  tables: Tables,
  serverOrigin: string,
  accountId: string,
  workspaceId: string,
): Promise<string[]> {
  const range = partitionRange(serverOrigin, accountId, workspaceId);
  const updates = (
    await tables.documentUpdates
      .where('[serverOrigin+accountId+workspaceId+fileId]')
      .between(range.lower, range.upper, true, true)
      .toArray()
  ).map(validateDocumentUpdate);
  const fileIds: string[] = [];
  const unmarked: DocumentRow[] = [];
  await tables.documents
    .where('[serverOrigin+accountId+workspaceId+fileId]')
    .between(range.lower, range.upper, true, true)
    .each((stored) => {
      const row = validateDocument(stored);
      const own = updates.filter((update) => update.fileId === row.fileId);
      if (holdsUnversionedWork(row, own)) fileIds.push(row.fileId);
      else if (unmarkedText(row) !== null) unmarked.push(row);
    });
  for (const row of unmarked)
    if (await holdsUnmarkedWork(tables, row)) fileIds.push(row.fileId);
  return fileIds;
}

/**
 * Writes the document of one note and folds its pending updates into it.
 *
 * An update of the generation of the row joins it, so no key of an open
 * editor is lost when the row is written: a snapshot, a feed page, a
 * checkpoint and a merge all keep the work that waits. An update of another
 * generation cannot join and goes, and so does an update that the document
 * cannot take. Every update of the note is removed, so the next read decodes
 * nothing twice. The row then remembers that it holds work of this device, or
 * that this is not known, unless the write belongs to a version.
 */
export async function writeDocumentRow(
  tables: Tables,
  row: DocumentRow,
  versioned = false,
): Promise<DocumentRow> {
  const pending = await pendingDocumentUpdates(tables, row);
  const joining = pending.filter((update) => update.epoch === row.epoch);
  const written: DocumentRow = {
    ...row,
    bytes: foldUpdates(row.bytes, joining),
    unversioned: versioned ? false : markAfter(row, joining.length > 0),
    discarded: !versioned && joining.length === 0 && row.discarded === true,
  };
  await tables.documents.put(written);
  if (pending.length > 0)
    await tables.documentUpdates
      .where('[serverOrigin+accountId+workspaceId+fileId]')
      .equals([row.serverOrigin, row.accountId, row.workspaceId, row.fileId])
      .delete();
  return written;
}

/** Writes the document that a version froze, if the version has one. */
export async function writeVersionedRow(
  tables: Tables,
  row: DocumentRow | null,
): Promise<void> {
  if (row !== null) await writeDocumentRow(tables, row, true);
}

export function snapshotDocumentVector(document: Uint8Array): Uint8Array {
  // Reading the vector alone does not decode the document's deletions.
  readDocumentText(document);
  return documentStateVector(document);
}

/**
 * Joins the document that the server gave with all that this device holds of a
 * note whose accepted work the server lost. The part that the server lacks is
 * then work with no version, and it goes to the server again.
 */
function joinLostWork(
  served: DocumentRow,
  held: DocumentRow,
): { readonly row: DocumentRow; readonly isLost: boolean } {
  const joined = applyDocumentUpdate(served.bytes, held.bytes);
  if (!joined.ok)
    throw new LocalStorageError(
      'stale',
      `the snapshot cannot join lost work: ${joined.refusal}`,
    );
  const bytes = joined.value.document;
  const state = (document: Uint8Array) => ({
    epoch: served.epoch,
    state: observeDocument(document),
  });
  const isLost = !observedCovers(state(served.bytes), state(bytes));
  return {
    isLost,
    row: {
      ...served,
      bytes,
      unversioned: isLost ? true : held.unversioned,
      discarded: !isLost && held.discarded === true,
    },
  };
}

/**
 * Writes the documents of a snapshot, and answers the notes with accepted work
 * that the server lost. `lostFiles` names the notes whose accepted head the
 * server does not know.
 */
export async function writeSnapshotDocuments(
  tables: Tables,
  partition: Omit<DocumentKey, 'fileId'>,
  items: Iterable<SnapshotItemRow>,
  lostFiles: ReadonlySet<string> = new Set(),
): Promise<ReadonlySet<string>> {
  const { serverOrigin, accountId, workspaceId } = partition;
  const incoming: DocumentRow[] = [];
  for (const { fileId, document, epoch, documentVector } of items) {
    if (document === null || epoch === null) continue;
    incoming.push({
      ...partition,
      fileId,
      bytes: document,
      epoch,
      appliedVector: documentVector ?? snapshotDocumentVector(document),
      unversioned: false,
    });
  }
  const lost = new Set<string>();
  if (incoming.length === 0) return lost;

  const range = partitionRange(serverOrigin, accountId, workspaceId);
  const fileIds = new Set(incoming.map((row) => row.fileId));
  const pendingByFile = new Map<string, DocumentUpdateRow[]>();
  for (const stored of await tables.documentUpdates
    .where('[serverOrigin+accountId+workspaceId+fileId]')
    .between(range.lower, range.upper, true, true)
    .toArray()) {
    if (!fileIds.has(stored.fileId)) continue;
    const update = validateDocumentUpdate(stored);
    const updates = pendingByFile.get(update.fileId);
    if (updates === undefined) pendingByFile.set(update.fileId, [update]);
    else updates.push(update);
  }

  const keysToDelete: [string, string, string, string, string][] = [];
  const batchSize = 64;
  for (let offset = 0; offset < incoming.length; offset += batchSize) {
    const batch = incoming.slice(offset, offset + batchSize);
    const existing = await tables.documents.bulkGet(
      batch.map(({ fileId }) => [serverOrigin, accountId, workspaceId, fileId]),
    );
    const written = batch.map((row, index) => {
      const stored = existing[index];
      const current = stored === undefined ? null : validateDocument(stored);
      const sameGeneration = current?.epoch === row.epoch ? current : null;
      let bytes = row.bytes;
      let rejoined: DocumentRow | null = null;
      if (sameGeneration !== null && lostFiles.has(row.fileId)) {
        const { row: joined, isLost } = joinLostWork(row, sameGeneration);
        if (isLost) lost.add(row.fileId);
        rejoined = joined;
        bytes = rejoined.bytes;
      } else if (
        sameGeneration !== null &&
        !bytesEqual(bytes, sameGeneration.bytes) &&
        stateVectorCovers(row.appliedVector, sameGeneration.appliedVector)
      ) {
        // Pending keys can depend on local work that another tab already folded.
        const delta = encodeDocumentDelta(
          sameGeneration.bytes,
          sameGeneration.appliedVector,
        );
        const joined = applyDocumentUpdate(bytes, delta);
        if (!joined.ok)
          throw new LocalStorageError(
            'stale',
            `the snapshot cannot join local work: ${joined.refusal}`,
          );
        bytes = joined.value.document;
      }
      const pending = pendingByFile.get(row.fileId) ?? [];
      const joining = pending.filter((update) => update.epoch === row.epoch);
      for (const { updateId } of pending)
        keysToDelete.push([
          serverOrigin,
          accountId,
          workspaceId,
          row.fileId,
          updateId,
        ]);
      return keepAcknowledged(
        {
          ...row,
          bytes: foldUpdates(bytes, joining),
          unversioned: markAfter(
            rejoined ?? sameGeneration,
            joining.length > 0,
          ),
          discarded:
            joining.length === 0 &&
            (rejoined ?? sameGeneration)?.discarded === true,
        },
        rejoined === null ? sameGeneration?.acknowledgedVector : null,
      );
    });
    await tables.documents.bulkPut(written);
  }
  if (keysToDelete.length > 0)
    await tables.documentUpdates.bulkDelete(keysToDelete);
  return lost;
}

function bytesEqual(left: Uint8Array, right: Uint8Array): boolean {
  return (
    left.length === right.length &&
    left.every((value, index) => value === right[index])
  );
}

/**
 * Refuses work on an existing note whose document this device does not hold.
 *
 * No device starts an existing note from Markdown. A document that this device
 * started would hold characters that the server never saw, and joining it with
 * the document of the server holds the text twice. The refusal writes nothing,
 * so the text stays in the working copy until the document arrives with a
 * snapshot or a server read.
 */
function refuseWithoutDocument(): never {
  throw new LocalStorageError(
    'stale',
    'this device does not hold the document of this note yet',
  );
}

/** The generation of a stored document. A note that starts here is 1. */
export function generationOf(row: DocumentRow | null): number {
  return row?.epoch ?? 1;
}

/**
 * Refuses work of an open editor that builds on another generation than the
 * stored document.
 *
 * The identities of one generation say nothing about another, so the work would
 * name items that the stored document lacks, or hold the text twice. Nothing is
 * written, and the editor keeps the work: its draft holds the text, and the
 * next open of the note takes it.
 */
export function refuseOtherGeneration(
  row: DocumentRow | null,
  epoch: number,
): void {
  if (generationOf(row) !== epoch)
    throw new LocalStorageError(
      'stale',
      'the document of this note has a new generation',
    );
}

/**
 * Refuses work of an open editor whose document left this device, for example
 * at a sign-out in another tab. A key must not bring the note back.
 */
export function refuseMissing(
  row: DocumentRow | null,
): asserts row is DocumentRow {
  if (row === null)
    throw new LocalStorageError(
      'stale',
      'this device does not hold the document of this note',
    );
}

/** The document that a note holds now, or a started one for a new note. */
function documentOrStart(
  row: DocumentRow | null,
  text: string,
  noteExists: boolean,
): DocumentRow {
  if (row !== null) return row;
  if (noteExists) refuseWithoutDocument();
  const bytes = startDocument(text);
  return {
    serverOrigin: '',
    accountId: '',
    workspaceId: '',
    fileId: '',
    bytes,
    epoch: 1,
    // A note that this device starts has sent nothing yet, so the server has
    // none of its work and the first save carries the whole document.
    appliedVector: documentStateVector(startDocument('')),
    unversioned: false,
  };
}

/**
 * Folds one text into the document of a note and states the save it makes.
 *
 * The text of the working copy is the text a person sees. Writing it into the
 * document keeps every character that stayed, so the update that follows
 * names only what changed and merges with the work of another device.
 * `noteExists` states that the server already holds the note, so this device
 * must not start its document.
 */
export async function foldTextIntoDocument(
  tables: Tables,
  key: DocumentKey,
  text: string,
  noteExists: boolean,
): Promise<{ readonly row: DocumentRow; readonly save: DocumentSave }> {
  const current = await readDocumentRow(tables, key);
  const base = documentOrStart(current, text, noteExists);
  const written = replaceDocumentText(base.bytes, text);
  if (!written.ok)
    throw new LocalStorageError(
      'corrupt',
      `the document of this note refused the text: ${written.refusal}`,
    );
  // The row keeps the acknowledged work of the row it replaces.
  const row: DocumentRow = {
    ...base,
    ...key,
    bytes: written.value.document,
  };
  return { row, save: saveOfDocument(row) };
}

/**
 * The save of one document row: the work since the state the server has.
 *
 * The update follows the state that this device last applied from the
 * server, so it carries every change of this device since then.
 */
function saveOfDocument(row: DocumentRow): DocumentSave {
  return {
    work: {
      kind: 'update',
      update: encodeDocumentDelta(row.bytes, row.appliedVector),
    },
    epoch: row.epoch,
    observed: observeDocument(row.bytes),
  };
}

/**
 * The row with the acknowledged work that its applied state does not cover.
 *
 * Once the feed brings that work, the row drops it, so the field never
 * outlives the work that it records.
 */
export function keepAcknowledged(
  row: DocumentRow,
  acknowledged: Uint8Array | null | undefined,
): DocumentRow {
  return {
    ...row,
    acknowledgedVector:
      acknowledged === undefined ||
      acknowledged === null ||
      stateVectorCovers(row.appliedVector, acknowledged)
        ? null
        : acknowledged,
  };
}

/**
 * The insertions of a document that the server holds or will hold once the
 * document updates of `revisions` that it accepts reach it.
 *
 * The server holds the work that this device applied from it and the work it
 * acknowledged that the feed has not brought yet. Each update continues from
 * what is known, so it moves the known clocks only over ranges that join
 * them. An update of another note or generation moves nothing.
 */
export function coverageAfter(
  row: DocumentRow,
  revisions: readonly RevisionInput[],
): Uint8Array {
  let known = mergeStateVectors(
    row.appliedVector,
    row.acknowledgedVector ?? row.appliedVector,
  );
  for (const { fileId, content } of revisions)
    if (
      fileId === row.fileId &&
      content.kind === 'markdown' &&
      content.document.epoch === row.epoch &&
      content.document.work.kind === 'update'
    )
      known = advanceCoverage(known, content.document.work.update);
  return known;
}

/**
 * Whether the document of a note holds insertions that the server lacks.
 *
 * Undo and redo can write the text of the last version again with new
 * characters, so the text alone says nothing about unsent work. A state
 * vector names every insertion, and text that is equal to the version cannot
 * differ by a deletion alone, so the vectors answer this question. The work
 * that waits in the queue is not unsent.
 */
export async function holdsUnsentWork(
  tables: Tables,
  key: DocumentKey,
): Promise<boolean> {
  const row = await readDocumentRow(tables, key);
  if (row === null) return false;
  const range = partitionRange(
    key.serverOrigin,
    key.accountId,
    key.workspaceId,
  );
  const queued: unknown[] = await tables.queue
    .where('[serverOrigin+accountId+workspaceId+sequence]')
    .between(range.lower, range.upper, true, true)
    .toArray();
  return !stateVectorCovers(
    coverageAfter(
      row,
      queued.flatMap((value) => validateQueueRow(value).input.revisions),
    ),
    documentStateVector(row.bytes),
  );
}

/**
 * Reads the text that a checkpoint of an open note freezes.
 *
 * The open editor wrote every change into the document already, so the text
 * of the version is the text of the document. A note with no document yet
 * reads as empty, and `freezeDocument` refuses a note that the server holds.
 */
export async function frozenText(
  tables: Tables,
  key: DocumentKey,
): Promise<string> {
  const row = await readDocumentRow(tables, key);
  return row === null ? '' : readDocumentText(row.bytes);
}

/**
 * Freezes the document of an open note as the save of one checkpoint.
 *
 * No text becomes work here. The text of an open editor can lag its
 * document, because remote work reaches the store before the editor joins
 * it, and a diff of that text would write a revert or a second copy of the
 * remote work as work of this device. `text` is the text that the caller read
 * with `frozenText`. When the document no longer holds it, the answer is `null`
 * and the caller reads the text again.
 */
export async function freezeDocument(
  tables: Tables,
  key: DocumentKey,
  text: string,
  noteExists: boolean,
  {
    epoch,
    wasStored = false,
  }: Pick<Exclude<CheckpointSource, 'text'>, 'epoch' | 'wasStored'>,
): Promise<{
  readonly row: DocumentRow | null;
  readonly save: DocumentSave;
} | null> {
  const current = await readDocumentRow(tables, key);
  if (wasStored) refuseMissing(current);
  // The editor wrote its work into its own generation. A document of another
  // generation holds none of it, so a version of it would claim the text of
  // that generation as the work of this editor.
  refuseOtherGeneration(current, epoch);
  // A new note that holds no document yet starts an empty one, as the first
  // write of its editor does. A note that the server holds is refused.
  const row = current ?? { ...documentOrStart(null, '', noteExists), ...key };
  if (readDocumentText(row.bytes) !== text) return null;
  // The checkpoint writes the row it froze, which folds the pending updates
  // of the open editor into the stored document.
  return { row, save: saveOfDocument(row) };
}

/**
 * The save that a deletion carries.
 *
 * A deletion states the complete state that this device had seen and no text
 * work at all. The workspace refuses it when that state does not cover the
 * text the note holds, so a deletion never hides an edit from another device.
 */
export async function deletionSave(
  tables: Tables,
  key: DocumentKey,
  noteExists: boolean,
): Promise<DocumentSave> {
  const current = await readDocumentRow(tables, key);
  // The state of a document that this device started names none of the text
  // that the server holds, so the save would state that it saw nothing.
  if (current === null && noteExists) refuseWithoutDocument();
  const bytes = current?.bytes ?? startDocument('');
  return {
    work: { kind: 'none' },
    epoch: current?.epoch ?? 1,
    observed: observeDocument(bytes),
  };
}

/** What the server sent for one note, as the feed states it. */
export type ServerDocumentWork =
  /** The work that follows the state this device already holds. */
  | {
      readonly kind: 'update';
      readonly update: Uint8Array;
      /** The state of the server after this work, when the server says it. */
      readonly stateVector?: Uint8Array | null | undefined;
    }
  /** The whole document, which a snapshot and a new generation both send. */
  | { readonly kind: 'document'; readonly document: Uint8Array };

/**
 * The work of one record of the feed. A snapshot leaves a deleted note out, so
 * it repairs no gap there, and the state of the server is not compared.
 */
export const feedWork = (
  { kind, bytes, stateVector }: FeedDocumentWork,
  isDeleted: boolean,
): ServerDocumentWork =>
  kind === 'document'
    ? { kind, document: bytes }
    : { kind, update: bytes, stateVector: isDeleted ? null : stateVector };

/**
 * Applies accepted server work to the document of one note.
 *
 * The device advances the state it believes the server has only with work
 * that it applied, so a receipt alone never moves it. The text that this
 * returns is what the note now reads.
 */
export async function applyServerWork(
  tables: Tables,
  key: DocumentKey,
  epoch: number,
  work: ServerDocumentWork,
): Promise<{ readonly row: DocumentRow; readonly text: string }> {
  const current = await readDocumentRow(tables, key);
  const joined = current?.epoch === epoch ? current : null;
  if (work.kind === 'document') {
    // A whole document replaces what this device holds. Acknowledged work of
    // the same generation that it lacks is still not unsent.
    const row = keepAcknowledged(
      {
        ...key,
        bytes: work.document,
        epoch,
        appliedVector: documentStateVector(work.document),
        unversioned: false,
      },
      joined?.acknowledgedVector,
    );
    return { row, text: readDocumentText(work.document) };
  }
  // Work of another generation cannot join what this device holds, because
  // identities of one generation say nothing about another. Such work, and
  // the work of a note that this device holds no document for, applies to an
  // empty document. The first work of a new note starts from nothing, so it
  // applies whole. Any other work lacks what it depends on and is refused, so
  // the caller reads a snapshot instead of keeping an empty note.
  const empty = startDocument('');
  const applied = applyDocumentUpdate(joined?.bytes ?? empty, work.update);
  if (!applied.ok)
    throw new LocalStorageError(
      'stale',
      `the accepted work does not fit this document: ${applied.refusal}`,
    );
  // Earlier work that never came can be work that this update does not build
  // on. The update then fits, and only the state of the server shows the gap.
  if (
    work.stateVector != null &&
    !stateVectorCovers(
      documentStateVector(applied.value.document),
      work.stateVector,
    )
  )
    throw new LocalStorageError(
      'stale',
      'this device misses earlier accepted work of this document',
    );
  // Only the accepted work moves the state this device believes the server
  // has, and only over the ranges that continue what it already applied. The
  // unsent work of this device stays unsent. The state vector of an update
  // names only writers whose work it holds from clock zero, so it cannot
  // measure work that continues earlier work. The row keeps the acknowledged
  // work of the same generation.
  const row = keepAcknowledged(
    {
      ...key,
      bytes: applied.value.document,
      epoch,
      appliedVector: advanceCoverage(
        joined?.appliedVector ?? documentStateVector(empty),
        work.update,
      ),
      unversioned: markAfter(joined, false),
      discarded: joined?.discarded,
    },
    joined?.acknowledgedVector,
  );
  return { row, text: applied.value.text };
}
