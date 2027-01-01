/**
 * The writes of one open editor to this device.
 *
 * A key reaches the disk one frame after it reaches the editor: each frame
 * appends the work of its keys to the document of the note, with no decode
 * of the document. A hidden tab and the end of the screen append at once,
 * because a hidden tab runs no frame.
 *
 * After a failed append the editor appends nothing more: the work waits in
 * the editor, and the next version writes the whole document first, which
 * holds every change. A read of the stored document that lacks a change the
 * store took, as after a snapshot that replaced the row, has the same result.
 * An append that started before the failure was known can build on the work
 * that failed, and the store leaves it out until the whole document arrives.
 *
 * The draft is recovery data and follows after a pause. It states the state
 * vector of the document only after the store took every change that the
 * vector names, because a state vector does not count a deletion.
 *
 * A version freezes the stored document, so it writes the work first and
 * claims only the changes whose work it wrote. A key that arrives while it
 * runs gets a version of its own. A failed checkpoint asks for the draft at
 * once because it cancelled the draft write that was waiting.
 *
 * The ports are injected, so a unit test drives the store and the frames.
 */
import type { Draft, LocalChange, QueueEntry } from '@tidynotebook/sync';
import { createFactStore } from '../../lib/fact-store.ts';

/** What the writes of one editor need. */
export type NoteWorkPorts = {
  /** The work of the person since the last take, or `null`. */
  readonly takeWork: () => Uint8Array | null;
  /** The whole open document as work, after a write of the work failed. */
  readonly wholeWork: () => Uint8Array;
  /** The state vector of the open document, or of its close. */
  readonly stateVector: () => Uint8Array;
  /** Whether a stored document holds every change that a vector names. */
  readonly holds: (stored: Uint8Array, vector: Uint8Array) => boolean;
  /** How many changes the person made, which counts names as well. */
  readonly sequence: () => number;
  /** The draft that the store would write now, with no vector. */
  readonly draft: (deleted: boolean) => Draft;
  /** The write of the start of the document, which every write follows. */
  readonly started: () => Promise<void>;
  /** Whether that write runs, so the store lacks what the work builds on. */
  readonly startRuns: () => boolean;
  readonly append: (work: Uint8Array) => Promise<void>;
  /** Writes work with no answer of the store, for a page that ends. */
  readonly keep: (works: readonly Uint8Array[], ends: boolean) => Promise<void>;
  /** Whether the store holds the document, which `keep` cannot check. */
  readonly stored: () => boolean;
  readonly merge: (work: Uint8Array) => Promise<void>;
  readonly saveDraft: (draft: Draft) => Promise<void>;
  readonly checkpoint: (draft: Draft) => Promise<QueueEntry | null>;
  /** Removes the draft of a write that ended after the note left. */
  readonly remove: (draft: Draft) => Promise<void>;
  /** Asks for a draft write now, outside a version. */
  readonly draftOwed: () => void;
  /** Runs `run` on the next frame and answers how to cancel it. */
  readonly frame: (run: () => void) => () => void;
};

/** What one version did. */
export type VersionOutcome =
  | {
      readonly kind: 'written';
      readonly entry: QueueEntry | null;
      readonly draft: Draft;
    }
  | { readonly kind: 'failed'; readonly failure: unknown }
  /** The note left this device first, so the store got nothing. */
  | { readonly kind: 'skipped' };

/** The writes of one open editor. */
export type NoteWork = {
  /** States a change of the person. Its work goes on the next frame. */
  readonly changed: () => void;
  /** Appends the work that waits now. Settles with every append so far. */
  readonly flush: () => Promise<void>;
  /**
   * Writes the work that waits, and again each work whose append did not
   * settle, in a way that completes after the page ended. After a loss, or
   * before the store took the start, it writes the whole document. `ends` is
   * false for a page that is only hidden.
   */
  readonly leavePage: (ends: boolean) => void;
  /**
   * Writes the draft after the work that it names. Throws a store failure, and
   * answers `null` when the work is frozen and the store got nothing.
   */
  readonly writeDraft: (deleted: boolean) => Promise<Draft | null>;
  /** Writes the work and freezes a version of the document. */
  readonly version: () => Promise<VersionOutcome>;
  /** The sequence of the last version, or `null` before the first. */
  readonly versionedSequence: () => number | null;
  /** Whether a write of the work failed and no whole write repaired it. */
  readonly lost: () => boolean;
  /**
   * The state vector of the changes that the store took, or `null` before
   * the first. A read of the stored document takes it before it starts.
   */
  readonly takenMark: () => Uint8Array | null;
  /**
   * States the stored document that a read found, which started after
   * `mark` was taken. A document that lacks a change of the mark lost work
   * of this editor, so the next version writes the whole document.
   */
  readonly readStored: (stored: Uint8Array, mark: Uint8Array | null) => void;
  /** States that the store holds none of this work, as after a reset. */
  readonly storeLacksWork: () => void;
  /** Whether this device held the document of the note. */
  readonly stored: () => boolean;
  /** Settles after every append and every draft write so far. */
  readonly settled: () => Promise<unknown>;
  /** Cancels the frame that waits. The work stays for a later flush. */
  readonly stop: () => void;
  /** Whether this editor writes nothing more, so it must take no input. */
  readonly frozen: () => boolean;
  /** Hears the freeze. Answers the function that stops it. */
  readonly onFreeze: (listener: () => void) => () => void;
  /**
   * Stops every write, also one that waits, because the note left this device.
   * A write that the store took too late for that is removed again.
   */
  readonly freeze: () => void;
  /** Stops every write, because another editor goes on with the note. */
  readonly giveUp: () => void;
  /**
   * Freezes the editor and lets the writes that started end. Answers the draft
   * that it wrote after them, or `null` when it wrote none.
   */
  readonly saveForAccess: (
    deleted: boolean,
    checkpoint: Promise<unknown> | null,
  ) => Promise<Draft | null>;
};

