/**
 * The queue and receipts area of the local store.
 *
 * The queue orders the mutations of one partition and records their state as
 * they are sent, acknowledged, conflicted, discarded, or reparented. An
 * acknowledgment marks the accepted checkpoints, advances the accepted head,
 * rebases the pending saves that follow, removes the parked saves that it
 * carried, and writes the receipt. Parking a save moves its unsent children to its
 * parent (`parked.ts`).
 */
import type { AcceptedChangeset, AcceptedRevision } from '@tidynotebook/core';
import {
  type LocalChange,
  type LocalConflict,
  type LocalStore,
  type QueueEntry,
} from '@tidynotebook/sync';
import {
  accountRange,
  guard,
  partitionRange,
  type CheckpointRow,
  type FileRow,
  type QueueRow,
} from '../database.ts';
import {
  validateAcceptedFile,
  validateCheckpoint,
  validateQueueRow,
  validateReceipt,
} from '../migrations.ts';
import { deletedFileTables, forgetUnlisted } from './deleted-words.ts';
import { discardSave } from './discarded-work.ts';
import {
  coverageAfter,
  keepAcknowledged,
  readStoredDocumentRow,
  type DocumentKey,
} from './documents.ts';
import { legacyWorkspaces } from './legacy.ts';
import { workspacesWithLostTasks } from './lost-task-marks.ts';
import { provenVersion } from './new-names.ts';
import { dropSupersededSaves, queueRowsOf, settleParked } from './parked.ts';
import { showDrafts } from './restored-name.ts';
import { recordMergeReview } from './reviews.ts';
import {
  canHoldLostWords,
  dropDeletedDrafts,
  dropSavedDrafts,
  draftsOfFile,
  storedCursor,
  writeRecovery,
  type LocalStoreContext,
} from './shared.ts';
import { takeParked } from './parked-retry.ts';
import { keepLost, loadTrashWords } from './trash-feed.ts';
import { renameUnsentNote } from './unsent-name.ts';

export type QueueSlice = Pick<
  LocalStore,
  | 'pending'
  | 'acceptedSaves'
  | 'queuedWorkspaces'
  | 'markSending'
  | 'noteFailedTry'
  | 'markConflict'
  | 'discardQueueEntry'
  | 'takeParked'
  | 'reparentQueueEntry'
  | 'renameUnsentNote'
  | 'acknowledge'
  | 'listLocalConflicts'
>;

const revisionOf = (
  { revisions }: AcceptedChangeset,
  { revisionId }: CheckpointRow,
): AcceptedRevision | undefined =>
  revisions.find((revision) => revision.revisionId === revisionId);

/**
 * The path that the server stored with one checkpoint, live or deleted. It can
 * differ from the submitted one when the server placed the save after a newer
 * head.
 */
const servedPathOf = (
  result: AcceptedChangeset,
  checkpoint: CheckpointRow,
): string => revisionOf(result, checkpoint)?.path ?? checkpoint.path;

/** The live path that the server holds after it accepted one checkpoint. */
const acceptedPathOf = (
  result: AcceptedChangeset,
  checkpoint: CheckpointRow,
): string | null =>
  (revisionOf(result, checkpoint)?.deleted ?? checkpoint.deleted)
    ? null
    : servedPathOf(result, checkpoint);

/**
 * The unsent saves that follow an accepted one, with the head that they name
 * from now on: the accepted save.
 *
 * When the server placed that save at the name of another device, they keep
 * the head that it named. The server finds their older name there, so it reads
 * the name as carried and not as a rename.
 *
 * The feed can move the accepted head first. A note still follows its own
 * saves then. An attachment keeps the older head, so its deletion cannot
 * remove content that this device never saw.
 */
