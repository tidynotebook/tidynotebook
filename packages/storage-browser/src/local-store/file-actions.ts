/**
 * The whole-file actions of the local store: move, trash and restore.
 *
 * The path and the deletion state of a note live on every working copy of that
 * note: the accepted row, each checkpoint, and each draft carry both. An action
 * that wrote only one of them would be undone by the next save of any other
 * working copy, so each action is one operation of the port rather than a draft
 * that a screen composes.
 *
 * One transaction covers every named file. Each file gets one checkpoint that
 * states its new path or its tombstone, and every stored draft of that file is
 * brought to the same state, keeping its text and its sequence. Either the
 * whole set is written or nothing is.
 */
import {
  contentDigest,
  type ChangesetInput,
  type DocumentSave,
} from '@tidynotebook/core';
import {
  documentStateVector,
  stateVectorCovers,
} from '@tidynotebook/note-document';
import {
  LocalStorageError,
  type FileMove,
  type LocalStore,
  type QueueEntry,
} from '@tidynotebook/sync';
import {
  guard,
  type CheckpointRow,
  type ContentRow,
  type DocumentRow,
  type DraftRow,
  type FileRow,
  type QueueRow,
} from '../database.ts';
import { validateAcceptedFile, validateCheckpoint } from '../migrations.ts';
import { readDocumentRow } from './documents.ts';
import { restoreFile, saveOfAction, type ReadDeletion } from './restore.ts';
import { readWithWork } from './draft-work.ts';
import { servedNamesOf } from './restored-name.ts';
import {
  anchorOfDraft,
  byteLength,
  bodyOfDigest,
  canHoldLostWords,
  draftLeads,
  draftsOfFile,
  hasWork,
  expectedHeadOfNextSave,
  localVersion,
  nextCheckpointSequence,
  nextQueueSequence,
  parentOfNextSave,
  pathOfDraft,
  pathOfFile,
  type AccountRow,
  type LocalStoreContext,
} from './shared.ts';

export type FileActionsSlice = Pick<
  LocalStore,
  'moveFiles' | 'trashFiles' | 'restoreFile'
>;

/** What one file reads as on this device right now. */
export type FileState = {
  readonly fileId: string;
  readonly path: string;
  /**
   * The text of the newest version, or `null` when this device does not hold
   * the body. A tombstone carries none, so a deletion needs no body and a
   * move does.
   */
  readonly text: string | null;
  readonly deleted: boolean;
  /** The tip this device holds, which the next revision names as its parent. */
  readonly parentId: string | null;
  /**
   * The accepted head this device held while the state was read.
   *
   * The write transaction reads it again and refuses the whole action when it
   * moved, so an action never lands on a file that changed while it was read.
   * It is not the precondition of the submission: that one comes from the
   * parent chain.
   */
  readonly seenAcceptedHead: string | null;
  /** The working copy this state came from. */
  readonly workingCopyId: string;
};

/** One checkpoint that a whole-file action writes. */
export type PlannedAction = {
  readonly state: FileState;
  readonly toPath: string;
  readonly deleted: boolean;
  /** The text of the new revision. A tombstone carries none. */
  readonly text: string;
  /** The digest of that text, computed outside the transaction. */
  readonly digest: string;
  readonly revisionId: string;
  readonly mutationId: string;
  /** The move that this action makes. */
  readonly move?: FileMove;
  /** The deletion that a restore ends. */
  readonly restored?: ReadDeletion;
};

/**
 * The text of the version that a draft builds on, or `null` when this device
 * does not hold it. A move carries no text work, so its version must not state
 * words that no version holds. The device would then read those words as saved,
 * and they would never go to the server.
 */
async function textOfVersion(
  ctx: LocalStoreContext,
  file: FileRow | null,
  { accountId, workspaceId }: DraftRow,
  revisionId: string | null,
): Promise<string | null> {
  if (revisionId === null) return '';
  const stored: unknown = await ctx.tables.checkpoints.get([
    ctx.serverOrigin,
    accountId,
    workspaceId,
    revisionId,
  ]);
  const bodyOf = async (digest: string | null) =>
    digest === null ? null : bodyOfDigest(ctx, accountId, workspaceId, digest);
  // The server can merge a save, and its checkpoint keeps the text as sent. A
  // version of another device has no checkpoint here, so the newest text of the
  // server stands for it.
  const isServed =
    stored === undefined || revisionId === file?.acceptedHeadRevisionId;
  return (
    (isServed ? await bodyOf(file?.acceptedHeadDigest ?? null) : null) ??
    (stored === undefined ? null : bodyOf(validateCheckpoint(stored).digest))
  );
}

