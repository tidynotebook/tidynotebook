/**
 * The files of a snapshot that this device already holds.
 *
 * A held file needs no read, so its rows must be what the full download would
 * write. The proof comes from the rows and not from how they came to be:
 *
 * - the row states the revision, the path, the kind and the deletion state
 *   that the page of the snapshot states, and no local head is ahead of it;
 * - a snapshot wrote the row last, so its time is the time of the server. The
 *   feed and a receipt write the time of this device;
 * - the stored body hashes to the digest of that revision, and the document
 *   reads as that body. A body that the feed stored can hold an edit of this
 *   device that was not sent, and it then fails the hash;
 * - no draft and no waiting editor work belongs to the file, because the
 *   download settles both;
 * - no receipt past the stored cursor names the revision, because the feed
 *   has not brought the work that the server joined to that save.
 *
 * Each file that fails one of these is read from the server.
 */
import { contentDigest } from '@tidynotebook/core';
import { readDocumentText } from '@tidynotebook/note-document';
import {
  LocalStorageError,
  type HeldFile,
  type SnapshotFile,
} from '@tidynotebook/sync';
import {
  guard,
  partitionRange,
  type FileRow,
  type SnapshotRow,
} from '../database.ts';
import {
  validateAcceptedFile,
  validateContent,
  validateDocument,
  validateReceipt,
} from '../migrations.ts';
import { storedCursor, type LocalStoreContext } from './shared.ts';

/** One part of each key of one partition. */
function keyParts(
  keys: readonly unknown[],
  position: number,
): ReadonlySet<string> {
  const parts = new Set<string>();
  for (const key of keys) {
    const part: unknown = Array.isArray(key) ? key[position] : undefined;
    if (typeof part === 'string') parts.add(part);
  }
  return parts;
}

/**
 * Refuses a plan when another engine stored a later state since the server
 * made the snapshot. A cursor that did not move can be later than the plan
 * when the server came back from a backup, and the device then follows it.
 */
export function refuseOlderPlan(
  stored: string | null,
  baseCursor: string | null | undefined,
  planCursor: string,
): void {
  if (
    stored !== null &&
    stored !== baseCursor &&
    BigInt(stored) > BigInt(planCursor)
  )
    throw new LocalStorageError(
      'aborted',
      'the device holds a later state than this snapshot',
    );
}

/** What tells, by key alone, whether the rows of a file are complete. */
type PresentRows = {
  readonly documents: ReadonlySet<string>;
  readonly contents: ReadonlySet<string>;
  /** The revisions of own saves whose record the feed has not brought. */
  readonly unconfirmed: ReadonlySet<string>;
};

async function readPresentRows(
  ctx: LocalStoreContext,
  accountId: string,
  workspaceId: string,
  cursor: string,
): Promise<PresentRows> {
  const { serverOrigin, tables } = ctx;
  const range = partitionRange(serverOrigin, accountId, workspaceId);
  const readTo = BigInt(cursor);
  const unconfirmed = new Set<string>();
  for (const row of await tables.receipts
    .where('[serverOrigin+accountId+workspaceId+mutationId]')
    .between(range.lower, range.upper, true, true)
    .toArray()) {
    const receipt = validateReceipt(row);
    if (BigInt(receipt.cursor) > readTo)
      for (const revisionId of receipt.revisionIds) unconfirmed.add(revisionId);
  }
  return {
    unconfirmed,
    documents: keyParts(
      await tables.documents
        .where('[serverOrigin+accountId+workspaceId+fileId]')
        .between(range.lower, range.upper, true, true)
        .primaryKeys(),
      3,
    ),
    contents: keyParts(
      await tables.contents
        .where('[serverOrigin+accountId+workspaceId+digest]')
        .between(range.lower, range.upper, true, true)
        .primaryKeys(),
      3,
    ),
  };
}

function isPresent(file: FileRow, rows: PresentRows): boolean {
  if (
    file.acceptedHeadRevisionId === null ||
    file.acceptedHeadDigest === null ||
    rows.unconfirmed.has(file.acceptedHeadRevisionId)
  )
    return false;
  return (
    file.kind === 'attachment' ||
    (rows.documents.has(file.fileId) &&
      rows.contents.has(file.acceptedHeadDigest))
  );
}

/** Whether a row with no local work states what the snapshot states. */
function statesFile(file: FileRow, served: SnapshotFile): boolean {
  return (
    file.acceptedHeadRevisionId === served.revisionId &&
    file.localHeadRevisionId === served.revisionId &&
    file.kind === served.fileKind &&
    file.path === served.path &&
    file.deleted === served.deleted &&
    file.acceptedPath === (served.deleted ? null : served.path) &&
    file.updatedAt === file.acceptedAt
  );
}

async function holdsServerText(
  bytes: Uint8Array,
  text: string | null,
  digest: string | null,
): Promise<boolean> {
  if (text === null || (await contentDigest(text)) !== digest) return false;
  try {
    return readDocumentText(bytes) === text;
  } catch {
    return false;
  }
}

/** The notes to read in one transaction. */
const checkBatchSize = 16;

/** How long the check works before it lets the page handle its events. */
const checkSliceMs = 16;

/** The files of a plan that the device holds, and the cursor they hold at. */
export type HeldFiles = {
  readonly cursor: string | null;
  readonly files: readonly HeldFile[];
};

