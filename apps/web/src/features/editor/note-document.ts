/**
 * The open document of one note and its writes to the store of this device.
 *
 * `note-work.ts` decides when the work of the editor goes to the store. This
 * module gives it the document, the store and the draft of the moment, and
 * ends the writes before the document closes.
 */
import { documentHolds, type BoundNote } from '@tidynotebook/editor';
import {
  LocalStorageError,
  saveCheckpointMessage,
  type Draft,
} from '@tidynotebook/sync';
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
  readonly path: { readonly current: string };
  /** Asks for a draft write now, outside a version. */
  readonly draftOwed: () => void;
  /** Runs `run` on the next frame and answers how to cancel it. */
  readonly frame: (run: () => void) => () => void;
};

/** The state of a document at its close. */
type ClosedDocument = {
  readonly whole: Uint8Array;
  readonly vector: Uint8Array;
  /** The work of the person that no write took. */
  readonly waiting: Uint8Array | null;
};

export type OpenNoteDocument = {
  readonly work: NoteWork;
  /** Whether the document closed. A late write reads nothing of it. */
  readonly released: () => boolean;
  /**
   * Opens the document for writes and runs `first`. The answer closes it, after
   * `last` writes what still waits.
   */
  readonly open: (first: () => void, last: () => void) => () => void;
};

export function createNoteDocument({
  note,
  source,
  screen,
  text,
  path,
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
  // A write at the end of the page cannot check that this device holds the
  // document of the note, so the editor knows it from its own start.
  let stored = source().openedStored;

  const merge = async (bytes: Uint8Array): Promise<void> => {
    const { store, accountId, workspaceId, fileId } = source();
    await store.mergeNoteWork(
      accountId,
      workspaceId,
      fileId,
      note.epoch,
      bytes,
    );
  };

  const draftNow = (deleted: boolean): Draft => {
    const { accountId, workspaceId, workingCopyId, fileId } = source();
    return {
      accountId,
      workspaceId,
      workingCopyId,
      fileId,
      baseRevisionId: note.base,
      text: text(),
      path: path.current,
      deleted,
      sequence: note.sequence.current,
    };
  };

  const work = createNoteWork({
    takeWork: () => {
      if (closed === null) return screen.noteRef.current.takeLocalWork();
      const { waiting } = closed;
      closed = { ...closed, waiting: null };
      return waiting;
    },
    wholeWork: () => closed?.whole ?? screen.noteRef.current.work(),
    stateVector: () => closed?.vector ?? screen.noteRef.current.stateVector(),
    holds: documentHolds,
    sequence: () => note.sequence.current,
    draft: draftNow,
    started: () => started,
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
      );
    },
    stored: () => stored,
    merge,
    saveDraft: (draft) => source().store.saveDraft(draft),
    checkpoint: (draft) =>
      source().readOnly
        ? Promise.reject(
            new LocalStorageError('stale', 'The note became read only.'),
          )
        : source().store.checkpoint(draft, saveCheckpointMessage, {
            kind: 'document',
            epoch: note.epoch,
          }),
    draftOwed,
    frame,
  });

  /**
   * States that the document now holds the draft that this editor opened. No
   * key goes to the store before it, because a draft that states no document
   * hides each later key from the next open.
   */
  const stateDraft = async (draft: Draft): Promise<void> => {
    if (!source().openedDraft || work.frozen()) return;
    try {
      await source().store.saveDraft(draft);
    } catch {
      // The draft stays as it was, and the next draft write states it.
    }
  };

  return {
    work,
    released: () => closed !== null,
    open: (first, last) => {
      const { note: bound, release } = screen.holdNote();
      closed = null;
      if (bound.startWork !== null) {
        const draft = {
          ...draftNow(false),
          documentVector: bound.stateVector(),
        };
        started = merge(bound.startWork).then(
          () => {
            stored = true;
            return stateDraft(draft);
          },
          () => {
            // A note that the server holds and whose document this device
            // lacks refuses the work. The working copy keeps the text, and the
            // draft write reports a failed store.
          },
        );
      }
      const stopListening = bound.onLocalWork(work.changed);
      first();
      return () => {
        stopListening();
        work.stop();
        last();
        closed = {
          whole: bound.work(),
          vector: bound.stateVector(),
          waiting: bound.takeLocalWork(),
        };
        release();
      };
    },
  };
}