/** The state of a file whose leading working copy is `draft`. */
async function stateOfDraft(
  ctx: LocalStoreContext,
  file: FileRow | null,
  draft: DraftRow,
): Promise<FileState> {
  // Never a checkpoint that left the device.
  const parentId = await anchorOfDraft(ctx, draft, file);
  return {
    fileId: draft.fileId,
    path: await pathOfDraft(ctx, file, draft),
    text: draft.deleted
      ? ''
      : ((await textOfVersion(ctx, file, draft, parentId)) ?? draft.text),
    deleted: draft.deleted,
    parentId,
    seenAcceptedHead: file?.acceptedHeadRevisionId ?? null,
    workingCopyId: draft.workingCopyId,
  };
}

/** Whether a file left the paths that its move starts from. */
const leftItsPlace = (path: string, { toPath, from }: FileMove): boolean =>
  path !== toPath && from?.includes(path) === false;

/** The action of one move, or `null` when the file stays where it is. */
async function plannedMove(
  state: FileState,
  move: FileMove,
  newId: () => string,
): Promise<PlannedAction | null> {
  // A note on its way to Trash has no place to move to. Stating it live
  // at a new path would undo the deletion.
  if (state.deleted)
    throw new LocalStorageError('stale', 'a file of this move is in Trash');
  if (state.path === move.toPath) return null;
  // A move writes a version that keeps the text, so this device must
  // hold the body. Without it the move would have to guess the content.
  const { text } = state;
  if (text === null)
    throw new LocalStorageError(
      'stale',
      'the body of a file of this move is not on this device',
    );
  return {
    state,
    toPath: move.toPath,
    move,
    deleted: false,
    text,
    // The digest is computed before the transaction. WebCrypto is not a
    // database promise, so a digest awaited inside a Dexie transaction
    // would leave the transaction zone and the transaction would be gone.
    digest: await guard('moving a note', () => contentDigest(text)),
    revisionId: newId(),
    mutationId: newId(),
  };
}

/** What the transaction of an action reads about one file before it writes. */
type Ground = {
  readonly action: PlannedAction;
  readonly file: FileRow | null;
  readonly parentId: string | null;
  readonly save: DocumentSave;
  readonly restoredFrom: string | null;
  /**
   * The accepted revision this content descends from. A move and a deletion
   * state it from the parent chain, as a save does, so no write of this store
   * takes its precondition from the mirror.
   */
  readonly expectedHead: string | null;
  readonly drafts: readonly DraftRow[];
};

/**
 * The drafts of a note that goes to Trash. One that names a document state that
 * the document does not have states it as the one of its editor, so its words
 * count as words that no document took.
 */
function deletedDrafts(
  drafts: readonly DraftRow[],
  row: DocumentRow | null,
): readonly DraftRow[] {
  const held = row === null ? null : documentStateVector(row.bytes);
  return drafts.map((draft) => {
    const vector = draft.documentVector ?? null;
    return vector === null || (held !== null && stateVectorCovers(held, vector))
      ? draft
      : { ...draft, documentVector: null, seenVector: vector };
  });
}

