/**
 * The versions area of the local store.
 *
 * A checkpoint is one transaction that writes the content, the immutable
 * checkpoint with its parent, the local head, and the queue entry. Either all
 * of them exist or none does, so a queued mutation always has the bytes it
 * refers to and a stored checkpoint always has a parent. `listCheckpoints`
 * reads the local history of one file.
 */
import {
  deletionSave,
  foldDocumentRow,
  foldTextIntoDocument,
  freezeDocument,
  frozenText,
  generationOf,
  holdsUnsentWork,
  holdsUnversionedWork,
  markAfter,
  pendingDocumentUpdates,
  pendingUpdatesPassBound,
  readDocumentRow,
  readStoredDocumentRow,
  refuseMissing,
  refuseOtherGeneration,
  writeDocumentRow,
  writeVersionedRow,
  type DocumentKey,
} from './documents.ts';
import { Dexie } from 'dexie';
import {
  applyDocumentUpdate,
  documentStateVector,
  readDocumentText,
  startDocument,
  stateVectorCovers,
} from '@tidynotebook/note-document';
import { contentDigest } from '@tidynotebook/core';
import type { ChangesetInput } from '@tidynotebook/core';
import {
  LocalStorageError,
  shouldCheckpoint,
  type CheckpointRecord,
  type CheckpointSource,
  type Draft,
  type LocalStore,
  type NoteDocument,
  type QueueEntry,
} from '@tidynotebook/sync';
import {
  guard,
  type CheckpointRow,
  type DocumentRow,
  type FileRow,
  type Tables,
} from '../database.ts';
import {
  validateAcceptedFile,
  validateCheckpoint,
  validateContent,
  validateDraft,
} from '../migrations.ts';
import { draftRow, moveDraftWork } from './draft-work.ts';
import { placeOfNextSave } from './parked.ts';
import { servedNamesOf } from './restored-name.ts';
import {
  anchorOfDraft,
  byteLength,
  expectedHeadOfNextSave,
  nextCheckpointSequence,
  nextQueueSequence,
  pathOfFile,
  pathOfSave,
  type LocalStoreContext,
} from './shared.ts';
import { waitingWords } from './waiting-words.ts';

export type VersionsSlice = Pick<
  LocalStore,
  | 'checkpoint'
  | 'listCheckpoints'
  | 'readRevisionText'
  | 'readNoteDocument'
  | 'waitingWords'
  | 'mergeNoteWork'
  | 'appendNoteWork'
>;

/** The state that a new version is compared with. */
type PreviousVersion = Pick<
  CheckpointRow,
  'revisionId' | 'digest' | 'path' | 'deleted'
>;

/**
 * When a checkpoint reads the text that it freezes: before its transaction, so
 * a long text does not hold the store, or inside it, where no key and no
 * remote work can move the document.
 */
type FreezeMoment = 'before' | 'inside';

/**
 * The text that a version freezes. A tombstone carries no text: the revision
 * before it still holds the content of the note, and a deletion that submitted
 * Markdown would add content while it claims to remove a file, which the
 * server refuses. An open editor saves the text of its document, never its own
 * text, which can lag the document.
 */
function textToFreeze(
  tables: Tables,
  key: DocumentKey,
  draft: Draft,
  source: CheckpointSource,
): Promise<string> {
  if (draft.deleted) return Promise.resolve('');
  return source === 'text'
    ? Promise.resolve(draft.text)
    : frozenText(tables, key);
}

type FrozenText = { readonly text: string; readonly digest: string };

const withDigest = async (text: string): Promise<FrozenText> => ({
  text,
  digest: await contentDigest(text),
});

/**
 * Answers how the transaction of a version gets its text. A browser without
 * WebCrypto cannot address content, so the caller receives the same typed
 * failure as for a refused write.
 */
async function freezing(
  { db, tables }: LocalStoreContext,
  moment: FreezeMoment,
  read: () => Promise<string>,
): Promise<() => Promise<FrozenText>> {
  // WebCrypto is not a database promise, so `waitFor` keeps the transaction
  // open until the digest is there.
  if (moment === 'inside')
    return async () => Dexie.waitFor(withDigest(await read()));
  const before = await guard('creating a checkpoint', async () =>
    withDigest(
      await db.transaction(
        'r',
        [tables.documents, tables.documentUpdates],
        async () => read(),
      ),
    ),
  );
  return () => Promise.resolve(before);
}

