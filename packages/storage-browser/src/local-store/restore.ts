/**
 * The restore of one deleted note, as an action of this device.
 *
 * It is a version of the document of the note, so it also carries the words
 * that no version holds yet. `file-actions.ts` writes it as it writes a move
 * and a deletion.
 */
import {
  contentDigest,
  restoreCandidates,
  type DocumentSave,
} from '@tidynotebook/core';
import { readDocumentText } from '@tidynotebook/note-document';
import {
  isLocalStorageError,
  LocalStorageError,
  type QueueEntry,
} from '@tidynotebook/sync';
import { guard, type FileRow } from '../database.ts';
import { validateAcceptedFile } from '../migrations.ts';
import { endChoicesOfLiveNotes } from './deleted-words.ts';
import {
  deletionSave,
  freezeDocument,
  readDocumentRow,
  writeVersionedRow,
  type DocumentKey,
} from './documents.ts';
import type { FileState, PlannedAction } from './file-actions.ts';
import { createFilesSlice } from './files.ts';
import { deletionToEnd, queueRowsOf } from './parked.ts';
import type { LocalStoreContext } from './shared.ts';

/** The parts of a whole-file action that a restore uses. */
type FileActions = {
  readonly readState: (
    accountId: string,
    workspaceId: string,
    fileId: string,
  ) => Promise<FileState | null>;
  readonly commit: (
    accountId: string,
    workspaceId: string,
    planned: readonly PlannedAction[],
    label: string,
  ) => Promise<readonly QueueEntry[]>;
  readonly announce: (
    accountId: string,
    workspaceId: string,
    planned: readonly PlannedAction[],
  ) => void;
};

/** The deletion that a restore read, which must still be the newest state. */
export type ReadDeletion = {
  /** The generation of the document. */
  readonly epoch: number;
  readonly localHead: string | null;
};

/** A deleted note whose text this device holds. */
type TrashedNote = {
  readonly state: FileState;
  readonly text: string;
  readonly read: ReadDeletion;
};

function refuseAbsentNote(): never {
  throw new LocalStorageError(
    'stale',
    'the text of this deleted note is not on this device',
  );
}

/**
 * The document work of one whole-file action, and the deletion that it ends.
 *
 * A move and a deletion state what this device had seen and no text work: the
 * text does not change, and the workspace can refuse a deletion that would hide
 * unseen text. The server brings a restored note back only while the deletion
 * that the restore names is the newest version.
 *
 * The caller runs inside the transaction of the action.
 */
export async function saveOfAction(
  ctx: LocalStoreContext,
  key: DocumentKey,
  { state, deleted, text, restored }: PlannedAction,
  file: FileRow | null,
  parentId: string | null,
): Promise<{
  readonly save: DocumentSave;
  readonly restoredFrom: string | null;
}> {
  const { tables } = ctx;
  const noteExists = (file?.acceptedHeadRevisionId ?? null) !== null;
  if (restored === undefined)
    return {
      save: await deletionSave(tables, key, noteExists),
      restoredFrom:
        deleted || parentId === state.parentId
          ? null
          : await deletionToEnd(
              ctx,
              key.accountId,
              key.workspaceId,
              key.fileId,
              parentId,
            ),
    };
  const frozen =
    file?.deleted === true && file.localHeadRevisionId === restored.localHead
      ? await freezeDocument(tables, key, text, noteExists, restored)
      : null;
  if (frozen === null)
    throw new LocalStorageError(
      'stale',
      'a deleted note changed while it was read',
    );
  await writeVersionedRow(tables, frozen.row);
  // Words that the person types after a restore are not part of an earlier
  // choice to delete the note for good.
  await endChoicesOfLiveNotes(tables, key, [
    { fileId: key.fileId, deleted: false },
  ]);
  return { save: frozen.save, restoredFrom: parentId };
}

/** Whether a restore of one note waits in the queue. */
async function restoreWaits(
  ctx: LocalStoreContext,
  { accountId, workspaceId, fileId }: DocumentKey,
): Promise<boolean> {
  const rows = await queueRowsOf(ctx, accountId, workspaceId);
  return rows.some(({ input }) =>
    input.revisions.some(
      (revision) =>
        revision.fileId === fileId && revision.restoredFrom !== null,
    ),
  );
}

/** Whether the server holds a note in Trash that this device shows live. */
async function isTrashedElsewhere(
  { tables }: LocalStoreContext,
  { serverOrigin, accountId, workspaceId, fileId }: DocumentKey,
): Promise<boolean> {
  const stored: unknown = await tables.acceptedFiles.get([
    serverOrigin,
    accountId,
    workspaceId,
    fileId,
  ]);
  if (stored === undefined) return false;
  const file = validateAcceptedFile(stored);
  return file.acceptedHeadRevisionId !== null && file.acceptedPath === null;
}