function advanceFollowers(
  entry: QueueRow,
  checkpoint: CheckpointRow,
  placedPath: string,
  previousAcceptedHead: string | null,
  laterQueue: readonly QueueRow[],
): readonly QueueRow[] {
  const { fileId, revisionId } = checkpoint;
  const named = entry.input.expectedHeads[fileId] ?? null;
  let keepsNamed = placedPath !== checkpoint.path.normalize('NFC');
  const chain = new Set([revisionId]);
  const advanced: QueueRow[] = [];
  for (const row of laterQueue) {
    const followers = row.input.revisions.filter(
      (revision) =>
        revision.fileId === fileId &&
        revision.parents.some((parent) => chain.has(parent)),
    );
    if (followers.length === 0) continue;
    // The feed can bring the new name before the answer. Work that builds on
    // that name carries it, and so does all work after it.
    if (chain.size === 1 && followers.some(({ path }) => path === placedPath))
      keepsNamed = false;
    const head = (keepsNamed ? named : null) ?? revisionId;
    for (const { id } of followers) chain.add(id);
    const expected = row.input.expectedHeads[fileId];
    const isNote = followers.every(
      ({ content }) => content.kind === 'markdown',
    );
    if (
      row.state !== 'pending' ||
      row.digest !== null ||
      (expected !== previousAcceptedHead && !(isNote && expected === named))
    )
      continue;
    advanced.push({
      ...row,
      input: {
        ...row.input,
        expectedHeads: { ...row.input.expectedHeads, [fileId]: head },
      },
    });
  }
  return advanced;
}

/** The versions of one save, with the texts that the server has for them. */
async function sentVersions(
  ctx: LocalStoreContext,
  { accountId, workspaceId, mutationId, input }: QueueRow,
): Promise<readonly CheckpointRow[]> {
  const rows: unknown[] = await ctx.tables.checkpoints
    .where('[serverOrigin+accountId+workspaceId+mutationId]')
    .equals([ctx.serverOrigin, accountId, workspaceId, mutationId])
    .toArray();
  const versions: CheckpointRow[] = [];
  for (const row of rows) {
    const version = validateCheckpoint(row);
    const { fileId } = version;
    const file = await acceptedFileOf(ctx, accountId, workspaceId, fileId);
    versions.push(await provenVersion(ctx, file, version, input));
  }
  return versions;
}

/** One version once the server accepted it, at the path that it stored. */
const acceptedRow = (
  result: AcceptedChangeset,
  checkpoint: CheckpointRow,
): CheckpointRow => ({
  ...checkpoint,
  path: servedPathOf(result, checkpoint),
  accepted: true,
});

/**
 * One file after the late answer to a save.
 *
 * The feed brought this save before its answer, and what came after it, so the
 * file stays where the feed put it. The answer proves that no work waits at a
 * local head that still names the save.
 */
const fileAfterFeed = (
  file: FileRow,
  { fileId, revisionId }: CheckpointRow,
  { input }: QueueRow,
  acceptedPath: string | null,
): FileRow => ({
  ...file,
  // The feed is past this deletion, but the note is still at the version that
  // the deletion named. So a full download left the note out of the list. A
  // server that was restored from a backup gives its cursors again, so a live
  // note proves nothing here.
  ...(acceptedPath === null &&
    file.acceptedHeadRevisionId === input.expectedHeads[fileId] && {
      isLeftOut: true,
    }),
  ...(file.localHeadRevisionId === revisionId && {
    localHeadRevisionId: file.acceptedHeadRevisionId,
    path: file.acceptedPath ?? file.trashPath ?? file.path,
    deleted: file.acceptedPath === null,
  }),
});

/**
 * One file after the server accepted a save of it. `late` is the save when the
 * feed is already past it.
 */
function fileAfterAnswer(
  ctx: LocalStoreContext,
  file: FileRow | null,
  checkpoint: CheckpointRow,
  result: AcceptedChangeset,
  late: QueueRow | null,
): FileRow {
  const acceptedPath = acceptedPathOf(result, checkpoint);
  const { accountId, workspaceId, fileId, revisionId } = checkpoint;
  if (late !== null && file !== null && file.acceptedHeadRevisionId !== null)
    return fileAfterFeed(file, checkpoint, late, acceptedPath);
  // The path and the deletion state follow the accepted checkpoint while it is
  // still the local head. Later local work moves the local head past it, and
  // that work keeps whatever it set, so a checkpoint created after the
  // submission survives.
  const later =
    file !== null && file.localHeadRevisionId !== revisionId ? file : null;
  return {
    serverOrigin: ctx.serverOrigin,
    accountId,
    workspaceId,
    fileId,
    kind: file?.kind ?? 'note',
    // A restore takes the name of a deleted note from this row.
    path:
      later?.path ??
      (acceptedPath === null
        ? servedPathOf(result, checkpoint)
        : checkpoint.path),
    deleted: later?.deleted ?? acceptedPath === null,
    acceptedHeadRevisionId: revisionId,
    // A rename of a note in Trash states a text that the server did not take.
    acceptedHeadDigest:
      acceptedPath === null && !checkpoint.deleted
        ? (file?.acceptedHeadDigest ?? checkpoint.digest)
        : checkpoint.digest,
    acceptedPath,
    ...(acceptedPath === null && {
      trashPath: servedPathOf(result, checkpoint),
    }),
    ...(late !== null && file?.isLeftOut === true && { isLeftOut: true }),
    localHeadRevisionId: file?.localHeadRevisionId ?? revisionId,
    updatedAt: ctx.nowIso(),
  };
}