/**
 * The recovery draft of one version, with the text that the version froze.
 *
 * The editor states no vector when a key arrived while the version ran, and a
 * new note has no editor yet. The text is the text of the document that the
 * version writes, so its vector is known here. Without it, the next open shows
 * this text in place of the document and loses the keys that followed.
 *
 * A stated vector that the document does not cover names work that the store
 * never took, as after a failed write at the open of the note. Only the draft
 * holds that work, so it stays as the editor stated it.
 */
function versionedDraft(
  draft: Draft,
  text: string,
  row: DocumentRow | null,
): Draft {
  if (draft.deleted || row === null) return draft;
  const held = documentStateVector(row.bytes);
  const stated = draft.documentVector ?? held;
  return stateVectorCovers(held, stated)
    ? { ...draft, text, documentVector: stated }
    : draft;
}

/**
 * Keeps the recovery draft of a version that has nothing new. Answers `moved`
 * when the document changed after the read of its text.
 *
 * The draft says what the document says, as the draft of a written version
 * does. A draft of another generation stays as the editor stated it.
 */
async function keepDraft(
  ctx: LocalStoreContext,
  draft: Draft,
  source: CheckpointSource,
  version: { readonly text: string; readonly revisionId: string | null },
): Promise<null | 'moved'> {
  const { serverOrigin, tables } = ctx;
  const { accountId, workspaceId, fileId } = draft;
  let kept = draft;
  if (!draft.deleted && source !== 'text') {
    const key = { serverOrigin, accountId, workspaceId, fileId };
    const row = await readDocumentRow(tables, key);
    if (row !== null && row.epoch === source.epoch) {
      if (readDocumentText(row.bytes) !== version.text) return 'moved';
      kept = versionedDraft(draft, version.text, row);
    }
  }
  const held: unknown = await tables.drafts.get([
    serverOrigin,
    accountId,
    workspaceId,
    draft.workingCopyId,
  ]);
  await tables.drafts.put(
    draftRow(
      ctx,
      kept,
      held === undefined ? null : validateDraft(held),
      version.revisionId,
    ),
  );
  return null;
}

/**
 * Takes the mark off a document with no work that the server lacks. Answers
 * `moved` when the document changed after the read of `text`.
 */
async function endWaiting(
  tables: Tables,
  key: DocumentKey,
  text: string,
): Promise<null | 'moved'> {
  const updates = await pendingDocumentUpdates(tables, key);
  const stored = await readStoredDocumentRow(tables, key);
  if (!holdsUnversionedWork(stored, updates)) return null;
  const row = foldDocumentRow(key, stored, updates);
  if (row !== null && readDocumentText(row.bytes) !== text) return 'moved';
  await writeVersionedRow(tables, row);
  return null;
}

/** Ends a version that has nothing new for the server. */
async function endUnchanged(
  ctx: LocalStoreContext,
  draft: Draft,
  source: CheckpointSource,
  version: {
    readonly file: FileRow | null;
    readonly hasDraft: boolean;
    readonly previous: PreviousVersion | null;
    readonly lastCheckpointId: string | null;
    readonly text: string;
    readonly digest: string;
  },
): Promise<null | 'moved'> {
  const { file, previous, text } = version;
  const { accountId, workspaceId, fileId } = draft;
  if (source !== 'text' && !draft.deleted && file !== null) {
    const key = {
      serverOrigin: ctx.serverOrigin,
      accountId,
      workspaceId,
      fileId,
    };
    const accepted = file.acceptedHeadRevisionId;
    if (
      file.localHeadRevisionId === accepted &&
      file.acceptedHeadDigest === version.digest &&
      (await endWaiting(ctx.tables, key, text)) === 'moved'
    )
      return 'moved';
    // Leaving an accepted document needs no recovery row. A draft that already
    // exists still needs the receipt of its version.
    if (
      !version.hasDraft &&
      previous !== null &&
      file.localHeadRevisionId === previous.revisionId &&
      accepted === previous.revisionId &&
      draft.baseRevisionId === previous.revisionId &&
      text === draft.text
    )
      return null;
  }
  return keepDraft(ctx, draft, source, {
    text,
    revisionId: previous?.revisionId ?? version.lastCheckpointId,
  });
}

