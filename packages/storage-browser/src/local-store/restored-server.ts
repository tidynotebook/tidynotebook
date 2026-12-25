/**
 * The accepted work of this device that the server lost.
 *
 * A server that comes back from a backup does not know the newest versions of
 * a device. The device then holds the only copy of those words. It keeps them
 * as work with no version on the state that the server went back to, and the
 * app sends such work as it sends the words of an earlier page.
 */
import {
  documentStateVector,
  encodeDocumentDelta,
  observeDocument,
  readDocumentText,
  startDocument,
} from '@tidynotebook/note-document';
import type { FileVersion, RevisionInput } from '@tidynotebook/core';
import type {
  LocalStore,
  SnapshotFacts,
  SnapshotFile,
} from '@tidynotebook/sync';
import {
  guard,
  partitionRange,
  type DocumentRow,
  type FileRow,
  type ReceiptRow,
  type SnapshotItemRow,
  type SnapshotRow,
} from '../database.ts';
import {
  validateAcceptedFile,
  validateCheckpoint,
  validateCursor,
  validateReceipt,
} from '../migrations.ts';
import { discardSave } from './discarded-work.ts';
import {
  readDocumentRow,
  writeDocumentRow,
  type DocumentKey,
} from './documents.ts';
import { queueRowsOf } from './parked.ts';
import {
  draftBase,
  draftsOfFile,
  moveOffRemoved,
  type LocalStoreContext,
} from './shared.ts';

const inNote = '[serverOrigin+accountId+workspaceId+fileId]';

/** Whether a row stands for a note that only this device holds after a loss. */
const isLostNote = (file: FileRow): boolean =>
  file.acceptedHeadRevisionId === null && file.localHeadRevisionId === null;

function versionsToCheck(
  ctx: LocalStoreContext,
  accountId: string,
  workspaceId: string,
  served: readonly SnapshotFile[],
): Promise<readonly FileVersion[]> {
  const { serverOrigin, db, tables } = ctx;
  const heads = new Set(served.map(({ revisionId }) => revisionId));
  return guard('finding the work that the server can lack', () =>
    db.transaction('r', tables.acceptedFiles, async () => {
      const range = partitionRange(serverOrigin, accountId, workspaceId);
      const files: unknown[] = await tables.acceptedFiles
        .where(inNote)
        .between(range.lower, range.upper, true, true)
        .toArray();
      return files.flatMap((stored) => {
        const {
          fileId,
          kind,
          acceptedHeadRevisionId: revisionId,
        } = validateAcceptedFile(stored);
        return kind !== 'note' || revisionId === null || heads.has(revisionId)
          ? []
          : [{ fileId, revisionId }];
      });
    }),
  );
}

/** The receipts of one workspace. The caller opens the transaction. */
async function receiptsOf(
  { serverOrigin, tables }: LocalStoreContext,
  accountId: string,
  workspaceId: string,
): Promise<ReceiptRow[]> {
  const range = partitionRange(serverOrigin, accountId, workspaceId);
  const stored: unknown[] = await tables.receipts
    .where('[serverOrigin+accountId+workspaceId+mutationId]')
    .between(range.lower, range.upper, true, true)
    .toArray();
  return stored.map((row) => validateReceipt(row));
}

function savesToCheck(
  ctx: LocalStoreContext,
  accountId: string,
  workspaceId: string,
): Promise<readonly FileVersion[]> {
  const { serverOrigin, db, tables } = ctx;
  return guard('finding the saves that the feed did not bring', () =>
    db.transaction(
      'r',
      [tables.receipts, tables.cursors, tables.checkpoints],
      async () => {
        const cursor: unknown = await tables.cursors.get([
          serverOrigin,
          accountId,
          workspaceId,
        ]);
        if (cursor === undefined) return [];
        const { currentAt } = validateCursor(cursor);
        const saves: FileVersion[] = [];
        for (const receipt of await receiptsOf(ctx, accountId, workspaceId)) {
          if (currentAt !== undefined && receipt.acknowledgedAt < currentAt)
            continue;
          const versions: unknown[] = await tables.checkpoints
            .where('[serverOrigin+accountId+workspaceId+mutationId]')
            .equals([serverOrigin, accountId, workspaceId, receipt.mutationId])
            .toArray();
          for (const stored of versions) {
            const { fileId, revisionId } = validateCheckpoint(stored);
            saves.push({ fileId, revisionId });
          }
        }
        return saves;
      },
    ),
  );
}

