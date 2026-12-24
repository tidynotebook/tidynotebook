import { Dexie } from 'dexie';
import { contentDigest } from '@tidynotebook/core';
import { readDocumentText } from '@tidynotebook/note-document';
import type { WaitingWords } from '@tidynotebook/sync';
import {
  guard,
  partitionRange,
  type DocumentRow,
  type FileRow,
} from '../database.ts';
import {
  validateAcceptedFile,
  validateDocument,
  validateDocumentUpdate,
} from '../migrations.ts';
import {
  foldDocumentRow,
  holdsUnmarkedWork,
  holdsUnversionedWork,
} from './documents.ts';
import { localVersion, type LocalStoreContext } from './shared.ts';

const inNote = '[serverOrigin+accountId+workspaceId+fileId]';

/** The documents of one read. A key waits for a read, so each one is short. */
const readSize = 50;

type NoteKey = [string, string, string, string];

/**
 * Whether the document of an earlier release has another text than the version
 * that the note follows. A save that waits in the queue is such a version.
 */
async function differsFromVersion(
  ctx: LocalStoreContext,
  row: DocumentRow,
  file: FileRow,
): Promise<boolean> {
  const version = await localVersion(ctx, file);
  const digest = await Dexie.waitFor(
    contentDigest(readDocumentText(row.bytes)),
  );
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
    if (!isMarked && !holdsUnmarkedWork(row)) continue;
    const stored: unknown = await tables.acceptedFiles.get(key);
    if (stored === undefined) continue;
    const file = validateAcceptedFile(stored);
    if (file.deleted) continue;
    // The person can have given these words up in the earlier release, so only
    // an open sends them.
    if (!isMarked) {
      if (await differsFromVersion(ctx, row, file))
        found.push({ fileId: row.fileId, sendsAtStart: false });
      continue;
    }
    // Another device moved the note to Trash, and a version would bring it
    // back for everyone.
    const isTrashedElsewhere =
      file.acceptedHeadRevisionId !== null && file.acceptedPath === null;
    const isDiscarded = foldDocumentRow(row, row, own)?.discarded === true;
    found.push({
      fileId: row.fileId,
      sendsAtStart: !isTrashedElsewhere && !isDiscarded,
    });
  }
  return found;
}

/**
 * The live notes whose document holds words that no version holds, or the note
 * `fileId` alone.
 */
export function waitingWords(
  ctx: LocalStoreContext,
  accountId: string,
  workspaceId: string,
  fileId?: string,
): Promise<readonly WaitingWords[]> {
  const { serverOrigin, db, tables } = ctx;
  return guard('finding the words with no version', async () => {
    const { lower, upper } = partitionRange(
      serverOrigin,
      accountId,
      workspaceId,
    );
    const keys: NoteKey[] =
      fileId === undefined
        ? await tables.documents
            .where(inNote)
            .between(lower, upper, true, true)
            .primaryKeys()
        : [[serverOrigin, accountId, workspaceId, fileId]];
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