/** Why the writes of one editor end. */
type WritesEnd = 'access' | 'given up' | 'note left';

/**
 * The end of the writes of one editor. A closed gate takes no new write, and
 * `gone` also stops each write that waits, because the note left this device
 * or another editor has it.
 */
function createWriteGate(stop: () => void) {
  const frozen = createFactStore<boolean>(false, Object.is);
  let gone = false;
  let left = false;
  return {
    frozen: frozen.get,
    onFreeze: frozen.subscribe,
    gone: () => gone,
    left: () => left,
    close: (end: WritesEnd): void => {
      gone ||= end !== 'access';
      left ||= end === 'note left';
      stop();
      frozen.set(true);
    },
  };
}

/**
 * The whole document, with the losses and the changes that it holds. It holds
 * the work that waits too, so that work is taken with it. A second write of it
 * after the version would look like words that no version holds.
 */
const wholeDocument = (ports: NoteWorkPorts, losses: number) => {
  const whole = ports.wholeWork();
  ports.takeWork();
  return {
    whole,
    losses,
    sequence: ports.sequence(),
    vector: ports.stateVector(),
  };
};

/** Appends work to the document, unless the writes ended before its start. */
const appendAfterStart = async (
  ports: Pick<NoteWorkPorts, 'started' | 'append'>,
  work: Uint8Array,
  gone: () => boolean,
): Promise<void> => {
  await ports.started();
  if (!gone()) await ports.append(work);
};

/** The writes of rows, which remove a row that came after the note left. */
const undoingLateWrites = (
  ports: Pick<NoteWorkPorts, 'saveDraft' | 'checkpoint' | 'remove'>,
  left: () => boolean,
) => ({
  /** Answers the draft, or `null` when the store holds none. */
  save: async (draft: Draft): Promise<Draft | null> => {
    await ports.saveDraft(draft);
    if (!left()) return draft;
    await ports.remove(draft);
    return null;
  },
  checkpoint: async (draft: Draft): Promise<QueueEntry | null | 'late'> => {
    const entry = await ports.checkpoint(draft);
    if (!left()) return entry;
    await ports.remove(draft);
    return 'late';
  },
});

/**
 * The draft with the vector of its text. After a loss the store does not hold
 * that work, so the vector only states what the editor had.
 */
const withVector = (
  draft: Draft,
  vector: Uint8Array | null,
  isLost: boolean,
): Draft => {
  if (vector === null) return draft;
  return { ...draft, [isLost ? 'seenVector' : 'documentVector']: vector };
};

