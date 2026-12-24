/**
 * Whether the notes take no input while the copy of the device is old.
 *
 * A copy that is days old must not look current, and nobody must write on it
 * before the device read the server. A check therefore holds the input when
 * the last complete read of the server is more than a day old, or when this
 * device has none. The check decides that one time, at its first moment: an
 * editor that is open stays open, because a lock takes the focus away and
 * each later key goes nowhere.
 *
 * The last read is in the store, so an open waits for that one answer before
 * its editor takes input. A return to the page starts from the time that the
 * tab knows, and asks the store only when that time is old.
 */
import { createFactStore } from './fact-store.ts';
import { checkEnded, checkStaleAfterMs } from './freshness.ts';

/** How old the last complete read may be before a check holds the input. */
export const holdAfterMs = 24 * 60 * 60 * 1000;

/** The hold of the open copy, as an editor hears it. */
export type HeldInput = {
  /** When the check that holds the input started, or `null` for no hold. */
  readonly since: () => number | null;
  readonly subscribe: (listener: () => void) => () => void;
};

export type InputHold = HeldInput & {
  /** A copy opens. `read` answers when its last complete read started. */
  readonly open: (read: () => Promise<string | null>) => void;
  /** No copy is open. */
  readonly close: () => void;
  /** A person comes back to the open copy, and its check starts again. */
  readonly restart: () => void;
  /** Reads the time of the last complete read, and ends a hold that it ends. */
  readonly read: () => Promise<string | null>;
  /** Whether a check can end now. A check that cannot holds nothing. */
  readonly checkable: (can: boolean) => void;
};

export type InputHoldPorts = {
  readonly now: () => number;
  /** Runs `run` after `ms`, and answers the function that cancels it. */
  readonly defer: (run: () => void, ms: number) => () => void;
};

/** Whether a read is too old for input at `now`. */
function isOld(currentAt: string | null, now: number): boolean {
  const at = currentAt === null ? Number.NaN : Date.parse(currentAt);
  return !(now - at <= holdAfterMs);
}

export function createInputHold({ now, defer }: InputHoldPorts): InputHold {
  const since = createFactStore<number | null>(null, Object.is);
  let copy: (() => Promise<string | null>) | null = null;
  let known: string | null = null;
  // Whether the store answered for the check that runs. The first answer
  // decides, and a later one only ends the hold.
  let decided = true;
  let can = true;
  let cancelLimit: () => void = () => {};

  const hold = (started: number | null): void => {
    cancelLimit();
    cancelLimit =
      started === null
        ? () => {}
        : defer(() => {
            hold(null);
          }, checkStaleAfterMs);
    decided = started === null;
    since.set(started);
  };
  const learn = (currentAt: string | null): void => {
    known = currentAt;
    const started = since.get();
    if (started === null) return;
    if (
      checkEnded(started, currentAt) ||
      (!decided && !isOld(currentAt, started))
    )
      hold(null);
    decided = true;
  };
  const read = async (): Promise<string | null> => {
    const asked = copy;
    if (asked === null) return null;
    const currentAt = await asked();
    if (copy === asked) learn(currentAt);
    return currentAt;
  };
  const start = (): void => {
    const started = now();
    if (!can || !isOld(known, started)) {
      hold(null);
      return;
    }
    hold(started);
    void read().catch(() => {
      // The hold then ends at its limit, and the engine reports the store.
    });
  };

  return {
    since: since.get,
    subscribe: since.subscribe,
    open: (next) => {
      copy = next;
      known = null;
      start();
    },
    close: () => {
      copy = null;
      hold(null);
    },
    restart: () => {
      if (copy !== null) start();
    },
    read,
    checkable: (next) => {
      can = next;
      if (!can) hold(null);
    },
  };
}

/** The hold of an editor outside an open workspace. */
export const freeInput: HeldInput = {
  since: () => null,
  subscribe: () => () => {},
};

/**
 * Whether one note takes no input because of the hold.
 *
 * A note that this device made and the server does not have cannot be behind.
 * The answer stands for the full hold, also when the server takes the note in
 * the meantime. `madeAt` is when this device made the note, or `null`.
 */
export function noteHold(
  hold: HeldInput,
  accepted: () => boolean,
  madeAt: number | null,
): () => boolean {
  let seen: number | null = null;
  let held = false;
  return () => {
    const since = hold.since();
    if (since !== seen) {
      seen = since;
      held =
        since !== null && accepted() && (madeAt === null || madeAt < since);
    }
    return held;
  };
}
