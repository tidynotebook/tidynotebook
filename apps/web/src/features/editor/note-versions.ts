/**
 * The drafts and the versions of one open note.
 *
 * A draft is recovery data of this device. It follows a pause in typing. A
 * version follows a longer pause, a blur, a hidden tab, or Ctrl + S, and it
 * goes to the server. Typing with no pause gets a version from time to time.
 * `note-work.ts` writes both, and this module decides when each one runs and
 * what its result changes in the open note.
 *
 * A note that reached Trash gets no version. The deletion is an action of the
 * store on the whole file (`note-trash.ts`), so this editor never writes a
 * tombstone of its own and never writes a live version over one.
 */
import {
  isLocalStorageError,
  type Draft,
  type QueueEntry,
} from '@tidynotebook/sync';
import { duplicateNameProblem } from '../../lib/note-name.ts';
import type { NamedNote, NoteNameState } from './note-name-state.ts';
import type { NoteSaveFacts } from './note-save-facts.ts';
import type { NoteWork } from './note-work.ts';
import {
  noteWasReplaced,
  type NoteSource,
  type OpenNote,
} from './open-note.ts';
import { recordTiming } from './timing.ts';
import { createWriteSchedule } from './write-schedule.ts';

/** A draft write follows a pause in typing this long. */
const draftSaveDelayMs = 120;

/**
 * The longest time a draft waits while the typing goes on. The keys are on the
 * disk one frame after they reach the editor, so this bounds only how old the
 * recovery copy of the name and the text can be.
 */
const draftMaxWaitMs = 1000;

/**
 * A version is created automatically this long after typing stops.
 *
 * The delay coalesces a burst of edits into one version, so a pause, not each
 * keystroke, marks a restore point. A blur, a hidden tab, and leaving the note
 * flush a version at once, and the store drops a version whose content already
 * matches the head, so an extra flush costs nothing.
 */
const versionPauseMs = 2500;

/**
 * The longest time a change waits for its version while the typing goes on, so
 * a lost device or a closed laptop costs the server only the last seconds. It
 * is several pauses long, so a person who pauses gets no more versions, and
 * the history of one who does not has six for each minute at most.
 */
const versionMaxWaitMs = 10_000;

/**
 * What asks for a version. During typing the first heading can be half
 * written, so that version leaves the name of the note alone.
 */
type VersionMoment = 'pause' | 'typing';

/** The clock of the page, injected so a test controls time. */
export type NoteTimers<Token> = {
  readonly now: () => number;
  readonly defer: (run: () => void, delayMs: number) => Token;
  readonly cancel: (token: Token) => void;
};

export type NoteVersionsPorts<Token> = {
  readonly note: OpenNote;
  readonly source: () => NoteSource;
  readonly work: NoteWork;
  readonly name: NoteNameState;
  readonly facts: NoteSaveFacts;
  readonly timers: NoteTimers<Token>;
  readonly readOnly: () => boolean;
  readonly notesInUse: () => readonly NamedNote[];
  /**
   * The path that the first heading gives at this version, or `null`. `owed`
   * says that an earlier version holds changes whose heading was not read.
   */
  readonly headingPath: (owed: boolean) => string | null;
  /** Hears each version that this editor put in the queue. */
  readonly queued: (entry: QueueEntry | null) => void;
  /** Asks for a read of the store, with a join of its document or without. */
  readonly readStore: (join: boolean) => void;
};

export type NoteVersions = {
  /** States a change of the person: the draft and the version follow it. */
  readonly touch: () => void;
  /**
   * Schedules the version of the changes that no version holds, after an
   * editor that wrote none opens or takes input again.
   */
  readonly resume: () => void;
  /** Writes the draft now. Answers whether the store holds every change. */
  readonly saveDraft: () => Promise<boolean>;
  /** Runs the draft write that waits now. */
  readonly flushDraft: () => void;
  /** Drops the draft write and the version that wait. */
  readonly cancel: () => void;
  /** Creates a version of the note as it is now. */
  readonly checkpoint: () => Promise<boolean>;
  /** Creates a version now, best effort, in place of the one that waits. */
  readonly flush: () => void;
  /** Settles after the last write of an editor that closed. */
  readonly ended: () => Promise<void>;
  /** Writes the work that this device holds before the note stops saving. */
  readonly saveForAccess: () => Promise<void>;
};