/** Builds the writes of one open editor. */
export function createNoteWork(ports: NoteWorkPorts): NoteWork {
  const initialSequence = ports.sequence();
  let appends: Promise<void> = Promise.resolve();
  // Each loss of work counts once, and a whole write repairs every loss
  // that it saw begin. A loss that begins while that write runs stays.
  let losses = 0;
  let repaired = 0;
  const isLost = (): boolean => losses > repaired;
  const countLoss = (): void => void (losses += 1);
  let taken: Uint8Array | null = null;
  let cancelFrame: (() => void) | null = null;
  let versioned: number | null = null;
  const drafts = new Set<Promise<unknown>>();
  const unsettled = new Set<Uint8Array>();
  const stop = (): void => {
    cancelFrame?.();
    cancelFrame = null;
  };
  const { frozen, onFreeze, gone, left, close } = createWriteGate(stop);
  const { save, checkpoint } = undoingLateWrites(ports, left);
  const wholeNow = () => wholeDocument(ports, losses);

  /** Follows one write of taken work and records what the store took. */
  const follow = (
    work: Uint8Array,
    write: () => Promise<void>,
  ): Promise<void> => {
    // The vector names this work and every change before it.
    const vector = ports.stateVector();
    const lossesBefore = losses;
    unsettled.add(work);
    const written = write().then(
      () => {
        unsettled.delete(work);
        if (losses === lossesBefore) taken = vector;
      },
      () => {
        unsettled.delete(work);
        // A version would freeze a document without this work. The next
        // version writes the whole document first, which merges in every
        // missing change.
        countLoss();
      },
    );
    appends = Promise.all([appends, written]).then(() => undefined);
    return appends;
  };

  const stated = (draft: Draft, vector: Uint8Array | null): Draft =>
    withVector(draft, vector, isLost());

  /** Takes the work that waits and appends it. Settles with every append. */
  const flush = (): Promise<void> => {
    stop();
    // After a loss the work waits in the editor, because it can build on
    // the work that the store lacks. The next version takes it with the whole
    // document.
    if (frozen() || isLost()) return appends;
    const work = ports.takeWork();
    if (work === null) return appends;
    // The append starts at once, so the key is on the disk one frame after
    // it reached the editor. The store runs the appends in the order they
    // start.
    return follow(work, () => appendAfterStart(ports, work, gone));
  };

  const leavePage = (ends: boolean): void => {
    if (frozen() || !ports.stored()) {
      void flush();
      return;
    }
    stop();
    const repair = isLost() || ports.startRuns() ? wholeNow() : null;
    const again = repair === null ? [...unsettled] : [];
    const work = repair?.whole ?? ports.takeWork();
    if (work !== null)
      void follow(work, async () => {
        await ports.keep([...again, work], ends);
        repaired = Math.max(repaired, repair?.losses ?? 0);
      });
    // The append of each work states its own result.
    else if (again.length > 0) ports.keep(again, ends).catch(() => {});
  };

  return {
    frozen,
    onFreeze,
    freeze: () => close('note left'),
    giveUp: () => close('given up'),
    async saveForAccess(deleted, running) {
      const flushed = flush();
      close('access');
      const draft = ports.draft(deleted);
      const vector = ports.stateVector();
      await Promise.allSettled([flushed, running, ...drafts]);
      if (gone() || draft.sequence === initialSequence) return null;
      return save(stated(draft, vector));
    },
    changed: () => {
      if (frozen() || cancelFrame !== null) return;
      cancelFrame = ports.frame(() => {
        cancelFrame = null;
        void flush();
      });
    },
    flush,
    leavePage,
    writeDraft(deleted) {
      // The text and the vector come from one moment, after the take, so
      // the appends that the draft waits for hold every change it names.
      const settled = flush();
      const draft = ports.draft(deleted);
      const vector = ports.stateVector();
      if (frozen()) return Promise.resolve(null);
      const writing = settled.then(async () => {
        return gone() ? null : save(stated(draft, vector));
      });
      drafts.add(writing);
      void Promise.allSettled([writing]).then(() => drafts.delete(writing));
      return writing;
    },
    version: async () => {
      const settled = flush();
      let claimed = ports.sequence();
      const vector = ports.stateVector();
      // The whole document of a known loss is read now, while the document
      // is open: the end of the screen releases it before the write runs.
      const known = isLost() ? wholeNow() : null;
      await settled;
      await ports.started();
      if (gone()) return { kind: 'skipped' };
      // A document that was read is always written, because the read took the
      // work that waited.
      const repair = known ?? (isLost() ? wholeNow() : null);
      if (repair !== null) {
        try {
          await ports.merge(repair.whole);
          repaired = Math.max(repaired, repair.losses);
          if (!isLost()) taken = repair.vector;
          // The whole document holds every change up to its read, so this
          // version claims them.
          claimed = repair.sequence;
        } catch (failure: unknown) {
          // The read took the work that waited, and another version can have
          // repaired the loss that this one read.
          countLoss();
          ports.draftOwed();
          return { kind: 'failed', failure };
        }
      }
      if (gone()) return { kind: 'skipped' };
      // A key that arrived while the work was written is in the buffer and
      // not in the stored document, so the draft states no vector for it.
      const draft = stated(
        ports.draft(false),
        ports.sequence() === claimed ? vector : null,
      );
      try {
        const entry = await checkpoint(draft);
        if (entry === 'late') return { kind: 'skipped' };
        versioned = claimed;
        // No write took a key that arrived during a repair, and the draft of
        // this version replaced the draft of that key.
        if (isLost() || (repair !== null && ports.sequence() !== claimed))
          ports.draftOwed();
        return { kind: 'written', entry, draft };
      } catch (failure: unknown) {
        ports.draftOwed();
        return { kind: 'failed', failure };
      }
    },
    versionedSequence: () => versioned,
    lost: isLost,
    takenMark: () => taken,
    readStored: (stored, mark) => {
      if (mark !== null && !ports.holds(stored, mark)) countLoss();
    },
    storeLacksWork: countLoss,
    stored: ports.stored,
    settled: () => Promise.allSettled([appends, ...drafts]),
    stop,
  };
}

/**
 * What the open editor of `workingCopyId` reads after a store change.
 *
 * The work that this editor wrote is in its document already, so its own
 * document change asks for nothing. The work of every other writer joins
 * the document, also of another editor of the same note in this tab, which
 * a mark of the tab alone skipped. A draft never touches the document, so it
 * asks only for the save state.
 */
export function readAfterChange(
  change: LocalChange,
  workingCopyId: string,
): 'none' | 'state' | 'join' {
  if (change.kind === 'document')
    return change.writer === workingCopyId ? 'none' : 'join';
  return change.kind === 'draft' ? 'state' : 'join';
}