/**
 * Refuses work of an editor that started its own document for a note that the
 * server holds. It would start that note from Markdown on this device. The
 * working copy keeps the text.
 */
async function refuseStartOfServerNote(
  tables: Tables,
  { serverOrigin, accountId, workspaceId, fileId }: DocumentKey,
): Promise<void> {
  const stored: unknown = await tables.acceptedFiles.get([
    serverOrigin,
    accountId,
    workspaceId,
    fileId,
  ]);
  if (
    stored !== undefined &&
    validateAcceptedFile(stored).acceptedHeadRevisionId !== null
  )
    throw new LocalStorageError(
      'stale',
      'this device does not hold the document of this note yet',
    );
}

/**
 * The version of this device that a save of one working copy is compared with:
 * its last one, or the waiting one that it was opened from.
 */
async function versionBefore(
  { serverOrigin, tables }: LocalStoreContext,
  { accountId, workspaceId }: Pick<Draft, 'accountId' | 'workspaceId'>,
  lastCheckpointId: string | null,
  openedFrom: string | null,
): Promise<PreviousVersion | null> {
  const revisionId = lastCheckpointId ?? openedFrom;
  if (revisionId === null) return null;
  const stored: unknown = await tables.checkpoints.get([
    serverOrigin,
    accountId,
    workspaceId,
    revisionId,
  ]);
  if (stored === undefined) return null;
  const version = validateCheckpoint(stored);
  return lastCheckpointId === null && version.accepted ? null : version;
}