export function createNoteVersions<Token>({
  note,
  source,
  work,
  name,
  facts,
  timers,
  readOnly,
  notesInUse,
  headingPath,
  queued,
  readStore,
}: NoteVersionsPorts<Token>): NoteVersions {
  let pause: Token | null = null;
  let longest: Token | null = null;
  // A version during typing did not read the heading, so the next pause does.
  let headingOwed = false;
  let running: Promise<boolean> | null = null;
  // A boundary that arrives while a checkpoint runs, such as a second toggle
  // of a task box, gets one more checkpoint when the running one ends. The
  // running one froze the document before that change.
  let again: VersionMoment | null = null;

  const cancelLongest = (): void => {
    if (longest !== null) timers.cancel(longest);
    longest = null;
  };

  const cancelPause = (): void => {
    if (pause !== null) timers.cancel(pause);
    pause = null;
  };

  const drafted = (draft: Draft): void => {
    facts.written(draft.sequence);
    name.stored(draft);
    facts.show();
  };

  // The draft of a note in Trash states the deletion that the store already
  // holds, so a pending autosave of this editor cannot bring the note back.
  const saveDraft = async (): Promise<boolean> => {
    const startedAt = performance.now();
    try {
      const draft = await work.writeDraft(note.deleted);
      if (draft === null) return !facts.unwritten();
      recordTiming('notesapp.local-draft-save', startedAt);
      drafted(draft);
      facts.writeWorked();
      readStore(false);
      return true;
    } catch (failure: unknown) {
      facts.writeFailed(failure);
      return false;
    }
  };

  const drafts = createWriteSchedule<Token>({
    pauseMs: draftSaveDelayMs,
    maxWaitMs: draftMaxWaitMs,
    ...timers,
    write: () => {
      void saveDraft();
    },
  });

  const writeVersion = async (): Promise<boolean> => {
    // The version freezes the document and never writes the buffer into it,
    // because the buffer can lag remote work that the store took first. It
    // claims only the changes whose work it wrote.
    const outcome = await work.version();
    if (outcome.kind === 'written') {
      const { entry, draft } = outcome;
      facts.checkpointTaken(draft.sequence);
      drafted(draft);
      // Holding the new parent here keeps the editor right even when its
      // draft row is removed, so a later save never names a parent the file
      // already passed.
      const created = entry?.input.revisions[0]?.id;
      if (created !== undefined) note.base = created;
      queued(entry);
      facts.writeWorked();
      readStore(true);
      return true;
    }
    if (outcome.kind === 'skipped') return false;
    const { failure } = outcome;
    // A `stale` refusal is not a failed write. The store holds a newer
    // statement of this file than the editor does, for example a deletion
    // that arrived from the sidebar or another device, so nothing was lost
    // and nothing is for the person to fix. The read of the store brings the
    // editor to what the store holds.
    if (isLocalStorageError(failure) && failure.kind === 'stale')
      readStore(true);
    else facts.writeFailed(failure);
    return false;
  };

  const createVersion = (moment: VersionMoment): Promise<boolean> => {
    cancelLongest();
    if (
      note.deleted ||
      readOnly() ||
      work.frozen() ||
      noteWasReplaced(note, source())
    )
      return Promise.resolve(false);
    const isHeld = (): boolean =>
      work.versionedSequence() === note.sequence.current;
    if (moment === 'typing') headingOwed ||= !isHeld();
    else if (headingOwed || !isHeld()) {
      const heading = headingPath(headingOwed);
      headingOwed = false;
      if (heading !== null) {
        name.rename(heading);
        note.sequence.current += 1;
      }
    }
    if (isHeld()) return Promise.resolve(false);
    // The name was checked when the person kept it. Another note can take the
    // same name later, from another tab or device, and the server would refuse
    // the save, so the reason stands on the note instead.
    const problem = duplicateNameProblem(
      name.path.current,
      notesInUse(),
      source().fileId,
    );
    if (problem !== null) {
      name.refuse(problem);
      return Promise.resolve(false);
    }
    if (running !== null) {
      if (again !== 'pause') again = moment;
      return running;
    }
    // The checkpoint keeps the work in its own transaction, so the draft write
    // that waits is not needed first. A failed checkpoint asks for that write
    // again. The work that waits is appended now, and the checkpoint starts at
    // once: an explicit save waits for no timer and for no read.
    drafts.cancel();
    const run = writeVersion();
    running = run;
    void run.finally(() => {
      if (running === run) running = null;
      if (again !== null) {
        const next = again;
        again = null;
        void createVersion(next);
      }
    });
    return run;
  };

  const checkpoint = (): Promise<boolean> => createVersion('pause');

  const cancel = (): void => {
    drafts.cancel();
    cancelPause();
    cancelLongest();
  };

  const touch = (): void => {
    drafts.touch();
    cancelPause();
    pause = timers.defer(() => {
      pause = null;
      void checkpoint();
    }, versionPauseMs);
    longest ??= timers.defer(() => {
      longest = null;
      void createVersion('typing');
    }, versionMaxWaitMs);
  };

  return {
    touch,
    resume: () => {
      const held = work.versionedSequence() ?? source().openedSequence;
      if (!readOnly() && note.sequence.current > held) touch();
    },
    saveDraft,
    flushDraft: () => {
      drafts.flush();
    },
    cancel,
    checkpoint,
    flush: () => {
      if (note.deleted || noteWasReplaced(note, source())) return;
      cancelPause();
      void checkpoint();
    },
    ended: async () => {
      // The end of one version can start the version that waited for it.
      while (running !== null) await running.catch(() => false);
      await work.settled();
    },
    saveForAccess: async () => {
      const draft = await work.saveForAccess(note.deleted, running);
      if (draft !== null) drafted(draft);
    },
  };
}
