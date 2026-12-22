/** One upgrade that has no open socket yet. */
export type SlotClaim<Stream> = {
  /** The open stream of the same tab, which this upgrade replaces. */
  readonly current: () => Stream | null;
  /** Whether a newer upgrade of the same tab took the place. */
  readonly lost: () => boolean;
  /** Runs when a newer upgrade of the same tab takes the place. */
  readonly onLost: (run: () => void) => void;
  /** Gives the place to the open stream of this upgrade. */
  readonly hold: (stream: Stream) => void;
  /** Ends the wait. The place stays while it has an open stream. */
  readonly settle: () => void;
};

type Slot<Stream> = {
  pending: { lose: () => void } | null;
  stream: Stream | null;
};

/**
 * The places for the streams of one process. A tab has one place, also while
 * an upgrade replaces its open stream.
 */
export function createStreamSlots<Stream>(limit: number) {
  const slots = new Map<string, Slot<Stream>>();

  const free = (key: string, slot: Slot<Stream>): void => {
    if (slot.pending === null && slot.stream === null) slots.delete(key);
  };

  return {
    /** Claims the place of a key, or answers null when no place is left. */
    claim: (key: string): SlotClaim<Stream> | null => {
      const existing = slots.get(key);
      if (existing === undefined && slots.size >= limit) return null;
      const slot = existing ?? { pending: null, stream: null };
      let lost = false;
      let whenLost = (): void => {};
      const pending = {
        lose: () => {
          lost = true;
          whenLost();
        },
      };
      // A page can leave before its socket opens, and the server does not see
      // it. The next page of the tab must not wait for the open deadline.
      const older = slot.pending;
      slot.pending = pending;
      slots.set(key, slot);
      older?.lose();
      return {
        current: () => slot.stream,
        lost: () => lost,
        onLost: (run) => {
          whenLost = run;
        },
        hold: (stream) => {
          slot.stream = stream;
        },
        settle: () => {
          if (slot.pending !== pending) return;
          slot.pending = null;
          free(key, slot);
        },
      };
    },

    /** Gives back the place of a stream that ended. */
    leave: (key: string, stream: Stream): void => {
      const slot = slots.get(key);
      if (slot?.stream !== stream) return;
      slot.stream = null;
      free(key, slot);
    },
  };
}