export function createVersionsSlice(ctx: LocalStoreContext): VersionsSlice {
  const { serverOrigin, deviceId, db, tables, nowIso, newId, publish } = ctx;

  /** The public view of a stored checkpoint. */
  const checkpointOf = (row: CheckpointRow): CheckpointRecord => ({
    serverOrigin: row.serverOrigin,
    accountId: row.accountId,
    workspaceId: row.workspaceId,
    revisionId: row.revisionId,
    fileId: row.fileId,
    workingCopyId: row.workingCopyId,
    parents: row.parents,
    path: row.path,
    deleted: row.deleted,
    digest: row.digest,
    message: row.message,
    clientTime: row.clientTime,
    mutationId: row.mutationId,
    accepted: row.accepted,
  });

  /**
   * Merges one piece of work of generation `epoch` into the stored document
   * of a note, inside the transaction of the caller. The pending updates of
   * the note join the written row.
   */
  const mergeWork = async (
    key: DocumentKey,
    epoch: number,
    update: Uint8Array,
    row: DocumentRow | null,
    isOwn: boolean,
  ): Promise<NoteDocument> => {
    refuseOtherGeneration(row, epoch);
    if (row === null) await refuseStartOfServerNote(tables, key);
    const before = row?.bytes ?? startDocument('');
    const applied = applyDocumentUpdate(before, update);
    if (!applied.ok)
      throw new LocalStorageError(
        'corrupt',
        `the document of this note refused the work: ${applied.refusal}`,
      );
    // The row keeps the acknowledged work of the row it replaces.
    const written = await writeDocumentRow(tables, {
      ...row,
      ...key,
      bytes: applied.value.document,
      epoch: generationOf(row),
      // The work of this device is not accepted work, so the state the
      // server holds does not move.
      appliedVector: row?.appliedVector ?? documentStateVector(before),
      unversioned: markAfter(row, isOwn),
      discarded: !isOwn && row?.discarded === true,
    });
    return { bytes: written.bytes, epoch: written.epoch };
  };

  /** One try of `checkpoint`, or `moved` when the document moved under it. */
  const checkpointOnce = async (
    draft: Draft,
    message: string | null,
    source: CheckpointSource,
    moment: FreezeMoment,
  ): Promise<QueueEntry | null | 'moved'> => {
    const { accountId, workspaceId, fileId } = draft;
    const key = { serverOrigin, accountId, workspaceId, fileId };
    const freeze = await freezing(ctx, moment, () =>
      textToFreeze(tables, key, draft, source),
    );
    const clientTime = nowIso();
    const revisionId = newId();
    const mutationId = newId();
    const created = await guard('creating a checkpoint', () =>
      db.transaction(
        'rw',
        [
          tables.drafts,
          tables.checkpoints,
          tables.contents,
          tables.acceptedFiles,
          tables.queue,
          tables.documents,
          tables.documentUpdates,
          tables.legacySaves,
        ],
        async (): Promise<QueueEntry | null | 'moved'> => {
          const frozen = await freeze();
          const storedDraft: unknown = await tables.drafts.get([
            serverOrigin,
            accountId,
            workspaceId,
            draft.workingCopyId,
          ]);
          const current =
            storedDraft === undefined ? null : validateDraft(storedDraft);
          // A caller that supplies an older buffer than the stored draft
          // would commit older text as an immutable version. The write is
          // refused, so the newer draft stays intact and the caller can
          // flush it and try again.
          if (current !== null && current.sequence > draft.sequence)
            throw new LocalStorageError(
              'stale',
              'a newer draft of this working copy is stored',
            );
          const storedFile: unknown = await tables.acceptedFiles.get([
            serverOrigin,
            accountId,
            workspaceId,
            fileId,
          ]);
          const file =
            storedFile === undefined ? null : validateAcceptedFile(storedFile);

          // A note that reached Trash comes back only through a restore. A live revision over a tombstone would
          // undo the deletion, so it is refused and nothing is written. The
          // screen that asked cannot know better than the store: the
          // deletion may have arrived from another tab, another device, or
          // the sidebar while this editor was still open.
          if (!draft.deleted && file?.deleted === true)
            throw new LocalStorageError(
              'stale',
              'this file is in Trash, so it takes no new version',
            );

          const lastCheckpointId = current?.lastCheckpointId ?? null;
          // The revision this working copy builds on, which is never a
          // checkpoint that left the device.
          const anchor = await anchorOfDraft(
            ctx,
            {
              accountId,
              workspaceId,
              lastCheckpointId,
              baseRevisionId: draft.baseRevisionId,
            },
            file,
          );
          let previous = await versionBefore(
            ctx,
            { accountId, workspaceId },
            lastCheckpointId,
            anchor,
          );
          // A working copy that has not checkpointed yet is compared with
          // the waiting version or the accepted head it started from, so
          // opening a file and leaving it writes no version.
          if (
            previous === null &&
            file !== null &&
            file.acceptedHeadRevisionId !== null &&
            file.acceptedHeadDigest !== null &&
            file.acceptedHeadRevisionId === anchor
          )
            previous = {
              revisionId: file.acceptedHeadRevisionId,
              digest: file.acceptedHeadDigest,
              path: await pathOfFile(ctx, file),
              deleted: file.deleted,
            };

          const path = await pathOfSave(ctx, file, draft, anchor);
          if (
            !shouldCheckpoint(
              previous,
              { digest: frozen.digest, path, deleted: draft.deleted },
              message,
            ) &&
            // Undo and redo in an open editor can give the text of the
            // version again with new characters. That work must reach the
            // server, or a restore removes the characters the server holds
            // and leaves the unsent copy beside the restored text.
            (draft.deleted ||
              source === 'text' ||
              !(await holdsUnsentWork(tables, key)))
          ) {
            return endUnchanged(ctx, { ...draft, path }, source, {
              file,
              hasDraft: current !== null,
              previous,
              lastCheckpointId,
              ...frozen,
            });
          }

          // A note that the server holds gets its document from the server,
          // never from this text.
          const noteExists =
            (file?.acceptedHeadRevisionId ?? null) !== null ||
            draft.baseRevisionId !== null;
          // An open editor already wrote its work into the document, so the
          // save freezes that document. Any other writer folds its text into
          // the document inside this transaction, so a second tab that wrote
          // first keeps its work.
          const folded = draft.deleted
            ? { row: null, save: await deletionSave(tables, key, noteExists) }
            : source !== 'text'
              ? await freezeDocument(
                  tables,
                  key,
                  frozen.text,
                  noteExists,
                  source,
                )
              : await foldTextIntoDocument(
                  tables,
                  key,
                  frozen.text,
                  noteExists,
                );
          if (folded === null) return 'moved';
          await writeVersionedRow(tables, folded.row);

          // A parked save holds no revision on the server, so the save names
          // the nearest revision of its chain that is not parked, and carries
          // the parked work with its own.
          const { parentId, restoredFrom } = await placeOfNextSave(
            ctx,
            draft,
            anchor,
          );
          const parents = parentId === null ? [] : [parentId];
          await tables.contents.put({
            serverOrigin,
            accountId,
            workspaceId,
            digest: frozen.digest,
            text: frozen.text,
            bytes: null,
            size: byteLength(frozen.text),
          });
          const checkpoint: CheckpointRow = {
            serverOrigin,
            accountId,
            workspaceId,
            revisionId,
            fileId,
            workingCopyId: draft.workingCopyId,
            parents,
            path,
            deleted: draft.deleted,
            digest: frozen.digest,
            message,
            clientTime,
            mutationId,
            accepted: false,
            sequence: await nextCheckpointSequence(ctx, accountId, workspaceId),
          };
          // `add` and not `put`: a checkpoint is immutable, so writing over
          // an existing identifier is a defect, not an update.
          await tables.checkpoints.add(checkpoint);

          const nextFile: FileRow = {
            serverOrigin,
            accountId,
            workspaceId,
            fileId,
            kind: file?.kind ?? 'note',
            path,
            deleted: draft.deleted,
            acceptedHeadRevisionId: file?.acceptedHeadRevisionId ?? null,
            acceptedHeadDigest: file?.acceptedHeadDigest ?? null,
            ...servedNamesOf(file),
            localHeadRevisionId: revisionId,
            updatedAt: clientTime,
          };
          await tables.acceptedFiles.put(nextFile);
          const input: ChangesetInput = {
            workspaceId,
            mutationId,
            deviceId,
            // The accepted revision this content descends from, read from
            // the parent chain and never from the mirror. The mirror moves
            // when the ordered feed brings a version of another device, and
            // a precondition taken from it would tell the server that this
            // save had seen that version.
            expectedHeads: {
              [fileId]: await expectedHeadOfNextSave(
                ctx,
                accountId,
                workspaceId,
                parentId,
              ),
            },
            revisions: [
              {
                id: revisionId,
                fileId,
                parents,
                path,
                deleted: draft.deleted,
                content: { kind: 'markdown', document: folded.save },
                clientTime,
                message,
                restoredFrom,
              },
            ],
          };
          await tables.queue.add({
            serverOrigin,
            accountId,
            workspaceId,
            mutationId,
            sequence: await nextQueueSequence(ctx, accountId, workspaceId),
            input,
            state: 'pending',
            digest: null,
            errorCode: null,
            createdAt: clientTime,
          });

          // The draft now says what the version says, so a draft of an
          // open editor that lagged its document does not keep the older
          // text as recovery data.
          await tables.drafts.put({
            ...draftRow(
              ctx,
              versionedDraft({ ...draft, path }, frozen.text, folded.row),
              current,
              revisionId,
            ),
            savedAt: clientTime,
          });
          return {
            accountId,
            input,
            state: 'pending',
            digest: null,
            errorCode: null,
          };
        },
      ),
    );
    if (created !== null && created !== 'moved')
      publish({ accountId, workspaceId, fileId, kind: 'queue' });
    return created;
  };

  return {
    /**
     * The text of one local revision, or null.
     *
     * A save carries work, so the text that a refused save kept comes from
     * the checkpoint that froze it and the content row it named.
     */
    readRevisionText(
      accountId: string,
      workspaceId: string,
      revisionId: string,
    ): Promise<string | null> {
      return guard('reading the text of a revision', () =>
        db.transaction('r', [tables.checkpoints, tables.contents], async () => {
          const stored: unknown = await tables.checkpoints.get([
            serverOrigin,
            accountId,
            workspaceId,
            revisionId,
          ]);
          if (stored === undefined) return null;
          const checkpoint = validateCheckpoint(stored);
          const content: unknown = await tables.contents.get([
            serverOrigin,
            accountId,
            workspaceId,
            checkpoint.digest,
          ]);
          return content === undefined ? null : validateContent(content).text;
        }),
      );
    },

    waitingWords: (...args) => waitingWords(ctx, ...args),

    readNoteDocument(
      accountId: string,
      workspaceId: string,
      fileId: string,
    ): Promise<NoteDocument | null> {
      return guard('reading the document of a note', () =>
        db.transaction(
          'r',
          [tables.documents, tables.documentUpdates],
          async () => {
            const row = await readDocumentRow(tables, {
              serverOrigin,
              accountId,
              workspaceId,
              fileId,
            });
            return row === null ? null : { bytes: row.bytes, epoch: row.epoch };
          },
        ),
      );
    },

    async appendNoteWork(
      accountId: string,
      workspaceId: string,
      fileId: string,
      epoch: number,
      update: Uint8Array,
      writer: string,
    ): Promise<void> {
      const key = { serverOrigin, accountId, workspaceId, fileId };
      await guard('writing the document of a note', () =>
        db.transaction(
          'rw',
          [tables.documents, tables.documentUpdates, tables.acceptedFiles],
          async (): Promise<void> => {
            const row = await readStoredDocumentRow(tables, key);
            refuseMissing(row);
            // Work that builds on another generation would name items that
            // the stored document lacks, and every read of the note would
            // meet it.
            refuseOtherGeneration(row, epoch);
            const waiting = { ...key, updateId: newId(), epoch, bytes: update };
            await tables.documentUpdates.put(waiting);
            const pending = await pendingDocumentUpdates(tables, key);
            if (pendingUpdatesPassBound(pending))
              await writeDocumentRow(tables, row);
          },
        ),
      );
      // Only the document took work. The file list, the heads and the path
      // stand, so the readers of those wait for a change of their own, and
      // the editor that wrote the work skips it.
      publish({ accountId, workspaceId, fileId, kind: 'document', writer });
    },

    async mergeNoteWork(
      accountId: string,
      workspaceId: string,
      fileId: string,
      epoch: number,
      update: Uint8Array,
      isOwn = false,
      wasStored = false,
    ): Promise<NoteDocument> {
      const key = { serverOrigin, accountId, workspaceId, fileId };
      const merged = await guard('writing the document of a note', () =>
        db.transaction(
          'rw',
          [tables.documents, tables.documentUpdates, tables.acceptedFiles],
          // A peer can write against our live text before a checkpoint folds it.
          async () => {
            const row = await readDocumentRow(tables, key);
            if (wasStored) refuseMissing(row);
            return mergeWork(key, epoch, update, row, isOwn);
          },
        ),
      );
      publish({ accountId, workspaceId, fileId, kind: 'document' });
      return merged;
    },

    async checkpoint(
      draft: Draft,
      message: string | null,
      source: CheckpointSource,
    ): Promise<QueueEntry | null> {
      // The text of a writer with no document would remove the joined words.
      if (source !== 'text' && !draft.deleted)
        await moveDraftWork(ctx, draft, [draft.fileId]);
      // A key or remote work that lands between the read of the frozen text
      // and the write moves the document. A person who types with no pause does
      // that at each try, so the second one reads inside its transaction.
      for (const moment of ['before', 'inside'] as const) {
        const created = await checkpointOnce(draft, message, source, moment);
        if (created !== 'moved') return created;
      }
      throw new LocalStorageError(
        'stale',
        'the document of this note kept changing while the checkpoint read it',
      );
    },

    listCheckpoints(
      accountId: string,
      workspaceId: string,
      fileId: string,
    ): Promise<readonly CheckpointRecord[]> {
      return guard('reading local history', () =>
        db.transaction('r', tables.checkpoints, async () => {
          const rows: unknown[] = await tables.checkpoints
            .where('[serverOrigin+accountId+workspaceId+fileId]')
            .equals([serverOrigin, accountId, workspaceId, fileId])
            .toArray();
          return rows
            .map((row: unknown) => validateCheckpoint(row))
            .sort((left, right) => left.sequence - right.sequence)
            .map(checkpointOf);
        }),
      );
    },
  };
}