/** The state that the server has of one note after the loss. */
type ServedNote = Pick<SnapshotItemRow, 'revisionId' | 'path' | 'digest'> & {
  readonly serverTime: string | null;
};

/** The version of a waiting save on the state that the server has now. */
function rebased(
  revision: RevisionInput,
  row: DocumentRow | null,
  first: { readonly parents: readonly string[] } | null,
): RevisionInput {
  const placed: RevisionInput =
    first === null ? revision : { ...revision, ...first };
  if (placed.content.kind !== 'markdown' || row === null) return placed;
  const { document } = placed.content;
  return {
    ...placed,
    content: {
      kind: 'markdown',
      document: {
        ...document,
        observed: observeDocument(row.bytes),
        // The first save carries all that the server lacks, so each later one
        // finds the work that it builds on.
        ...(first !== null &&
          !placed.deleted && {
            work: {
              kind: 'update',
              update: encodeDocumentDelta(row.bytes, row.appliedVector),
            },
          }),
      },
    },
  };
}

/**
 * Puts the waiting saves, the versions and the drafts of one note on the
 * version `head`, because the server knows none of the versions that they name.
 * Answers the revisions of the saves that still wait.
 */
async function rebaseNote(
  ctx: LocalStoreContext,
  file: FileRow,
  row: DocumentRow | null,
  head: string | null,
): Promise<ReadonlySet<string>> {
  const { serverOrigin, tables } = ctx;
  const { accountId, workspaceId, fileId } = file;
  const saves = (await queueRowsOf(ctx, accountId, workspaceId)).filter(
    ({ input }) => input.revisions.some((entry) => entry.fileId === fileId),
  );
  const unsent = new Set(
    saves.flatMap(({ input }) => input.revisions.map(({ id }) => id)),
  );
  const lost = new Map<string, string | null>();
  const lose = (revisionId: string | null): void => {
    if (revisionId !== null && revisionId !== head && !unsent.has(revisionId))
      lost.set(revisionId, head);
  };
  lose(file.acceptedHeadRevisionId);
  const versions: unknown[] = await tables.checkpoints
    .where(inNote)
    .equals([serverOrigin, accountId, workspaceId, fileId])
    .toArray();
  for (const stored of versions) {
    const version = validateCheckpoint(stored);
    lose(version.revisionId);
    for (const parent of version.parents) lose(parent);
  }
  for (const draft of await draftsOfFile(ctx, accountId, workspaceId, fileId))
    lose(draftBase(draft));
  await moveOffRemoved(ctx, accountId, workspaceId, fileId, lost, 'follow');

  let isFirst = true;
  for (const save of saves) {
    if (save.state === 'conflict') continue;
    const revisions: RevisionInput[] = [];
    for (const revision of save.input.revisions) {
      if (revision.fileId !== fileId) {
        revisions.push(revision);
        continue;
      }
      const parents = head === null ? [] : [head];
      const { restoredFrom } = revision;
      revisions.push(
        rebased(
          {
            ...revision,
            // The server does not know the deletion that this save ends.
            restoredFrom:
              restoredFrom !== null && lost.has(restoredFrom)
                ? null
                : restoredFrom,
          },
          row,
          isFirst ? { parents } : null,
        ),
      );
      isFirst = false;
    }
    await tables.queue.put({
      ...save,
      // The body is another one now, so the digest of the first try goes.
      state: 'pending',
      digest: null,
      input: {
        ...save.input,
        revisions,
        expectedHeads: { ...save.input.expectedHeads, [fileId]: head },
      },
    });
  }
  return unsent;
}

/**
 * Puts a refused save on the version that the server has now, when it names
 * another one that does not wait here. An editor that was open during the read
 * of a restored server can still save on a version that the server lost. The
 * answer is `false` when the save names no such version.
 */