/** One queue row as the engine reads it. */
const entryOf = (row: QueueRow): QueueEntry => ({
  accountId: row.accountId,
  input: row.input,
  state: row.state,
  digest: row.digest,
  errorCode: row.errorCode,
  ...(row.failed && { failed: row.failed }),
});

/** The change that tells every tab to read the queue of one entry again. */
const queueChange = (entry: QueueRow): LocalChange => ({
  accountId: entry.accountId,
  workspaceId: entry.workspaceId,
  fileId: entry.input.revisions[0]?.fileId ?? null,
  kind: 'queue',
});

/**
 * The queue of one workspace while one answer is applied. It is read one time,
 * because an answer can accept a hundred saves of a queue of thousands.
 */
type ReadQueue = {
  /** The saves that wait, by mutation, in submission order. */
  readonly waiting: Map<string, QueueRow>;
  /** Whether a save waits for a decision of the person. */
  readonly holdsParked: boolean;
};

/** Reads the queue of each workspace one time, inside one transaction. */
function queueReader(ctx: LocalStoreContext, accountId: string) {
  const queues = new Map<string, ReadQueue>();
  return async (workspaceId: string): Promise<ReadQueue> => {
    const known = queues.get(workspaceId);
    if (known !== undefined) return known;
    const rows = await queueRowsOf(ctx, accountId, workspaceId);
    const read = {
      waiting: new Map(rows.map((row) => [row.mutationId, row])),
      holdsParked: rows.some((row) => row.state === 'conflict'),
    };
    queues.set(workspaceId, read);
    return read;
  };
}

/**
 * Takes an accepted save out of the read queue, and answers the later ones. Its
 * row is gone from the table, so no later answer may write it again.
 */
function takeSaved({ waiting }: ReadQueue, entry: QueueRow): QueueRow[] {
  waiting.delete(entry.mutationId);
  return [...waiting.values()].filter((row) => row.sequence > entry.sequence);
}

/** The notes of an answer whose words need another place on this device. */
type TrashedNotes = {
  /** The server has them in Trash, and this device showed them live. */
  readonly live: DocumentKey[];
  /** A draft of their deletion can hold words that no document took. */
  readonly withLostWords: DocumentKey[];
};

/**
 * Settles the drafts of a file that an accepted version leaves without work, and
 * shows those of a note that the answer brought back.
 */
const settleDrafts = async (
  ctx: LocalStoreContext,
  checkpoint: CheckpointRow,
  before: FileRow | null,
  after: FileRow,
  isRead: boolean,
  { withLostWords }: TrashedNotes,
): Promise<void> => {
  const { accountId, workspaceId, fileId, revisionId } = checkpoint;
  // A tombstone that the server accepted needs no draft. A leftover
  // deleted draft would shadow a later restore of the same file, so
  // it goes once this checkpoint is the local head and no later
  // local work depends on it.
  if (
    checkpoint.deleted &&
    before?.localHeadRevisionId !== null &&
    after.localHeadRevisionId === revisionId
  )
    await dropDeletedDrafts(ctx, accountId, workspaceId, fileId);
  if (isRead && before?.localHeadRevisionId === revisionId) {
    await dropSavedDrafts(ctx, checkpoint);
    // A draft that only carried the name of the save takes the one of the server.
    for (const draft of await draftsOfFile(ctx, accountId, workspaceId, fileId))
      if (draft.path === checkpoint.path && draft.path !== after.path)
        await ctx.tables.drafts.put({ ...draft, path: after.path });
  }
  // The drafts of an accepted deletion are gone now. The others are live again.
  if (before?.deleted === true && !after.deleted) await showDrafts(ctx, after);
  if (!checkpoint.deleted) return;
  const left = await draftsOfFile(ctx, accountId, workspaceId, fileId);
  if (left.some(canHoldLostWords))
    withLostWords.push({
      serverOrigin: ctx.serverOrigin,
      accountId,
      workspaceId,
      fileId,
    });
};