/** The row of one file, inside the transaction of the caller. */
async function readFile(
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

/** Reads the ground of one file, and refuses a file that changed meanwhile. */
async function readGround(
  ctx: LocalStoreContext,
  partition: AccountRow,
  action: PlannedAction,
): Promise<Ground> {
  const { accountId, workspaceId } = partition;
  const { state } = action;
  const key = { ...partition, fileId: state.fileId };
  const file = await readFile(ctx, accountId, workspaceId, state.fileId);
  const drafts = await draftsOfFile(ctx, accountId, workspaceId, state.fileId);
  // A sign-out in another tab can remove a note that the server never had. The
  // action must not write its text again.
  const isGone = file === null && drafts.length === 0;
  if (
    isGone ||
    (file?.acceptedHeadRevisionId ?? null) !== state.seenAcceptedHead
  )
    throw new LocalStorageError(
      'stale',
      'a file of this action changed while it was read',
    );
  // A parked save holds no revision on the server, so the action names the
  // nearest revision of its chain that is not parked.
  const parentId = await parentOfNextSave(
    ctx,
    accountId,
    workspaceId,
    state.parentId,
  );
  const { save, restoredFrom } = await saveOfAction(
    ctx,
    key,
    action,
    file,
    parentId,
  );
  return {
    action,
    file,
    parentId,
    save,
    restoredFrom,
    expectedHead: await expectedHeadOfNextSave(
      ctx,
      accountId,
      workspaceId,
      parentId,
    ),
    drafts: action.deleted
      ? deletedDrafts(drafts, await readDocumentRow(ctx.tables, key))
      : // Words of an earlier deletion wait for Needs attention. A new name
        // does not make them words of the live note.
        drafts.filter(
          (draft) => file?.deleted !== false || !canHoldLostWords(draft),
        ),
  };
}

/** The rows that one action writes for one file. */
type ActionRows = {
  readonly content: ContentRow;
  readonly checkpoint: CheckpointRow;
  readonly file: FileRow;
  readonly drafts: readonly DraftRow[];
  readonly queued: QueueRow;
};

/** Builds the rows of one file of an action from its ground. */
function rowsOfAction(
  { action, file, parentId, save, restoredFrom, expectedHead, drafts }: Ground,
  {
    partition,
    deviceId,
    clientTime,
    checkpointSequence,
    queueSequence,
  }: {
    readonly partition: AccountRow;
    readonly deviceId: string;
    readonly clientTime: string;
    readonly checkpointSequence: number;
    readonly queueSequence: number;
  },
): ActionRows {
  const { state, revisionId, mutationId } = action;
  const { fileId } = state;
  const parents = parentId === null ? [] : [parentId];
  const version = { path: action.toPath, deleted: action.deleted };
  const input: ChangesetInput = {
    workspaceId: partition.workspaceId,
    mutationId,
    deviceId,
    expectedHeads: { [fileId]: expectedHead },
    revisions: [
      {
        id: revisionId,
        fileId,
        parents,
        ...version,
        content: { kind: 'markdown', document: save },
        clientTime,
        message: null,
        restoredFrom,
      },
    ],
  };
  return {
    content: {
      ...partition,
      digest: action.digest,
      text: action.text,
      bytes: null,
      size: byteLength(action.text),
    },
    checkpoint: {
      ...partition,
      revisionId,
      fileId,
      workingCopyId: state.workingCopyId,
      parents,
      ...version,
      digest: action.digest,
      // A move and a deletion are not named versions. Each history row
      // reads as the automatic version that it is.
      message: null,
      clientTime,
      mutationId,
      accepted: false,
      sequence: checkpointSequence,
    },
    file: {
      ...partition,
      fileId,
      kind: file?.kind ?? 'note',
      ...version,
      acceptedHeadRevisionId: file?.acceptedHeadRevisionId ?? null,
      acceptedHeadDigest: file?.acceptedHeadDigest ?? null,
      ...servedNamesOf(file),
      ...(file?.isLeftOut === true && { isLeftOut: true }),
      localHeadRevisionId: revisionId,
      updatedAt: clientTime,
    },
    // Every working copy of this file follows the action. Without this
    // an open editor would keep the old path, or keep the note live,
    // and write the action back on its next save.
    drafts: drafts
      .filter(
        (draft) =>
          draft.path !== version.path || draft.deleted !== version.deleted,
      )
      .map((draft) => ({
        ...draft,
        ...version,
        // The text, the sequence, and the save time stay. An action is
        // not a save by this working copy, so a draft the person is
        // still typing into is not replaced, its next save is not
        // refused as older than the stored one, and the order of the
        // working copies does not change.
        lastCheckpointId:
          draft.workingCopyId === state.workingCopyId
            ? revisionId
            : draft.lastCheckpointId,
      })),
    queued: {
      ...partition,
      mutationId,
      sequence: queueSequence,
      input,
      state: 'pending',
      digest: null,
      errorCode: null,
      createdAt: clientTime,
    },
  };
}

/**
 * Whether an action takes the name and the text of a draft. The words of a
 * deletion that the server accepted wait for Needs attention. Their draft has
 * the name before it, which another device can have changed.
 */
const namesFile = (file: FileRow | null, draft: DraftRow): boolean =>
  draftLeads(file, draft) &&
  !(
    file?.deleted === true &&
    file.localHeadRevisionId === file.acceptedHeadRevisionId &&
    canHoldLostWords(draft)
  );

/** The actions of a set of moves: all of them, or none when one file left its place. */
async function plannedMoves(
  states: readonly FileState[],
  moves: readonly FileMove[],
  newId: () => string,
): Promise<readonly PlannedAction[]> {
  const planned: PlannedAction[] = [];
  let refused = false;
  for (const [index, state] of states.entries()) {
    const move = moves[index];
    const action = move && (await plannedMove(state, move, newId));
    if (action) planned.push(action);
    if (move && leftItsPlace(state.path, move)) refused = true;
  }
  return refused ? [] : planned;
}

export function createFileActionsSlice(
  ctx: LocalStoreContext,
): FileActionsSlice {
  const { serverOrigin, deviceId, db, tables, nowIso, newId, publish } = ctx;

  /**
   * The state that one file acts from.
   *
   * The newest working copy that still describes the file wins. Text that the
   * person typed and has not turned into a version yet stays in it.
   * A file with no such working copy acts from its local head, and a draft left
   * over from an older head is not promoted to a version by an action: it keeps
   * its text and follows the action with every other copy.
   *
   * Returns `null` when this device holds no file to act on at all. A file
   * whose body is not cached still has a state: `text` is `null`, a deletion
   * proceeds because a tombstone carries no text, and a move refuses because
   * it would have to guess the content of the version it writes.
   */
  const readState = async (
    accountId: string,
    workspaceId: string,
    fileId: string,
    refused: string[] = [],
  ): Promise<FileState | null> => {
    const file = await readFile(ctx, accountId, workspaceId, fileId);
    // An attachment has no editor and no name a person chose, so no whole-file
    // action of this port applies to it.
    if (file !== null && file.kind !== 'note') return null;
    const head = file?.localHeadRevisionId ?? file?.acceptedHeadRevisionId;
    const drafts = await draftsOfFile(ctx, accountId, workspaceId, fileId);
    if (drafts.some(hasWork)) refused.push(fileId);
    const leading = drafts.find((draft) => namesFile(file, draft)) ?? null;

    if (leading !== null) return stateOfDraft(ctx, file, leading);
    if (file === null) return null;
    if (file.deleted)
      return {
        fileId,
        path: file.path,
        text: '',
        deleted: true,
        parentId: head ?? null,
        seenAcceptedHead: file.acceptedHeadRevisionId,
        workingCopyId: newId(),
      };

    const checkpoint = await localVersion(ctx, file);
    if (checkpoint !== null) {
      const body = checkpoint.deleted
        ? ''
        : await bodyOfDigest(ctx, accountId, workspaceId, checkpoint.digest);
      return {
        fileId,
        path: checkpoint.path,
        text: body,
        deleted: checkpoint.deleted,
        parentId: checkpoint.revisionId,
        seenAcceptedHead: file.acceptedHeadRevisionId,
        workingCopyId: checkpoint.workingCopyId,
      };
    }
    // A file the server never accepted and this device holds no working copy
    // of is not a file to act on: there is no tip to name as a parent.
    if (file.acceptedHeadRevisionId === null) return null;
    const body =
      file.acceptedHeadDigest === null
        ? null
        : await bodyOfDigest(
            ctx,
            accountId,
            workspaceId,
            file.acceptedHeadDigest,
          );
    return {
      fileId,
      path: await pathOfFile(ctx, file),
      text: body,
      deleted: false,
      parentId: file.acceptedHeadRevisionId,
      seenAcceptedHead: file.acceptedHeadRevisionId,
      workingCopyId: newId(),
    };
  };

  /** Reads the states of all named files in one read transaction. */
  const readStates = async (
    accountId: string,
    workspaceId: string,
    fileIds: readonly string[],
  ): Promise<readonly FileState[]> => {
    if (new Set(fileIds).size !== fileIds.length)
      throw new LocalStorageError(
        'aborted',
        'one action names the same file twice',
      );
    const place = { accountId, workspaceId };
    const states = await readWithWork(ctx, place, (refused) =>
      guard('reading a file', () =>
        db.transaction(
          'r',
          [
            tables.acceptedFiles,
            tables.drafts,
            tables.checkpoints,
            tables.contents,
          ],
          async () =>
            Promise.all(
              fileIds.map((fileId) =>
                readState(accountId, workspaceId, fileId, refused),
              ),
            ),
        ),
      ),
    );
    return states.map((state) => {
      if (state === null)
        throw new LocalStorageError(
          'stale',
          'a file of this action is not readable on this device',
        );
      return state;
    });
  };

  /**
   * The ground of one action, `null` when another tab gave the file its new
   * path, or `refused` when another tab changed the file so that its move
   * cannot run.
   */
  const groundOf = async (
    partition: AccountRow,
    action: PlannedAction,
  ): Promise<Ground | null | 'refused'> => {
    const { move, state } = action;
    const { accountId, workspaceId } = partition;
    if (move !== undefined) {
      const now = await readState(accountId, workspaceId, state.fileId);
      if (now !== null && (now.deleted || leftItsPlace(now.path, move)))
        return 'refused';
      if (now?.path === move.toPath) return null;
    }
    return readGround(ctx, partition, action);
  };

  /**
   * Writes every planned checkpoint and brings every working copy with it.
   *
   * The states were read in their own transaction, so each file is checked
   * again here. A file whose accepted head moved is refused with the whole
   * set, because writing over newer work would lose it.
   *
   * The files of one action do not depend on each other, so they are read
   * together and written together. The order of the saves is the order of
   * `planned`.
   */
  const commit = (
    accountId: string,
    workspaceId: string,
    planned: readonly PlannedAction[],
    label: string,
  ): Promise<readonly QueueEntry[]> => {
    const partition = { serverOrigin, accountId, workspaceId };
    return guard(label, () =>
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
          tables.preferences,
        ],
        async (): Promise<readonly QueueEntry[]> => {
          const [checkpointSequence, queueSequence, grounds] =
            await Promise.all([
              nextCheckpointSequence(ctx, accountId, workspaceId),
              nextQueueSequence(ctx, accountId, workspaceId),
              Promise.all(planned.map((action) => groundOf(partition, action))),
            ]);
          const ready = grounds.filter((ground) => ground !== 'refused');
          if (ready.length < grounds.length) return [];
          const clientTime = nowIso();
          const rows = ready
            .filter((ground) => ground !== null)
            .map((ground, index) =>
              rowsOfAction(ground, {
                partition,
                deviceId,
                clientTime,
                checkpointSequence: checkpointSequence + index,
                queueSequence: queueSequence + index,
              }),
            );
          const contents = new Map(
            rows.map(({ content }) => [content.digest, content]),
          );
          await Promise.all([
            tables.contents.bulkPut([...contents.values()]),
            tables.checkpoints.bulkAdd(rows.map((row) => row.checkpoint)),
            tables.acceptedFiles.bulkPut(rows.map((row) => row.file)),
            tables.drafts.bulkPut(rows.flatMap((row) => row.drafts)),
            tables.queue.bulkAdd(rows.map((row) => row.queued)),
          ]);
          return rows.map(({ queued: { input } }) => ({
            accountId,
            input,
            state: 'pending',
            digest: null,
            errorCode: null,
          }));
        },
      ),
    );
  };

  /** Announces one written action to every reader of this device. */
  const announce = (
    accountId: string,
    workspaceId: string,
    planned: readonly PlannedAction[],
  ): void => {
    for (const action of planned)
      for (const kind of ['file', 'draft', 'queue'] as const)
        publish({ accountId, workspaceId, fileId: action.state.fileId, kind });
  };

  return {
    async moveFiles(
      accountId: string,
      workspaceId: string,
      moves: readonly FileMove[],
    ): Promise<readonly QueueEntry[]> {
      if (moves.length === 0) return [];
      const states = await readStates(
        accountId,
        workspaceId,
        moves.map((move) => move.fileId),
      );
      const planned = await plannedMoves(states, moves, newId);
      if (planned.length === 0) return [];
      const queued = await commit(
        accountId,
        workspaceId,
        planned,
        'moving a note',
      );
      announce(accountId, workspaceId, planned);
      return queued;
    },

    async trashFiles(
      accountId: string,
      workspaceId: string,
      fileIds: readonly string[],
    ): Promise<readonly QueueEntry[]> {
      if (fileIds.length === 0) return [];
      const states = await readStates(accountId, workspaceId, fileIds);
      // A tombstone carries no text. The revision before it still holds the
      // content of the note, and a deletion that submitted Markdown would add
      // content while it claims to remove a file, which the server refuses.
      const digest = await guard('deleting a note', () => contentDigest(''));
      const planned: PlannedAction[] = states
        .filter((state) => !state.deleted)
        .map((state) => ({
          state,
          toPath: state.path,
          deleted: true,
          text: '',
          digest,
          revisionId: newId(),
          mutationId: newId(),
        }));
      if (planned.length === 0) return [];
      const queued = await commit(
        accountId,
        workspaceId,
        planned,
        'deleting a note',
      );
      announce(accountId, workspaceId, planned);
      return queued;
    },

    restoreFile: (...args) =>
      restoreFile(ctx, { readState, commit, announce }, ...args),
  };
}
