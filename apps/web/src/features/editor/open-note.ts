/** What one open editor holds of its note, which no render reads. */
import type { LocalChange, LocalStore } from '@tidynotebook/sync';

/** What an open editor uses of the store of this device. */
export type EditorStore = Pick<
  LocalStore,
  | 'appendNoteWork'
  | 'checkpoint'
  | 'discardQueueEntry'
  | 'dropDraft'
  | 'keepNoteWork'
  | 'listCheckpoints'
  | 'mergeNoteWork'
  | 'readCachedNote'
  | 'readDraft'
  | 'readFileSaveSnapshot'
  | 'readNoteDocument'
  | 'saveDraft'
  | 'subscribe'
  | 'trashFiles'
>;

/** The note, the device and the working copy that an editor writes. */
export type NoteSource = {
  readonly store: EditorStore;
  readonly accountId: string;
  readonly workspaceId: string;
  readonly fileId: string;
  readonly workingCopyId: string;
  /** The sequence of the working copy that the editor opened. */
  readonly openedSequence: number;
  /** Whether the editor opened a working copy that this device held. */
  readonly openedDraft: boolean;
  /** Whether this device stored the document that the editor opened. */
  readonly openedStored: boolean;
  /** Whether the opened document held work that no version held. */
  readonly openedUnversioned: boolean;
};

/** The state that the writes and the reads of one open editor share. */
export type OpenNote = {
  /** The generation of the document that this editor holds. */
  readonly epoch: number;
  /** How many changes the person made, which counts names as well. */
  readonly sequence: { current: number };
  /**
   * The parent of the next version. It moves to each new version, so the next
   * save names the parent that the server accepted last.
   */
  base: string | null;
  /** True once the note is in Trash, so no save brings it back. */
  deleted: boolean;
  /**
   * True once the store holds a new generation of the document while this
   * editor holds no key of its own. That document cannot join, so the screen
   * reads the note again, and this editor writes nothing more.
   */
  reopening: boolean;
};

/** Whether a change of the store can concern one note. */
export function concernsNote(
  change: LocalChange,
  note: Pick<NoteSource, 'accountId' | 'workspaceId' | 'fileId'>,
): boolean {
  return (
    change.accountId === note.accountId &&
    change.workspaceId === note.workspaceId &&
    (change.fileId === null || change.fileId === note.fileId)
  );
}

/** Whether a change took the notes that it concerns off this device. */
export function noteLeft(
  change: LocalChange,
): change is LocalChange & { readonly kind: 'reset' | 'purge' } {
  return change.kind === 'reset' || change.kind === 'purge';
}

/**
 * Whether the open note takes no input now.
 *
 * `updating` states that the copy on the screen can be behind the server. It
 * stops input only: work that this device already holds still saves, because it
 * is not an edit of the copy that arrives. A `frozen` editor writes nothing
 * more, so it must take no word that it cannot keep.
 */
export function blocksInput(note: {
  readonly readOnly: boolean;
  readonly updating: boolean;
  readonly frozen: boolean;
}): boolean {
  return note.readOnly || note.updating || note.frozen;
}

/**
 * Whether this editor gives way to a new editor of a new generation.
 *
 * Until the new editor mounts, this one writes no version: its document is of
 * the old generation. A key lifts the answer, because the person is then
 * writing a save of their own, and the editor recovers it.
 */
export function noteWasReplaced(
  note: OpenNote,
  { openedSequence }: Pick<NoteSource, 'openedSequence'>,
): boolean {
  return note.reopening && note.sequence.current === openedSequence;
}