/**
 * Whether this device made a version of the note, also only its deletion. It
 * then showed the note live, so an empty text is the text of the note.
 */
async function madeVersion(
  { tables }: LocalStoreContext,
  { serverOrigin, accountId, workspaceId, fileId }: DocumentKey,
): Promise<boolean> {
  const versions = await tables.checkpoints
    .where('[serverOrigin+accountId+workspaceId+fileId]')
    .equals([serverOrigin, accountId, workspaceId, fileId])
    .count();
  return versions > 0;
}

/**
 * The note that a restore brings back, or `null` when it is not in Trash here.
 *
 * Refuses a note whose text is not on this device. A device that first read a
 * note as a deletion holds an empty document of it, and a restore would show an
 * empty note. The caller opens the transaction.
 */
async function readTrashed(
  ctx: LocalStoreContext,
  key: DocumentKey,
  readState: FileActions['readState'],
): Promise<TrashedNote | null> {
  const state = await readState(key.accountId, key.workspaceId, key.fileId);
  if (state === null) refuseAbsentNote();
  if (!state.deleted) {
    // Only a restore that waits brings back a note that another device deleted.
    if ((await isTrashedElsewhere(ctx, key)) && !(await restoreWaits(ctx, key)))
      refuseAbsentNote();
    return null;
  }
  const row = await readDocumentRow(ctx.tables, key);
  if (row === null || state.parentId === null) refuseAbsentNote();
  const text = readDocumentText(row.bytes);
  if (text === '' && !(await madeVersion(ctx, key))) refuseAbsentNote();
  const stored: unknown = await ctx.tables.acceptedFiles.get([
    key.serverOrigin,
    key.accountId,
    key.workspaceId,
    key.fileId,
  ]);
  const file = stored === undefined ? null : validateAcceptedFile(stored);
  const localHead = file?.localHeadRevisionId ?? null;
  // The editor of another tab writes a draft when the deletion closes it, and
  // that draft still names the version from before the deletion.
  const parentId = localHead ?? file?.acceptedHeadRevisionId ?? state.parentId;
  // A deletion of this device states the name that the device had, and the
  // server can hold the note at a newer one. Work that waits states its own.
  const served =
    localHead === file?.acceptedHeadRevisionId ? file?.trashPath : undefined;
  return {
    state: { ...state, path: served ?? state.path, parentId },
    text,
    read: { epoch: row.epoch, localHead },
  };
}

/** The path of before the deletion, or a free one beside it. */
async function restoredPath(
  ctx: LocalStoreContext,
  { accountId, workspaceId, fileId }: DocumentKey,
  path: string,
): Promise<string> {
  const held = await createFilesSlice(ctx).listHeldPaths(
    accountId,
    workspaceId,
  );
  const taken = new Set(
    held
      .filter((entry) => entry.fileId !== fileId)
      .map((entry) => entry.path.toLowerCase()),
  );
  const free = restoreCandidates(path).find(
    (candidate) => !taken.has(candidate.toLowerCase()),
  );
  if (free === undefined)
    throw new LocalStorageError('stale', 'every name of the note is used');
  return free;
}

/** One try to bring a note back from Trash. */
async function restoreOnce(
  ctx: LocalStoreContext,
  { readState, commit, announce }: FileActions,
  accountId: string,
  workspaceId: string,
  fileId: string,
): Promise<QueueEntry | null> {
  const { serverOrigin, db, tables, newId } = ctx;
  const key = { serverOrigin, accountId, workspaceId, fileId };
  const trashed = await guard('reading a deleted note', () =>
    db.transaction(
      'r',
      [
        tables.acceptedFiles,
        tables.drafts,
        tables.checkpoints,
        tables.contents,
        tables.documents,
        tables.documentUpdates,
        tables.queue,
      ],
      async () => readTrashed(ctx, key, readState),
    ),
  );
  if (trashed === null) return null;
  const { state, text, read } = trashed;
  const planned: PlannedAction[] = [
    {
      state,
      toPath: await restoredPath(ctx, key, state.path),
      deleted: false,
      text,
      digest: await guard('restoring a note', () => contentDigest(text)),
      revisionId: newId(),
      mutationId: newId(),
      restored: read,
    },
  ];
  const [queued] = await commit(
    accountId,
    workspaceId,
    planned,
    'restoring a note',
  );
  announce(accountId, workspaceId, planned);
  return queued ?? null;
}

/**
 * Brings one note back from Trash. `LocalStore.restoreFile` states the rules.
 *
 * Another tab can restore the note, or delete it again, while this one reads
 * it. The restore then reads the note again.
 */
export async function restoreFile(
  ...restore: Parameters<typeof restoreOnce>
): Promise<QueueEntry | null> {
  try {
    return await restoreOnce(...restore);
  } catch (failure: unknown) {
    if (!isLocalStorageError(failure) || failure.kind !== 'stale')
      throw failure;
    return restoreOnce(...restore);
  }
}
