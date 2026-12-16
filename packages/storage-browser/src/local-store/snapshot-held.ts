/**
 * The revisions of a snapshot that this device already holds.
 *
 * A file whose accepted head is the head of the snapshot did not change
 * between the stored cursor and the cursor of the snapshot: the server gives
 * each accepted change a new revision. The ordered feed would bring no record
 * of that file, so its rows already are what the snapshot states, and its
 * body needs no read.
 *
 * Only a head that the feed or a snapshot brought counts. A receipt of a save
 * moves the accepted head too, before the feed brings the work that the
 * server joined to that save.
 */
import { syncProtocolVersion } from '@tidynotebook/core';
import { readDocumentText } from '@tidynotebook/note-document';
import { guard, partitionRange, type FileRow } from '../database.ts';
import {
  validateAcceptedFile,
  validateContent,
  validateCursor,
  validateDocument,
  validateReceipt,
} from '../migrations.ts';
import type { LocalStoreContext } from './shared.ts';

/** The last part of each key of one partition. */
function lastParts(keys: readonly unknown[]): ReadonlySet<string> {
  const parts = new Set<string>();
  for (const key of keys) {
    const last: unknown = Array.isArray(key) ? key.at(-1) : undefined;
    if (typeof last === 'string') parts.add(last);
  }
  return parts;
}

/** What tells whether the rows of a file are complete. */
export type HeldRows = {
  readonly documents: ReadonlySet<string>;
  readonly contents: ReadonlySet<string>;
};

/**
 * Reads which documents and bodies one partition holds, by key alone, or
 * `null` when the device holds no cursor of this protocol version. The caller
 * opens a transaction over the cursors, the documents and the contents.
 */
export async function readHeldRows(
  ctx: LocalStoreContext,
  accountId: string,
  workspaceId: string,
  syncVersion: number,
): Promise<(HeldRows & { readonly cursor: string }) | null> {
  const { serverOrigin, tables } = ctx;
  const stored: unknown = await tables.cursors.get([
    serverOrigin,
    accountId,
    workspaceId,
  ]);
  if (stored === undefined) return null;
  const { cursor, syncVersion: version = 1 } = validateCursor(stored);
  if (version !== syncVersion) return null;
  const range = partitionRange(serverOrigin, accountId, workspaceId);
  return {
    cursor,
    documents: lastParts(
      await tables.documents
        .where('[serverOrigin+accountId+workspaceId+fileId]')
        .between(range.lower, range.upper, true, true)
        .primaryKeys(),
    ),
    contents: lastParts(
      await tables.contents
        .where('[serverOrigin+accountId+workspaceId+digest]')
        .between(range.lower, range.upper, true, true)
        .primaryKeys(),
    ),
  };
}

/** Whether the device holds every row of one accepted file. */
export function holdsFile(file: FileRow, rows: HeldRows): boolean {
  if (file.acceptedHeadRevisionId === null) return false;
  if (file.kind === 'attachment') return true;
  return (
    file.acceptedHeadDigest !== null &&
    rows.documents.has(file.fileId) &&
    rows.contents.has(file.acceptedHeadDigest)
  );
}

/** Whether a document that decodes reads as `text`. */
function readsAs(bytes: Uint8Array, text: string | null): boolean {
  try {
    return readDocumentText(bytes) === text;
  } catch {
    return false;
  }
}

/** The own saves to check in one read. */
const ownSaveBatchSize = 16;

/** The wanted revisions that the device holds, so no read brings them. */
export function heldRevisions(
  ctx: LocalStoreContext,
  accountId: string,
  workspaceId: string,
  wanted: readonly string[],
  syncVersion: number = syncProtocolVersion,
): Promise<ReadonlySet<string>> {
  const { serverOrigin, db, tables } = ctx;
  return guard('reading the revisions that this device holds', () =>
    db.transaction(
      'r',
      [
        tables.cursors,
        tables.documents,
        tables.contents,
        tables.acceptedFiles,
        tables.receipts,
      ],
      async () => {
        const held = new Set<string>();
        const rows = await readHeldRows(
          ctx,
          accountId,
          workspaceId,
          syncVersion,
        );
        if (rows === null) return held;
        const range = partitionRange(serverOrigin, accountId, workspaceId);
        const asked = new Set(wanted);
        const files = new Map<string, FileRow>();
        for (const row of await tables.acceptedFiles
          .where('[serverOrigin+accountId+workspaceId+fileId]')
          .between(range.lower, range.upper, true, true)
          .toArray()) {
          const file = validateAcceptedFile(row);
          const head = file.acceptedHeadRevisionId;
          if (head !== null && asked.has(head) && holdsFile(file, rows))
            files.set(head, file);
        }
        if (files.size === 0) return held;
        const readTo = BigInt(rows.cursor);
        const ownSaves: FileRow[] = [];
        for (const row of await tables.receipts
          .where('[serverOrigin+accountId+workspaceId+mutationId]')
          .between(range.lower, range.upper, true, true)
          .toArray()) {
          const receipt = validateReceipt(row);
          for (const revisionId of receipt.revisionIds) {
            const file = files.get(revisionId);
            if (file === undefined) continue;
            files.delete(revisionId);
            if (file.kind === 'note' && BigInt(receipt.cursor) <= readTo)
              ownSaves.push(file);
          }
        }
        for (const head of files.keys()) held.add(head);
        // A late answer to a save can name its own text as the accepted text
        // after the feed brought the joined one, so the two are compared.
        for (let at = 0; at < ownSaves.length; at += ownSaveBatchSize) {
          const batch = ownSaves.slice(at, at + ownSaveBatchSize);
          const documents = await tables.documents.bulkGet(
            batch.map(({ fileId }) => [
              serverOrigin,
              accountId,
              workspaceId,
              fileId,
            ]),
          );
          const contents = await tables.contents.bulkGet(
            batch.map(({ acceptedHeadDigest }) => [
              serverOrigin,
              accountId,
              workspaceId,
              acceptedHeadDigest ?? '',
            ]),
          );
          for (const [index, file] of batch.entries()) {
            const document: unknown = documents[index];
            const content: unknown = contents[index];
            if (
              file.acceptedHeadRevisionId !== null &&
              document !== undefined &&
              content !== undefined &&
              readsAs(
                validateDocument(document).bytes,
                validateContent(content).text,
              )
            )
              held.add(file.acceptedHeadRevisionId);
          }
        }
        return held;
      },
    ),
  );
}
