/**
 * The whole-file actions of the local store: move and trash.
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
import { deletionSave } from './documents.ts';
import { contentDigest } from '@tidynotebook/core';
import type { ChangesetInput } from '@tidynotebook/core';
import {
  LocalStorageError,
  type FileMove,
  type LocalStore,
  type QueueEntry,
} from '@tidynotebook/sync';
import {
  guard,
  type CheckpointRow,
  type DraftRow,
  type FileRow,
} from '../database.ts';
import { validateAcceptedFile, validateCheckpoint } from '../migrations.ts';
import {
  anchorOfDraft,
  byteLength,
  bodyOfDigest,
  draftLeads,
  draftsOfFile,
  expectedHeadOfNextSave,
  localVersion,
  nextCheckpointSequence,
  nextQueueSequence,
  parentOfNextSave,
  pathOfDraft,
  pathOfFile,
  type LocalStoreContext,
} from './shared.ts';

export type FileActionsSlice = Pick<LocalStore, 'moveFiles' | 'trashFiles'>;

/** What one file reads as on this device right now. */
type FileState = {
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
type PlannedAction = {
  readonly state: FileState;
  readonly toPath: string;
  readonly deleted: boolean;
  /** The text of the new revision. A tombstone carries none. */
  readonly text: string;
  /** The digest of that text, computed outside the transaction. */
  readonly digest: string;
  readonly revisionId: string;
  readonly mutationId: string;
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
  // The server can merge a save, and its checkpoint keeps the text as sent.
  return (
    (revisionId === file?.acceptedHeadRevisionId
      ? await bodyOf(file.acceptedHeadDigest)
      : null) ??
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
  ): Promise<FileState | null> => {
    const stored: unknown = await tables.acceptedFiles.get([
      serverOrigin,
      accountId,
      workspaceId,
      fileId,
    ]);
    const file: FileRow | null =
      stored === undefined ? null : validateAcceptedFile(stored);
    // An attachment has no editor and no name a person chose, so no whole-file
    // action of this port applies to it.
    if (file !== null && file.kind !== 'note') return null;
    const head = file?.localHeadRevisionId ?? file?.acceptedHeadRevisionId;
    const drafts = await draftsOfFile(ctx, accountId, workspaceId, fileId);
    const leading = drafts.find((draft) => draftLeads(file, draft)) ?? null;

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

  /** Reads the state of each named file in its own read transaction. */
  const readStates = async (
    accountId: string,
    workspaceId: string,
    fileIds: readonly string[],
  ): Promise<readonly FileState[]> => {
    const seen = new Set<string>();
    const states: FileState[] = [];
    for (const fileId of fileIds) {
      if (seen.has(fileId))
        throw new LocalStorageError(
          'aborted',
          'one action names the same file twice',
        );
      seen.add(fileId);
      const state = await guard('reading a file', () =>
        db.transaction(
          'r',
          [
            tables.acceptedFiles,
            tables.drafts,
            tables.checkpoints,
            tables.contents,
          ],
          async () => readState(accountId, workspaceId, fileId),
        ),
      );
      if (state === null)
        throw new LocalStorageError(
          'stale',
          'a file of this action is not readable on this device',
        );
      states.push(state);
    }
    return states;
  };

  /**
   * Writes every planned checkpoint and brings every working copy with it.
   *
   * The states were read in their own transactions, so each file is checked
   * again here. A file whose accepted head moved is refused with the whole
   * set, because writing over newer work would lose it.
   */
  const commit = (
    accountId: string,
    workspaceId: string,
    planned: readonly PlannedAction[],
    label: string,
  ): Promise<readonly QueueEntry[]> => {
    const clientTime = nowIso();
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
        ],
        async (): Promise<readonly QueueEntry[]> => {
          const entries: QueueEntry[] = [];
          for (const action of planned) {
            const { state, revisionId, mutationId } = action;
            const stored: unknown = await tables.acceptedFiles.get([
              serverOrigin,
              accountId,
              workspaceId,
              state.fileId,
            ]);
            const file: FileRow | null =
              stored === undefined ? null : validateAcceptedFile(stored);
            if (
              (file?.acceptedHeadRevisionId ?? null) !== state.seenAcceptedHead
            )
              throw new LocalStorageError(
                'stale',
                'a file of this action changed while it was read',
              );

            await tables.contents.put({
              serverOrigin,
              accountId,
              workspaceId,
              digest: action.digest,
              text: action.text,
              bytes: null,
              size: byteLength(action.text),
            });
            // A parked save holds no revision on the server, so the action
            // names the nearest revision of its chain that is not parked.
            const parentId = await parentOfNextSave(
              ctx,
              accountId,
              workspaceId,
              state.parentId,
            );
            const save = await deletionSave(
              tables,
              {
                serverOrigin,
                accountId,
                workspaceId,
                fileId: state.fileId,
              },
              (file?.acceptedHeadRevisionId ?? null) !== null,
            );
            const checkpoint: CheckpointRow = {
              serverOrigin,
              accountId,
              workspaceId,
              revisionId,
              fileId: state.fileId,
              workingCopyId: state.workingCopyId,
              parents: parentId === null ? [] : [parentId],
              path: action.toPath,
              deleted: action.deleted,
              digest: action.digest,
              // A move and a deletion are not named versions. Each history row
              // reads as the automatic version that it is.
              message: null,
              clientTime,
              mutationId,
              accepted: false,
              sequence: await nextCheckpointSequence(
                ctx,
                accountId,
                workspaceId,
              ),
            };
            await tables.checkpoints.add(checkpoint);
            await tables.acceptedFiles.put({
              serverOrigin,
              accountId,
              workspaceId,
              fileId: state.fileId,
              kind: file?.kind ?? 'note',
              path: action.toPath,
              deleted: action.deleted,
              acceptedHeadRevisionId: file?.acceptedHeadRevisionId ?? null,
              acceptedHeadDigest: file?.acceptedHeadDigest ?? null,
              // Local work never moves the path that the server holds.
              acceptedPath: file?.acceptedPath ?? null,
              localHeadRevisionId: revisionId,
              updatedAt: clientTime,
            });

            // Every working copy of this file follows the action. Without this
            // an open editor would keep the old path, or keep the note live,
            // and write the action back on its next save.
            for (const draft of await draftsOfFile(
              ctx,
              accountId,
              workspaceId,
              state.fileId,
            )) {
              if (
                draft.path === action.toPath &&
                draft.deleted === action.deleted
              )
                continue;
              await tables.drafts.put({
                ...draft,
                path: action.toPath,
                deleted: action.deleted,
                // The text, the sequence, and the save time stay. An action is
                // not a save by this working copy, so a draft the person is
                // still typing into is not replaced, its next save is not
                // refused as older than the stored one, and the order of the
                // working copies does not change.
                lastCheckpointId:
                  draft.workingCopyId === state.workingCopyId
                    ? revisionId
                    : draft.lastCheckpointId,
              });
            }

            const input: ChangesetInput = {
              workspaceId,
              mutationId,
              deviceId,
              // The accepted revision this content descends from. A move and
              // a deletion state it from the parent chain, as a save does, so
              // no write of this store takes its precondition from the mirror.
              expectedHeads: {
                [state.fileId]: await expectedHeadOfNextSave(
                  ctx,
                  accountId,
                  workspaceId,
                  parentId,
                ),
              },
              revisions: [
                {
                  id: revisionId,
                  fileId: state.fileId,
                  parents: parentId === null ? [] : [parentId],
                  path: action.toPath,
                  deleted: action.deleted,
                  // A move states what this device had seen and no text work:
                  // the path changes, the text does not. A deletion states
                  // the same, so the workspace can refuse one that would hide
                  // unseen text.
                  content: { kind: 'markdown', document: save },
                  clientTime,
                  message: null,
                  restoredFrom: null,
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
            entries.push({
              accountId,
              input,
              state: 'pending',
              digest: null,
              errorCode: null,
            });
          }
          return entries;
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
      const planned: PlannedAction[] = [];
      for (const [index, state] of states.entries()) {
        const move = moves[index];
        if (move === undefined) continue;
        // A note on its way to Trash has no place to move to. Stating it live
        // at a new path would undo the deletion.
        if (state.deleted)
          throw new LocalStorageError(
            'stale',
            'a file of this move is in Trash',
          );
        if (state.path === move.toPath) continue;
        // A move writes a version that keeps the text, so this device must
        // hold the body. Without it the move would have to guess the content.
        const text = state.text;
        if (text === null)
          throw new LocalStorageError(
            'stale',
            'the body of a file of this move is not on this device',
          );
        // The digest is computed before the transaction. WebCrypto is not a
        // database promise, so a digest awaited inside a Dexie transaction
        // would leave the transaction zone and the transaction would be gone.
        const digest = await guard('moving a note', () => contentDigest(text));
        planned.push({
          state,
          toPath: move.toPath,
          deleted: false,
          text,
          digest,
          revisionId: newId(),
          mutationId: newId(),
        });
      }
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
  };
}