function followServedHead(
  ctx: LocalStoreContext,
  accountId: string,
  workspaceId: string,
  mutationId: string,
): Promise<boolean> {
  const { serverOrigin, db, tables } = ctx;
  return guard('moving a save to the version of the server', () =>
    db.transaction(
      'rw',
      [
        tables.queue,
        tables.checkpoints,
        tables.acceptedFiles,
        tables.drafts,
        tables.documents,
        tables.documentUpdates,
      ],
      async () => {
        const saves = await queueRowsOf(ctx, accountId, workspaceId);
        const waiting = new Set(
          saves.flatMap(({ input }) => input.revisions.map(({ id }) => id)),
        );
        const save = saves.find((row) => row.mutationId === mutationId);
        let isMoved = false;
        for (const { fileId, parents } of save?.input.revisions ?? []) {
          const key = { serverOrigin, accountId, workspaceId, fileId };
          const stored: unknown = await tables.acceptedFiles.get([
            serverOrigin,
            accountId,
            workspaceId,
            fileId,
          ]);
          if (stored === undefined) continue;
          const file = validateAcceptedFile(stored);
          const head = file.acceptedHeadRevisionId;
          if (parents.every((id) => id === head || waiting.has(id))) continue;
          await rebaseNote(ctx, file, await readDocumentRow(tables, key), head);
          isMoved = true;
        }
        return isMoved;
      },
    ),
  );
}

/** Keeps the name and the text of a note that no version of it holds. */
async function writeDraft(
  ctx: LocalStoreContext,
  file: FileRow,
  row: DocumentRow,
  base: string | null,
): Promise<void> {
  const { serverOrigin, accountId, workspaceId, fileId, path } = file;
  const drafts = await draftsOfFile(ctx, accountId, workspaceId, fileId);
  if (drafts.length === 0)
    await ctx.tables.drafts.put({
      serverOrigin,
      accountId,
      workspaceId,
      fileId,
      path,
      workingCopyId: ctx.newId(),
      baseRevisionId: base,
      text: readDocumentText(row.bytes),
      deleted: false,
      sequence: 1,
      documentVector: documentStateVector(row.bytes),
      lastCheckpointId: null,
      savedAt: ctx.nowIso(),
    });
}

/** Keeps a note that the server does not know as a note of this device. */
async function keepLostNote(
  ctx: LocalStoreContext,
  file: FileRow,
): Promise<boolean> {
  const { tables } = ctx;
  const { serverOrigin, accountId, workspaceId, fileId } = file;
  const key: DocumentKey = { serverOrigin, accountId, workspaceId, fileId };
  const stored = await readDocumentRow(tables, key);
  if (stored === null) return false;
  const row = await writeDocumentRow(tables, {
    ...stored,
    appliedVector: documentStateVector(startDocument('')),
    acknowledgedVector: null,
    unversioned: true,
    discarded: false,
  });
  if (file.deleted) {
    // The note is in Trash here, so its deletion has nothing left to delete.
    for (const save of await queueRowsOf(ctx, accountId, workspaceId))
      if (save.input.revisions.every((entry) => entry.fileId === fileId))
        await discardSave(ctx, save, 'keep');
    // Another device can bring the note back with fewer words. The document
    // keeps its words for that, and no accepted text says that they are saved.
    await tables.acceptedFiles.put({ ...file, acceptedHeadDigest: null });
    return false;
  }
  const unsent = await rebaseNote(ctx, file, row, null);
  const head = file.localHeadRevisionId;
  const waits = head !== null && unsent.has(head);
  await tables.acceptedFiles.put({
    ...file,
    acceptedHeadRevisionId: null,
    acceptedHeadDigest: null,
    acceptedPath: null,
    localHeadRevisionId: waits ? head : null,
  });
  if (!waits) await writeDraft(ctx, file, row, null);
  return true;
}

/**
 * The row of a note as if the device had always followed the state that the
 * server has now. A name that is newer than that state stays in a draft, unless
 * another note has it now.
 */