/** Notes that the answer to a save brought a note back, or put it in Trash. */
function noteMove(
  before: FileRow | null,
  after: FileRow,
  changes: LocalChange[],
  { live }: TrashedNotes,
): void {
  const { serverOrigin, accountId, workspaceId, fileId } = after;
  // Another device restored the note before a rename of this device arrived.
  if (before?.deleted === true && !after.deleted)
    changes.push({
      accountId,
      workspaceId,
      fileId,
      kind: 'file',
      restored: true,
    });
  // The server has the note in Trash, and this device showed it live.
  if (before?.deleted === false && after.acceptedPath === null)
    live.push({ serverOrigin, accountId, workspaceId, fileId });
}

async function acceptedFileOf(
  { serverOrigin, tables }: LocalStoreContext,
  accountId: string,
  workspaceId: string,
  fileId: string,
): Promise<FileRow | null> {
  const stored: unknown = await tables.acceptedFiles.get([
    serverOrigin,
    accountId,
    workspaceId,
    fileId,
  ]);
  return stored === undefined ? null : validateAcceptedFile(stored);
}

/**
 * Forgets each note of an accepted save that a full download left out after the
 * server took the save. The feed is past it, so nothing else would take the
 * note off the list.
 */
async function forgetLeftOut(
  ctx: LocalStoreContext,
  { accountId, workspaceId, input }: QueueRow,
  waiting: ReadonlyMap<string, QueueRow>,
): Promise<void> {
  const inUse = new Set(
    [...waiting.values()].flatMap((row) =>
      row.input.revisions.map(({ fileId }) => fileId),
    ),
  );
  for (const fileId of new Set(input.revisions.map((one) => one.fileId))) {
    if (inUse.has(fileId)) continue;
    const file = await acceptedFileOf(ctx, accountId, workspaceId, fileId);
    if (file?.isLeftOut === true)
      await forgetUnlisted(ctx, accountId, workspaceId, fileId);
  }
}

/** Keeps the unsent words of each note that an answer put in Trash. */
const keepWords = async (
  ctx: LocalStoreContext,
  { live, withLostWords }: TrashedNotes,
): Promise<void> => {
  if (live.length > 0) {
    const { keepAnswered } = await loadTrashWords();
    for (const change of await keepAnswered(ctx, live)) ctx.publish(change);
  }
  await keepLost(ctx, withLostWords);
};

/** The workspaces with saves, task changes or lost to-dos that wait. */
async function queuedWorkspaces(
  ctx: LocalStoreContext,
  accountId: string,
): Promise<readonly string[]> {
  const { serverOrigin, db, tables } = ctx;
  const queued = await guard('reading the queued workspaces', () =>
    db.transaction(
      'r',
      [tables.queue, tables.taskQueue, tables.legacySaves, tables.legacyDrafts],
      async () => {
        // The account wide index of the queue table answers this without a
        // second index and without a scan of the whole store. The caller
        // asks only which workspaces hold work, so the rows are reduced to
        // their distinct workspace.
        const range = accountRange(serverOrigin, accountId);
        const rows: unknown[] = await tables.queue
          .where('[serverOrigin+accountId+mutationId]')
          .between(range.lower, range.upper, true, true)
          .toArray();
        const found = new Set<string>();
        for (const key of await tables.taskQueue
          .where('[serverOrigin+accountId+workspaceId]')
          .between(range.lower, range.upper, true, true)
          .uniqueKeys())
          if (Array.isArray(key) && typeof key[2] === 'string')
            found.add(key[2]);
        for (const row of rows) found.add(validateQueueRow(row).workspaceId);
        // Work of release 0.4 that waits for placement is a save as well,
        // and only the engine of its workspace places it.
        for (const workspaceId of await legacyWorkspaces(ctx, accountId))
          found.add(workspaceId);
        return found;
      },
    ),
  );
  // A read of the lost to-dos that fails must not hold back the saves.
  const lost = await workspacesWithLostTasks(ctx, accountId).catch(() => []);
  return [...new Set([...queued, ...lost])];
}

