/**
 * The save facts of the open note, which change no render (record 0175).
 *
 * They decide three things that the screen writes when one of them changes:
 * the save state on the root of the note, for automation; the facts of the
 * frame, through the store of `save-status.tsx`; and the reload guard. Only a
 * failed local write renders, because the note states it.
 */
import {
  isLocalStorageError,
  type FileSaveSnapshot,
  type LocalStorageErrorKind,
} from '@tidynotebook/sync';
import { createFactStore, type FactStore } from '../../lib/fact-store.ts';
import {
  noteSaveReport,
  resolveSaveState,
  type NoteSaveReport,
  type SaveState,
} from '../../lib/save-state.ts';
import type { NoteSource, OpenNote } from './open-note.ts';

/** The save facts of one open note and the calls that change them. */
export type NoteSaveFacts = {
  /** Starts the facts of one mount and answers how to stop them. */
  readonly mount: () => () => void;
  /**
   * Reads the durable save facts, or `null` when a later read started. The
   * snapshot goes with the checkpoint sequence of the start of the read.
   */
  readonly readSnapshot: (
    source: NoteSource,
  ) => Promise<FileSaveSnapshot | null>;
  /** Whether the editor holds a change that no local write took. */
  readonly unwritten: () => boolean;
  /** Records the sequence that the store holds. */
  readonly written: (sequence: number) => void;
  /** Records the sequence that this editor put in a checkpoint. */
  readonly checkpointTaken: (sequence: number) => void;
  /**
   * Starts one version of the work that the opened note held and no version
   * holds. A failed attempt waits for the next poll.
   */
  readonly recoverDraft: (
    snapshot: FileSaveSnapshot,
    checkpoint: () => Promise<boolean>,
    stillUnversioned: () => Promise<boolean>,
  ) => void;
  /** Lets the next status poll retry a failed recovery checkpoint. */
  readonly retryRecoveredDraft: () => void;
  /** The cause of a failed local write, which the note states. */
  readonly storageError: FactStore<LocalStorageErrorKind | null>;
  readonly writeWorked: () => void;
  readonly writeFailed: (failure: unknown) => void;
  /** States the facts after one of them changed. */
  readonly show: () => void;
};

/** Where the facts of the open note go. */
export type NoteSaveFactsPorts = {
  readonly note: Pick<OpenNote, 'sequence'>;
  readonly source: () => Pick<
    NoteSource,
    'openedSequence' | 'openedDraft' | 'openedUnversioned'
  > & { readonly readOnly: boolean };
  readonly showState: (state: SaveState) => void;
  readonly publish: (report: NoteSaveReport) => void;
  readonly guardReload: (blocked: boolean) => void;
};

/** Holds the save facts of one open note. */
export function createNoteSaveFacts({
  note: { sequence },
  source,
  showState,
  publish,
  guardReload,
}: NoteSaveFactsPorts): NoteSaveFacts {
  const storageError = createFactStore<LocalStorageErrorKind | null>(
    null,
    Object.is,
  );
  let snapshot: FileSaveSnapshot | null = null;
  let lastSavedAt: string | null = null;
  let writtenSequence = sequence.current;
  let checkpointedSequence = sequence.current;
  let snapshotSequence = sequence.current;
  let reads = 0;
  let recovery: { failed: boolean } | null = null;
  let mounted = false;
  // Work of the opened document that no version holds. A version freezes the
  // whole document, so the first one of this editor ends it.
  let unversioned = source().openedUnversioned;
  // A reader can create no version, so nothing of the note waits for one.
  const versionOwed = (): boolean => unversioned && !source().readOnly;

  const unwritten = (): boolean => sequence.current !== writtenSequence;

  const show = (): void => {
    const error = storageError.get();
    const state = resolveSaveState({
      unwritten: unwritten(),
      queueState: snapshot?.queueState ?? null,
      storageError: error,
      hasUncheckpointedDraft:
        versionOwed() || (snapshot?.hasUncheckpointedDraft ?? true),
      acceptedHeadRevisionId: snapshot?.acceptedHeadRevisionId ?? null,
      localHeadRevisionId: snapshot?.localHeadRevisionId ?? null,
    });
    showState(state);
    publish(
      noteSaveReport({
        pendingSave:
          unwritten() ||
          sequence.current !== snapshotSequence ||
          state !== 'saved-server',
        localWritePending: unwritten(),
        storageError: error,
        lastSavedAt,
      }),
    );
    // The text is the only copy until a write takes it, and it is the only
    // copy again when storage fails. Both cases block an unsafe reload. A
    // queued save is durable on this device, so it never blocks one.
    guardReload(unwritten() || error !== null);
  };

  const setStorageError = (kind: LocalStorageErrorKind | null): void => {
    if (storageError.get() === kind) return;
    storageError.set(kind);
    show();
  };

  return {
    mount: () => {
      mounted = true;
      return () => {
        reads += 1;
        recovery = null;
        mounted = false;
      };
    },
    readSnapshot: async ({ store, accountId, workspaceId, fileId }) => {
      reads += 1;
      const read = reads;
      // An older snapshot read cannot prove that a later checkpoint reached
      // the server, even if its promise completes after that checkpoint.
      const started = checkpointedSequence;
      const [found, checkpoints] = await Promise.all([
        store.readFileSaveSnapshot(accountId, workspaceId, fileId),
        store.listCheckpoints(accountId, workspaceId, fileId),
      ]);
      if (read !== reads) return null;
      snapshot = found;
      snapshotSequence = started;
      lastSavedAt =
        checkpoints
          .filter((entry) => !entry.deleted)
          .map((entry) => entry.clientTime)
          .sort()
          .at(-1) ?? null;
      return found;
    },
    unwritten,
    written: (taken) => {
      writtenSequence = Math.max(writtenSequence, taken);
    },
    checkpointTaken: (taken) => {
      checkpointedSequence = Math.max(checkpointedSequence, taken);
      unversioned = false;
    },
    recoverDraft: (found, checkpoint, stillUnversioned) => {
      const { openedDraft, openedSequence } = source();
      if (
        !mounted ||
        recovery !== null ||
        found.deleted ||
        !(versionOwed() || (openedDraft && found.hasUncheckpointedDraft)) ||
        sequence.current !== openedSequence
      )
        return;
      const claim = { failed: false };
      recovery = claim;
      const failed = (): void => {
        if (recovery === claim) claim.failed = true;
      };
      void Promise.resolve()
        .then(async () => {
          // An editor that closed just before this one can write the version
          // of its last keys after this one read the note.
          if (
            !found.hasUncheckpointedDraft &&
            unversioned &&
            !(await stillUnversioned())
          ) {
            unversioned = false;
            show();
            return true;
          }
          return recovery === claim ? checkpoint() : false;
        })
        .then((succeeded) => {
          if (!succeeded) failed();
        }, failed);
    },
    retryRecoveredDraft: () => {
      // Store events from a failed write must not start a tight retry loop.
      // A poll retries only a settled failure, never work still in flight.
      if (recovery?.failed) recovery = null;
    },
    storageError,
    writeWorked: () => setStorageError(null),
    writeFailed: (failure) =>
      setStorageError(isLocalStorageError(failure) ? failure.kind : 'aborted'),
    show,
  };
}