async function followServed(
  ctx: LocalStoreContext,
  file: FileRow,
  served: ServedNote,
  isNameFree: boolean,
): Promise<{ readonly file: FileRow; readonly keepsName: boolean }> {
  const { serverOrigin, accountId, workspaceId, fileId } = file;
  const key: DocumentKey = { serverOrigin, accountId, workspaceId, fileId };
  const row = await readDocumentRow(ctx.tables, key);
  const unsent = await rebaseNote(ctx, file, row, served.revisionId);
  const head = file.localHeadRevisionId;
  const waits = head !== null && unsent.has(head);
  const keepsName =
    row !== null &&
    !waits &&
    !file.deleted &&
    file.path !== served.path &&
    isNameFree &&
    served.serverTime !== null &&
    Date.parse(served.serverTime) < Date.parse(file.updatedAt);
  if (keepsName) {
    await writeDraft(ctx, file, row, served.revisionId);
    await writeDocumentRow(ctx.tables, {
      ...row,
      unversioned: true,
      discarded: false,
    });
  }
  return {
    keepsName,
    file: {
      ...file,
      path: waits ? file.path : served.path,
      deleted: waits && file.deleted,
      acceptedHeadRevisionId: served.revisionId,
      acceptedHeadDigest: served.digest,
      acceptedPath: served.path,
      localHeadRevisionId: waits ? head : served.revisionId,
    },
  };
}

/** The notes whose accepted head the server does not know. */
export function lostFilesOf(
  files: Iterable<FileRow>,
  { lostRevisions }: SnapshotFacts,
): ReadonlySet<string> {
  const lost = new Set<string>();
  if (lostRevisions === undefined || lostRevisions.size === 0) return lost;
  for (const { fileId, acceptedHeadRevisionId: head } of files)
    if (head !== null && lostRevisions.has(head)) lost.add(fileId);
  return lost;
}

/**
 * Keeps the work that the server lost, in the transaction of the activation
 * and after the documents of the snapshot. `files` takes the row that each lost
 * note has now. Answers the notes that the snapshot leaves out and that stay,
 * and how many notes go back to the server.
 */
export async function keepLostWork(
  ctx: LocalStoreContext,
  files: Map<string, FileRow>,
  served: ReadonlyMap<string, SnapshotItemRow>,
  lostFiles: ReadonlySet<string>,
  lostDocuments: ReadonlySet<string>,
): Promise<{ readonly kept: ReadonlySet<string>; readonly count: number }> {
  const back = new Set(lostDocuments);
  const kept = new Set<string>();
  const holders = new Map(
    [...served.values()].map((item) => [item.path.toLowerCase(), item.fileId]),
  );
  const isFree = (path: string, fileId: string): boolean =>
    (holders.get(path.toLowerCase()) ?? fileId) === fileId;
  for (const [fileId, file] of files)
    if (isLostNote(file) && !served.has(fileId)) kept.add(fileId);
  for (const fileId of lostFiles) {
    const file = files.get(fileId);
    if (file === undefined) continue;
    const item = served.get(fileId);
    if (item === undefined) {
      if (!(await keepLostNote(ctx, file))) continue;
      kept.add(fileId);
      back.add(fileId);
    } else {
      const followed = await followServed(
        ctx,
        file,
        item,
        isFree(file.path, fileId),
      );
      files.set(fileId, followed.file);
      if (followed.keepsName) back.add(fileId);
    }
  }
  return { kept, count: back.size };
}

/**
 * Removes the receipts of versions that the server lost. Its next versions take
 * the same positions, and a receipt would then say that one of them was read.
 */
export async function dropLostReceipts(
  ctx: LocalStoreContext,
  { serverOrigin, accountId, workspaceId, cursor }: SnapshotRow,
): Promise<void> {
  for (const receipt of await receiptsOf(ctx, accountId, workspaceId))
    if (BigInt(receipt.cursor) > BigInt(cursor))
      await ctx.tables.receipts.delete([
        serverOrigin,
        accountId,
        workspaceId,
        receipt.mutationId,
      ]);
}

/** What a pass asks of this device after a restore of the server. */
export type RestoredServerChecks = Pick<
  LocalStore,
  'savesToCheck' | 'versionsToCheck' | 'followServedHead'
>;

export function restoredServerChecks(
  ctx: LocalStoreContext,
): RestoredServerChecks {
  return {
    savesToCheck: (...args) => savesToCheck(ctx, ...args),
    versionsToCheck: (...args) => versionsToCheck(ctx, ...args),
    followServedHead: (...args) => followServedHead(ctx, ...args),
  };
}