function pendingSaves(
  { serverOrigin, db, tables }: LocalStoreContext,
  accountId: string,
  workspaceId: string,
): Promise<readonly QueueEntry[]> {
  return guard('reading the queue', () =>
    db.transaction('r', tables.queue, async () => {
      const range = partitionRange(serverOrigin, accountId, workspaceId);
      const rows: unknown[] = await tables.queue
        .where('[serverOrigin+accountId+workspaceId+sequence]')
        .between(range.lower, range.upper, true, true)
        .toArray();
      return rows.map((row: unknown) => validateQueueRow(row)).map(entryOf);
    }),
  );
}

function acceptedSaves(
  { serverOrigin, tables }: LocalStoreContext,
  accountId: string,
  workspaceId: string,
  mutationIds: readonly string[],
): Promise<ReadonlySet<string>> {
  return guard('reading the accepted saves', async () => {
    const rows: unknown[] = await tables.receipts.bulkGet(
      mutationIds.map((id): [string, string, string, string] => [
        serverOrigin,
        accountId,
        workspaceId,
        id,
      ]),
    );
    return new Set(
      rows.flatMap((row) =>
        row === undefined ? [] : [validateReceipt(row).mutationId],
      ),
    );
  });
}

export function createQueueSlice(ctx: LocalStoreContext): QueueSlice {
  const { serverOrigin, db, tables, nowIso, publish } = ctx;

  /** One queued mutation of one account, wherever its workspace is. */
  const queueEntryOf = async (
    accountId: string,
    mutationId: string,
  ): Promise<QueueRow | null> => {
    const stored: unknown = await tables.queue
      .where('[serverOrigin+accountId+mutationId]')
      .equals([serverOrigin, accountId, mutationId])
      .first();
    return stored === undefined ? null : validateQueueRow(stored);
  };

  /**
   * Applies the result of one accepted mutation, and answers its entry, or
   * `null` when the answer was already applied. The caller opens the
   * transaction over the tables of `acknowledge`, and writes `rebasedQueue`
   * after the last result, so a long queue is written one time.
   */
  const applyResult = async (
    accountId: string,
    result: AcceptedChangeset,
    rebasedQueue: Map<string, QueueRow>,
    readQueue: ReturnType<typeof queueReader>,
    changes: LocalChange[],
    trashed: TrashedNotes,
  ): Promise<QueueRow | null> => {
    const entry =
      rebasedQueue.get(result.mutationId) ??
      (await queueEntryOf(accountId, result.mutationId));
    // The queue entry is gone, so this answer was already applied.
    // Repeating it must change nothing.
    if (entry === null) return null;
    rebasedQueue.delete(entry.mutationId);
    const workspaceId = entry.workspaceId;
    for (const revision of entry.input.revisions)
      changes.push({
        accountId,
        workspaceId: entry.workspaceId,
        fileId: revision.fileId,
        kind: 'file',
      });
    // The entry leaves the queue, so every tab reads the queue again.
    // Only the lease tab sends, and the others learn from this alone
    // that the save reached the server.
    changes.push(queueChange(entry));
    await tables.queue.delete([
      serverOrigin,
      accountId,
      workspaceId,
      entry.mutationId,
    ]);
    const laterQueue = takeSaved(await readQueue(workspaceId), entry);
    const accepted = new Set(result.revisionIds);
    const readTo = await storedCursor(ctx, accountId, workspaceId);
    const isRead = readTo !== null && BigInt(readTo) >= BigInt(result.cursor);
    // The entry leaves the queue before the feed brings its work, so
    // the document keeps what the server acknowledged. It comes from
    // the updates that the server accepted, never from the document,
    // which can hold work typed since. It does not move the applied
    // state, and no save is shaped by it.
    const sent = entry.input.revisions.filter((revision) =>
      accepted.has(revision.id),
    );
    for (const { fileId } of sent) {
      const row = await readStoredDocumentRow(tables, {
        serverOrigin,
        accountId,
        workspaceId,
        fileId,
      });
      if (row !== null)
        await tables.documents.put(
          keepAcknowledged(row, coverageAfter(row, sent)),
        );
    }
    const newest = new Map<string, CheckpointRow>();
    for (const checkpoint of await sentVersions(ctx, entry)) {
      if (!accepted.has(checkpoint.revisionId)) continue;
      await tables.checkpoints.put(acceptedRow(result, checkpoint));
      const seen = newest.get(checkpoint.fileId);
      if (seen === undefined || checkpoint.sequence > seen.sequence)
        newest.set(checkpoint.fileId, checkpoint);
    }
    for (const [fileId, checkpoint] of newest) {
      // A save that joined work this device had not seen keeps its
      // own checkpoint for Review, in the transaction that accepts it.
      const merged = result.revisions.some(
        (revision) =>
          revision.revisionId === checkpoint.revisionId && revision.merged,
      );
      if (merged) {
        await recordMergeReview(
          ctx,
          accountId,
          workspaceId,
          checkpoint,
          result.cursor,
        );
        changes.push({ accountId, workspaceId, fileId, kind: 'review' });
      }
      const file = await acceptedFileOf(ctx, accountId, workspaceId, fileId);
      const next = fileAfterAnswer(
        ctx,
        file,
        checkpoint,
        result,
        isRead ? entry : null,
      );
      await tables.acceptedFiles.put(next);
      noteMove(file, next, changes, trashed);
      await settleDrafts(ctx, checkpoint, file, next, isRead, trashed);

      for (const row of advanceFollowers(
        entry,
        checkpoint,
        servedPathOf(result, checkpoint),
        file?.acceptedHeadRevisionId ?? null,
        laterQueue.map((later) => rebasedQueue.get(later.mutationId) ?? later),
      ))
        rebasedQueue.set(row.mutationId, row);
    }
    await forgetLeftOut(ctx, entry, (await readQueue(workspaceId)).waiting);
    // A receipt confirms this write. Only applying feed records can
    // advance the read cursor, or this device can miss intervening edits.
    await tables.receipts.put({
      serverOrigin,
      accountId,
      workspaceId,
      mutationId: entry.mutationId,
      revisionIds: [...result.revisionIds],
      cursor: result.cursor,
      acknowledgedAt: nowIso(),
    });
    return entry;
  };

  return {
    pending: pendingSaves.bind(null, ctx),

    acceptedSaves: acceptedSaves.bind(null, ctx),

    queuedWorkspaces: queuedWorkspaces.bind(null, ctx),

    async markSending(
      accountId: string,
      mutationId: string,
      digest: string,
    ): Promise<void> {
      const changes: LocalChange[] = [];
      await guard('marking a mutation as sending', () =>
        db.transaction('rw', tables.queue, async () => {
          const entry = await queueEntryOf(accountId, mutationId);
          if (entry === null) return;
          // The digest freezes on the first send. A retry repeats the same
          // operation, so a later value would describe a different request.
          await tables.queue.put({
            ...entry,
            state: 'sending',
            digest: entry.digest ?? digest,
          });
          changes.push({ ...queueChange(entry), sending: true });
        }),
      );
      for (const change of changes) publish(change);
    },

    noteFailedTry(accountId, mutationId, failed): Promise<void> {
      return guard('recording a failed try', () =>
        db.transaction('rw', tables.queue, async () => {
          const entry = await queueEntryOf(accountId, mutationId);
          if (entry !== null) await tables.queue.put({ ...entry, failed });
        }),
      );
    },

    async markConflict(
      accountId: string,
      mutationId: string,
      details,
    ): Promise<void> {
      const changes: LocalChange[] = [];
      await guard('marking a mutation as conflicting', () =>
        db.transaction(
          'rw',
          [
            tables.queue,
            tables.checkpoints,
            tables.acceptedFiles,
            tables.drafts,
            tables.recovery,
            tables.reviews,
          ],
          async () => {
            const entry = await queueEntryOf(accountId, mutationId);
            if (entry === null || entry.state === 'conflict') return;
            const parked: QueueRow = {
              ...entry,
              state: 'conflict',
              errorCode: details?.errorCode ?? entry.errorCode,
            };
            await tables.queue.put(parked);
            for (const copy of details?.recovery ?? []) {
              await writeRecovery(ctx, accountId, entry.workspaceId, copy);
              changes.push({
                accountId,
                workspaceId: entry.workspaceId,
                fileId: copy.fileId,
                kind: 'conflict',
              });
            }
            changes.push({
              accountId,
              workspaceId: entry.workspaceId,
              fileId: entry.input.revisions[0]?.fileId ?? null,
              kind: 'queue',
            });
            changes.push(...(await settleParked(ctx, parked)));
          },
        ),
      );
      for (const change of changes) publish(change);
    },

    async discardQueueEntry(
      accountId: string,
      mutationId: string,
      name: 'keep' | 'drop' = 'keep',
    ): Promise<void> {
      const changes: LocalChange[] = [];
      await guard('discarding a queued mutation', () =>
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
            const entry = await queueEntryOf(accountId, mutationId);
            if (entry === null) return;
            changes.push(
              ...(await discardSave(ctx, entry, name)),
              queueChange(entry),
            );
          },
        ),
      );
      for (const change of changes) publish(change);
    },

    takeParked: (...args) => takeParked(ctx, ...args),

    renameUnsentNote: (...args) => renameUnsentNote(ctx, ...args),

    async reparentQueueEntry(
      accountId: string,
      mutationId: string,
      expectedHeads: Readonly<Record<string, string | null>>,
    ): Promise<QueueEntry | null> {
      const changes: LocalChange[] = [];
      const moved = await guard('reparenting a queued mutation', () =>
        db.transaction('rw', tables.queue, async () => {
          const entry = await queueEntryOf(accountId, mutationId);
          if (entry === null) return null;
          // A sent mutation froze its body. Rewriting it would describe a
          // request that the frozen digest does not cover.
          if (entry.state === 'conflict') return null;
          const next: QueueRow = {
            ...entry,
            state: 'pending',
            digest: null,
            input: {
              ...entry.input,
              expectedHeads: { ...entry.input.expectedHeads, ...expectedHeads },
            },
          };
          await tables.queue.put(next);
          changes.push(queueChange(entry));
          return entryOf(next);
        }),
      );
      for (const change of changes) publish(change);
      return moved;
    },

    async acknowledge(
      accountId: string,
      results: readonly AcceptedChangeset[],
    ): Promise<void> {
      const changes: LocalChange[] = [];
      const trashed: TrashedNotes = { live: [], withLostWords: [] };
      await guard('acknowledging a request', () =>
        db.transaction(
          'rw',
          [...deletedFileTables(tables), tables.cursors, tables.receipts],
          async () => {
            const rebasedQueue = new Map<string, QueueRow>();
            const readQueue = queueReader(ctx, accountId);
            const applied: QueueRow[] = [];
            for (const result of results) {
              const entry = await applyResult(
                accountId,
                result,
                rebasedQueue,
                readQueue,
                changes,
                trashed,
              );
              if (entry !== null) applied.push(entry);
            }
            for (const row of rebasedQueue.values())
              await tables.queue.put(row);
            // A parked save whose work an accepted save carried is done: the
            // server holds every word of it now. This step also changes the
            // waiting saves, so it reads them after the write above.
            for (const entry of applied)
              if ((await readQueue(entry.workspaceId)).holdsParked)
                changes.push(...(await dropSupersededSaves(ctx, entry)));
          },
        ),
      );
      for (const change of changes) publish(change);
      await keepWords(ctx, trashed);
    },

    listLocalConflicts(
      accountId: string,
      workspaceId: string,
    ): Promise<readonly LocalConflict[]> {
      return this.pending(accountId, workspaceId).then((entries) =>
        entries
          .filter((entry) => entry.state === 'conflict')
          .flatMap((entry) =>
            entry.input.revisions.map((revision) => ({
              accountId: entry.accountId,
              fileId: revision.fileId,
              mutationId: entry.input.mutationId,
              input: entry.input,
              errorCode: entry.errorCode,
            })),
          ),
      );
    },
  };
}
