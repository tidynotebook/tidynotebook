/**
 * The open document of one note and its writes to the store of this device.
 *
 * `note-work.ts` decides when the work of the editor goes to the store. This
 * module gives it the document, the store and the draft of the moment, and
 * ends the writes before the document closes.
 */
import {
  documentHolds,
  mergeDocumentUpdates,
  type BoundNote,
} from '@tidynotebook/editor';
import {
  isLocalStorageError,
  LocalStorageError,
  saveCheckpointMessage,
  type Draft,
} from '@tidynotebook/sync';
import { holdOpenNote } from '../../lib/open-note-lock.ts';
import { endClosedNote } from './closing-notes.ts';
import type { NoteNameState } from './note-name-state.ts';
import { createNoteWork, type NoteWork } from './note-work.ts';
import type { NoteSource, OpenNote } from './open-note.ts';
import type { ScreenNote } from './screen-note.ts';

/** The part of the live document that the writes and the reads use. */
export type SessionDocument = Pick<
  BoundNote,
  | 'startWork'
  | 'onLocalWork'
  | 'takeLocalWork'
  | 'work'
  | 'stateVector'
  | 'join'
>;

export type NoteDocumentPorts = {
  readonly note: OpenNote;
  readonly source: () => NoteSource & { readonly readOnly: boolean };
  readonly screen: ScreenNote<SessionDocument>;
  readonly text: () => string;
  readonly name: Pick<NoteNameState, 'forWrite'>;
  /** Asks for a draft write now, outside a version. */
  readonly draftOwed: () => void;
  /** Runs `run` on the next frame and answers how to cancel it. */
  readonly frame: (run: () => void) => () => void;
};

/** A document that closed, with its state vector at the close. */
type ClosedDocument = {
  readonly bound: Pick<SessionDocument, 'work'>;
  readonly vector: Uint8Array;
};

export type OpenNoteDocument = {
  readonly work: NoteWork;
  /** Whether the document closed. A late write reads nothing of it. */
  readonly released: () => boolean;
  /**
   * Opens the document for writes and runs `first`. The answer closes it, after
   * `last` writes what still waits. `ended` settles after those writes.
   */
  readonly open: (
    first: () => void,
    last: () => void,
    ended: () => Promise<void>,
  ) => () => void;
};

/** Two works of one editor as one. */
function joined(
  first: Uint8Array | null,
  second: Uint8Array | null,
): Uint8Array | null {
  if (first === null || second === null) return first ?? second;
  return mergeDocumentUpdates([first, second]);
}

/** The draft with the vector of the document that holds it, if one does. */
const stating = (draft: Draft, vector: Uint8Array | undefined): Draft =>
  vector === undefined ? draft : { ...draft, documentVector: vector };

/**
 * Removes the draft that this editor put in the store after the note left. A
 * draft that another editor wrote in the meantime stays. The document and a
 * queued save stay too, because work of another writer can be in them.
 */
async function removeLateDraft(
  store: NoteSource['store'],
  draft: Draft,
): Promise<void> {
  const { accountId, workspaceId, workingCopyId, sequence, text } = draft;
  try {
    const held = await store.readDraft(accountId, workspaceId, workingCopyId);
    if (held?.sequence === sequence && held.text === text)
      await store.dropDraft(accountId, workspaceId, workingCopyId);
  } catch {
    // The row then stays until the next removal of the data.
  }
}

/**
 * States that the document now holds the draft that this editor opened. No key
 * goes to the store before it, because a draft that states no document hides
 * each later key from the next open.
 */
async function stateDraft(
  { store, openedDraft }: NoteSource,
  draft: Draft,
): Promise<void> {
  if (!openedDraft) return;
  try {
    await store.saveDraft(draft, true);
  } catch {
    // The draft stays as it was, and the next draft write states it.
  }
}

/** Merges work into the stored document, as `mergeNoteWork` does. */
async function mergeWork(
  { store, accountId, workspaceId, fileId }: NoteSource,
  epoch: number,
  bytes: Uint8Array,
  isOwn: boolean,
  wasStored = false,
): Promise<void> {
  await store.mergeNoteWork(
    accountId,
    workspaceId,
    fileId,
    epoch,
    bytes,
    isOwn,
    wasStored,
  );
}