/**
 * The served files that need no read.
 *
 * The bodies are hashed between two transactions, because a transaction ends
 * while it waits for a hash. Each result stays true while the stored cursor
 * does not move: only work of the server changes an accepted body, and work
 * of this device that comes later does not.
 */
export async function findHeldFiles(
  ctx: LocalStoreContext,
  accountId: string,
  workspaceId: string,
  served: readonly SnapshotFile[],
  planCursor: string,
  syncVersion: number,
): Promise<HeldFiles> {
  const { serverOrigin, db, tables } = ctx;
  if (served.length === 0) return { cursor: null, files: [] };
  const range = partitionRange(serverOrigin, accountId, workspaceId);
  const { cursor, candidates } = await guard(
    'reading the files that this device holds',
    () =>
      db.transaction(
        'r',
        [
          tables.cursors,
          tables.documents,
          tables.documentUpdates,
          tables.drafts,
          tables.contents,
          tables.acceptedFiles,
          tables.receipts,
        ],
        async () => {
          const found: FileRow[] = [];
          const at = await storedCursor(
            ctx,
            accountId,
            workspaceId,
            syncVersion,
          );
          // A server that came back from a backup can give its cursors a
          // second time, so nothing is taken as known there.
          if (at === null || BigInt(planCursor) < BigInt(at))
            return { cursor: at, candidates: found };
          const rows = await readPresentRows(ctx, accountId, workspaceId, at);
          const drafts = keyParts(
            await tables.drafts
              .where('[serverOrigin+accountId+workspaceId+fileId]')
              .between(range.lower, range.upper, true, true)
              .uniqueKeys(),
            3,
          );
          const waiting = keyParts(
            await tables.documentUpdates
              .where('[serverOrigin+accountId+workspaceId+fileId]')
              .between(range.lower, range.upper, true, true)
              .uniqueKeys(),
            3,
          );
          const servedByFile = new Map(
            served.map((file) => [file.fileId, file]),
          );
          for (const row of await tables.acceptedFiles
            .where('[serverOrigin+accountId+workspaceId+fileId]')
            .between(range.lower, range.upper, true, true)
            .toArray()) {
            const file = validateAcceptedFile(row);
            const state = servedByFile.get(file.fileId);
            if (
              state !== undefined &&
              statesFile(file, state) &&
              isPresent(file, rows) &&
              !drafts.has(file.fileId) &&
              !waiting.has(file.fileId)
            )
              found.push(file);
          }
          return { cursor: at, candidates: found };
        },
      ),
  );
  const held: HeldFile[] = [];
  const hold = (file: FileRow): void => {
    if (file.acceptedHeadRevisionId !== null)
      held.push({
        revisionId: file.acceptedHeadRevisionId,
        digest: file.acceptedHeadDigest,
        path: file.acceptedPath,
      });
  };
  for (const file of candidates) if (file.kind === 'attachment') hold(file);
  const notes = candidates.filter((file) => file.kind === 'note');
  let sliceStart = performance.now();
  for (let at = 0; at < notes.length; at += checkBatchSize) {
    const batch = notes.slice(at, at + checkBatchSize);
    const [documents, contents] = await guard(
      'reading the notes that this device holds',
      () =>
        db.transaction('r', [tables.documents, tables.contents], async () => [
          await tables.documents.bulkGet(
            batch.map(({ fileId }) => [
              serverOrigin,
              accountId,
              workspaceId,
              fileId,
            ]),
          ),
          await tables.contents.bulkGet(
            batch.map(({ acceptedHeadDigest }) => [
              serverOrigin,
              accountId,
              workspaceId,
              acceptedHeadDigest ?? '',
            ]),
          ),
        ]),
    );
    for (const [index, file] of batch.entries()) {
      const document: unknown = documents?.[index];
      const content: unknown = contents?.[index];
      if (document === undefined || content === undefined) continue;
      if (performance.now() - sliceStart > checkSliceMs) {
        await new Promise((resolve) => setTimeout(resolve, 0));
        sliceStart = performance.now();
      }
      if (
        await holdsServerText(
          validateDocument(document).bytes,
          validateContent(content).text,
          file.acceptedHeadDigest,
        )
      )
        hold(file);
    }
  }
  return { cursor, files: held };
}

/**
 * The file of each revision that a plan left to the rows of this device, and
 * that still is what the staging saw, in the transaction of the activation.
 *
 * A moved cursor means that another engine brought work of the server since
 * the staging, so nothing counts as held. A receipt can move a head, its
 * digest or its path without the cursor. A file that differs is missing from
 * the answer, so the plan reads as incomplete.
 */
export async function stillHeldFiles(
  ctx: LocalStoreContext,
  plan: SnapshotRow,
  cursor: string | null,
  files: Iterable<FileRow>,
): Promise<ReadonlyMap<string, string>> {
  const held = new Map<string, string>();
  const planned = new Map(
    (plan.heldFiles ?? []).map((file) => [file.revisionId, file]),
  );
  if (planned.size === 0 || cursor === null || cursor !== plan.baseCursor)
    return held;
  const rows = await readPresentRows(
    ctx,
    plan.accountId,
    plan.workspaceId,
    cursor,
  );
  for (const file of files) {
    const head = file.acceptedHeadRevisionId;
    const seen = head === null ? undefined : planned.get(head);
    if (
      head !== null &&
      seen !== undefined &&
      seen.digest === file.acceptedHeadDigest &&
      seen.path === file.acceptedPath &&
      isPresent(file, rows)
    )
      held.set(head, file.fileId);
  }
  return held;
}
