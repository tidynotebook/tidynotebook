import { Dexie } from 'dexie';
import { contentDigest } from '@tidynotebook/core';
import type { WaitingWords } from '@tidynotebook/sync';
import { guard, partitionRange, type FileRow } from '../database.ts';
import {
  validateAcceptedFile,
  validateDocument,
  validateDocumentUpdate,
} from '../migrations.ts';
import {
  foldDocumentRow,
  holdsUnversionedWork,
  unmarkedText,
} from './documents.ts';
import { localVersion, type LocalStoreContext } from './shared.ts';

const inNote = '[serverOrigin+accountId+workspaceId+fileId]';

/** The documents of one read. A key waits for a read, so each one is short. */
const readSize = 50;

type NoteKey = [string, string, string, string];

/**
 * Whether `text`, from the document of an earlier release, differs from the
 * version that the note follows. A save that waits in the queue is such a version.
 */
async function differsFromVersion(
  ctx: LocalStoreContext,
  text: string,
  file: FileRow,
): Promise<boolean> {
  const version = await localVersion(ctx, file);
  const digest = await Dexie.waitFor(contentDigest(text));
  return digest !== (version?.digest ?? file.acceptedHeadDigest);
}

/** The words of the notes from `keys`, in one transaction. */
async function readPart(
  ctx: LocalStoreContext,
  keys: readonly NoteKey[],
): Promise<WaitingWords[]> {
  const { tables } = ctx;
  const first = keys[0];
  const last = keys.at(-1);
  if (first === undefined || last === undefined) return [];
  const rows: unknown[] = await tables.documents.bulkGet([...keys]);
  const updates = (
    await tables.documentUpdates
      .where(inNote)
      .between(first, last, true, true)
      .toArray()
  ).map(validateDocumentUpdate);
  const found: WaitingWords[] = [];
  for (const [index, key] of keys.entries()) {
    if (rows[index] === undefined) continue;
    const row = validateDocument(rows[index]);
    const own = updates.filter((update) => update.fileId === row.fileId);
    const isMarked = holdsUnversionedWork(row, own);
    const text = isMarked ? null : unmarkedText(row);
    if (!isMarked && text === null) continue;
    const stored: unknown = await tables.acceptedFiles.get(key);
    if (stored === undefined) {
      // A snapshot left the note out, so it is in Trash or gone.
      if (isMarked) found.push({ fileId: row.fileId, sendsAtStart: false });
      continue;
    }
    const file = validateAcceptedFile(stored);
    const isTrashedOnServer =
      file.acceptedHeadRevisionId !== null && file.acceptedPath === null;
    if (file.deleted) {
      if (isMarked && isTrashedOnServer)
        found.push({ fileId: row.fileId, sendsAtStart: false });
      continue;
    }
    // The person can have given these words up in the earlier release, so only
    // an open sends them.
    if (text !== null) {
      if (await differsFromVersion(ctx, text, file))
        found.push({ fileId: row.fileId, sendsAtStart: false });
      continue;
    }
    const isDiscarded = foldDocumentRow(row, row, own)?.discarded === true;
    found.push({
      fileId: row.fileId,
      sendsAtStart: !isTrashedOnServer && !isDiscarded,
    });
  }
  return found;
}

/**
 * The notes whose document holds words that no version holds, or those of
 * `fileIds` alone. A deletion that waits here goes with the words of its note,
 * so that note is not one of them.
 */
export function waitingWords(
  ctx: LocalStoreContext,
  accountId: string,
  workspaceId: string,
  fileIds?: readonly string[],
): Promise<readonly WaitingWords[]> {
  const { serverOrigin, db, tables } = ctx;
  return guard('finding the words with no version', async () => {
    const { lower, upper } = partitionRange(
      serverOrigin,
      accountId,
      workspaceId,
    );
    const keys: NoteKey[] =
      fileIds === undefined
        ? await tables.documents
            .where(inNote)
            .between(lower, upper, true, true)
            .primaryKeys()
        : fileIds
            .map((fileId): NoteKey => [
              serverOrigin,
              accountId,
              workspaceId,
              fileId,
            ])
            .sort((left, right) => (left[3] < right[3] ? -1 : 1));
    const found: WaitingWords[] = [];
    for (let index = 0; index < keys.length; index += readSize)
      found.push(
        ...(await db.transaction(
          'r',
          [
            tables.documents,
            tables.documentUpdates,
            tables.acceptedFiles,
            tables.checkpoints,
          ],
          async () => readPart(ctx, keys.slice(index, index + readSize)),
        )),
      );
    return found;
  });
}