export function createNoteDocument({
  note,
  source,
  screen,
  text,
  name,
  draftOwed,
  frame,
}: NoteDocumentPorts): OpenNoteDocument {
  // The write of the document that this editor started. A save waits for it,
  // so the store folds its text into that document and never starts one of its
  // own (see `startWork` in `@tidynotebook/editor`).
  let started: Promise<void> = Promise.resolve();
  // What the document held when it closed. A version that waited for another
  // one runs after the close, and it writes the last keys and the last text.
  let closed: ClosedDocument | null = null;
  // The work of the person that no write took before the close.
  let waiting: Uint8Array | null = null;
  let stopClosing: () => void = () => {};
  let start: 'runs' | 'held' | 'failed' = 'held';
  // A write at the end of the page cannot check that this device holds the
  // document of the note, so the editor knows it from its own start.
  let stored = source().openedStored;

  const draftNow = (deleted: boolean): Draft => {
    const { accountId, workspaceId, workingCopyId, fileId } = source();
    return {
      accountId,
      workspaceId,
      workingCopyId,
      fileId,
      baseRevisionId: note.base,
      text: text(),
      ...name.forWrite(),
      deleted,
      sequence: note.sequence.current,
    };
  };

  const boundNote = () => closed?.bound ?? screen.noteRef.current;
  const stateVector = (): Uint8Array =>
    closed?.vector ?? screen.noteRef.current.stateVector();
  // The store does not hold the words of a draft that states only what its
  // editor had, so the draft takes the whole document with it.
  const withWords = (draft: Draft): Draft =>
    draft.seenVector
      ? { ...draft, work: { epoch: note.epoch, bytes: boundNote().work() } }
      : draft;

  const work = createNoteWork({
    takeWork: () => {
      const before = waiting;
      waiting = null;
      if (closed !== null) return before;
      return joined(before, screen.noteRef.current.takeLocalWork());
    },
    wholeWork: () => boundNote().work(),
    stateVector,
    holds: documentHolds,
    sequence: () => note.sequence.current,
    draft: draftNow,
    started: () => started,
    startRuns: () => start === 'runs',
    append: async (bytes) => {
      const { store, accountId, workspaceId, fileId, workingCopyId } = source();
      await store.appendNoteWork(
        accountId,
        workspaceId,
        fileId,
        note.epoch,
        bytes,
        workingCopyId,
      );
      stored = true;
    },
    keep: (works, ends) => {
      const { store, accountId, workspaceId, fileId, workingCopyId } = source();
      return store.keepNoteWork(
        accountId,
        workspaceId,
        fileId,
        note.epoch,
        works,
        workingCopyId,
        ends,
        work,
      );
    },
    stored: () => stored,
    merge: (bytes) => mergeWork(source(), note.epoch, bytes, true, stored),
    saveDraft: (draft) => source().store.saveDraft(withWords(draft), stored),
    remove: (draft) => removeLateDraft(source().store, draft),
    checkpoint: (draft) =>
      source().readOnly
        ? Promise.reject(
            new LocalStorageError('stale', 'The note became read only.'),
          )
        : source().store.checkpoint(draft, saveCheckpointMessage, {
            kind: 'document',
            epoch: note.epoch,
            wasStored: stored,
          }),
    draftOwed,
    frame,
  });

  /** Writes the words that no version holds in one draft, and nothing later. */
  const giveUp = (): void => {
    const held = work.versionedSequence() ?? source().openedSequence;
    // The store runs its writes in their order, so the document holds each
    // work that it was asked to take before this draft.
    const states = start === 'held' && waiting === null && !work.lost();
    const draft = draftNow(note.deleted);
    if (!work.frozen() && note.sequence.current > held)
      source()
        .store.saveDraft(
          states
            ? stating(draft, closed?.vector)
            : withWords({ ...draft, seenVector: stateVector() }),
          stored,
        )
        .catch(() => {
          // An earlier draft of these words can be in the store.
        });
    work.giveUp();
  };

  return {
    work,
    released: () => closed !== null,
    open: (first, last, ended) => {
      const { note: bound, release } = screen.holdNote();
      const closeNote = holdOpenNote(source().fileId);
      stopClosing();
      closed = null;
      if (bound.startWork !== null) {
        const draft = stating(draftNow(false), bound.stateVector());
        start = 'runs';
        started = mergeWork(source(), note.epoch, bound.startWork, false).then(
          () => {
            stored = true;
            start = 'held';
            return work.frozen() ? undefined : stateDraft(source(), draft);
          },
          (failure: unknown) => {
            start = 'failed';
            // A note that the server holds and whose document this device
            // lacks refuses the work. The working copy keeps the text, and a
            // later write of the whole document would add the text again.
            if (!isLocalStorageError(failure) || failure.kind !== 'stale')
              work.storeLacksWork();
          },
        );
      }
      const stopListening = bound.onLocalWork(work.changed);
      first();
      return () => {
        stopListening();
        work.stop();
        last();
        waiting = joined(waiting, bound.takeLocalWork());
        closed = { bound, vector: bound.stateVector() };
        release();
        stopClosing = endClosedNote(source(), {
          ended: ended().finally(closeNote),
          giveUp,
          freeze: work.freeze,
        });
      };
    },
  };
}
