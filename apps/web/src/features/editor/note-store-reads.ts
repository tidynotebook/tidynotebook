/**
 * What one open editor reads back from the store of this device (records
 * 0081, 0176, 0179).
 *
 * The engine writes accepted work into the document row of the note, and
 * another tab or the sidebar can move or delete it. The editor takes the work
 * into its one document and takes the path, the deletion and the new head from
 * the save snapshot, so no later save writes an older fact back.
 */
import type { LocalChange } from '@tidynotebook/sync';
import { createMountedRead } from '../../lib/coalesced-read.ts';
import { headToAdopt, storedDocumentStep } from './head-replaced.ts';
import type { NoteNameState } from './note-name-state.ts';
import type { NoteSaveFacts } from './note-save-facts.ts';
import { readAfterChange, type NoteWork } from './note-work.ts';
import type { NoteSource, OpenNote } from './open-note.ts';

export type NoteStoreReadsPorts = {
  readonly note: OpenNote;
  readonly source: () => NoteSource;
  readonly work: NoteWork;
  readonly name: Pick<NoteNameState, 'adopt'>;
  readonly facts: NoteSaveFacts;
  /** Joins a stored document into the open document. */
  readonly documentNow: () => { join(stored: Uint8Array): void };
  readonly checkpoint: () => Promise<boolean>;
  /** Hears that the server holds the note. */
  readonly accepted: () => void;
  /** Hears that the note took a path of the store. */
  readonly moved: () => void;
  /** Reloads the note, whose new generation cannot join the open document. */
  readonly reopen: () => void;
};

export type NoteStoreReads = {
  /** Asks for a read, with a join of the stored document or without. */
  readonly ask: (join: boolean) => void;
  /** Asks again, for a browser that sends no message of a change. */
  readonly poll: () => void;
  /** Reads the store and follows its changes until the answer runs. */
  readonly mount: () => () => void;
};

export function createNoteStoreReads({
  note,
  source,
  work,
  name,
  facts,
  documentNow,
  checkpoint,
  accepted,
  moved,
  reopen,
}: NoteStoreReadsPorts): NoteStoreReads {
  /**
   * Joins the accepted work that this device received into the open document.
   *
   * The open document takes only the part it lacks, through the gate, so the
   * work reaches the screen as one transaction that keeps the selection, and
   * an IME composition keeps its characters (records 0081, 0082).
   */
  const joinStoredWork = async (current: NoteSource): Promise<void> => {
    const bound = documentNow();
    // The changes that the store took before this read, which the stored
    // document must hold (record 0181).
    const mark = work.takenMark();
    try {
      const stored = await current.store.readNoteDocument(
        current.accountId,
        current.workspaceId,
        current.fileId,
      );
      if (stored === null) return;
      const step = storedDocumentStep({
        openedEpoch: note.epoch,
        storedEpoch: stored.epoch,
        typed: note.sequence.current !== current.openedSequence,
      });
      if (step === 'join') {
        // A snapshot can replace the row under work of this editor. The next
        // version then writes the whole document again.
        work.readStored(stored.bytes, mark);
        bound.join(stored.bytes);
        return;
      }
      // A new generation holds none of the work of this editor. The store
      // refuses each write of it, and the draft keeps its text (record 0181).
      if (step === 'keep') work.storeLacksWork();
      if (step === 'reopen' && !note.reopening) {
        note.reopening = true;
        reopen();
      }
    } catch {
      // A read that fails leaves the open document exactly as it is. The next
      // change of the store asks again.
    }
  };

  const refresh = async (join: boolean): Promise<void> => {
    const current = source();
    if (join) await joinStoredWork(current);
    try {
      const snapshot = await facts.readSnapshot(current);
      if (snapshot === null) return;
      if (snapshot.deleted) note.deleted = true;
      else {
        if (snapshot.acceptedHeadRevisionId !== null) accepted();
        // The snapshot is read after a write of this editor commits, so it is
        // never older than what this editor last wrote. The note list would
        // be: it catches up later, and its path would undo a new rename.
        if (name.adopt(snapshot.path)) moved();
        // Another device moved the head and nothing of this device waits. The
        // join above brought the new text, so the next save of this editor
        // descends from the new head (record 0179).
        const adopted = headToAdopt({
          snapshot,
          base: note.base,
          openedSequence: current.openedSequence,
          currentSequence: note.sequence.current,
        });
        if (adopted !== null) note.base = adopted;
      }
      facts.show();
      // Recovery work needs a version even when this open has no new key.
      facts.recoverDraft(snapshot, checkpoint, async () => {
        const { store, accountId, workspaceId, fileId } = current;
        const held = await store.readCachedNote(accountId, workspaceId, fileId);
        return held?.unversioned ?? false;
      });
    } catch {
      // Reads of the queue are feedback only. A failure here must not disturb
      // the buffer, the draft, or the draft timer.
    }
  };

  // A burst of store changes costs one read at a time (record 0176). A draft
  // never touches the document, so a draft write asks for no join.
  let joinWanted = false;
  const read = createMountedRead(async (): Promise<void> => {
    const join = joinWanted;
    joinWanted = false;
    await refresh(join);
  });
  const ask = (join: boolean): void => {
    if (join) joinWanted = true;
    read.ask();
  };

  const hear = (change: LocalChange): void => {
    const current = source();
    if (
      change.accountId !== current.accountId ||
      change.workspaceId !== current.workspaceId ||
      (change.fileId !== null && change.fileId !== current.fileId)
    )
      return;
    // The note left this device, so no write may bring it back. After a reset
    // the loader opens the note again when the person still has it.
    if (change.kind === 'reset' || change.kind === 'purge') work.freeze();
    if (change.kind === 'purge') note.deleted = true;
    const wanted = readAfterChange(change, current.workingCopyId);
    if (wanted !== 'none') ask(wanted === 'join');
  };

  return {
    ask,
    poll: () => {
      facts.retryRecoveredDraft();
      ask(true);
    },
    mount: () => {
      const unmountRead = read.mount();
      ask(true);
      const unsubscribe = source().store.subscribe(hear);
      return () => {
        unsubscribe();
        unmountRead();
      };
    },
  };
}
