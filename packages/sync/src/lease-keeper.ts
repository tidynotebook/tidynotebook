/**
 * The keeper of the sender lease of one tab.
 *
 * The lease names the one tab that sends and reads for the browser profile.
 * An engine that took and released the lease itself released it for its
 * siblings when it stopped, and a quiet engine let it expire. The keeper
 * takes the lease, renews it on its own timer, and gives it back only when
 * the tab stops, so traffic and the stop of one engine change nothing. An
 * engine reads the keeper through its gate.
 *
 * A page that ends often has no time to give the lease back. Where the browser
 * can state that the page of an owner ended, another tab takes its lease after
 * a short wait. A page that the browser only paused stays open, so its lease
 * lasts until its end time, and the page sends nothing after that time.
 *
 * What the browser states about pages is only a help. When it fails or is
 * late, the page counts as open, and the lease moves at its end time.
 *
 * The timer is injected, so a test drives the clock and the ticks itself.
 */
import type { LeaseGate } from './engine.ts';
import { releaseWorkerLease, type LeaseStore } from './lease.ts';
import type { LeaseState } from './local-port.ts';

/** Runs `run` after `ms`, and answers the function that cancels it. */
export type Schedule = (ms: number, run: () => void) => () => void;

/** The default schedule, on the timers of the runtime. */
export const timerSchedule: Schedule = (ms, run) => {
  const timer = setTimeout(run, ms);
  return () => {
    clearTimeout(timer);
  };
};

/**
 * How long the page of an owner must be gone before another tab takes its
 * lease. A reload ends a page too, and the same tab comes back.
 */
export const goneOwnerWaitMs = 2_000;

/** How long a tab that said goodbye gets to give its lease back. */
const goodbyeWaitMs = 250;

/** How long the browser gets to state whether a page is open. */
const openPageLimitMs = 1_000;

/** How long one read of the store and one complete check of the lease get. */
const checkLimitMs = 5_000;

/**
 * How soon a check that got no answer runs again. A page that wakes after a
 * pause can hear the end of its limit before an answer that was ready.
 */
const noAnswerWaitMs = 1_000;

/** The result of one check of the lease. */
type Check = {
  readonly taken: boolean;
  /** The lease of a page that is gone, which the next check can take. */
  readonly gone: LeaseState | null;
};

/** The lease of one tab, kept alive while the tab runs. */
export type LeaseKeeper = {
  /** Starts taking and renewing the lease. */
  readonly start: () => void;
  /** Whether this tab holds the lease at the last check. */
  readonly held: () => boolean;
  /** The gate that each engine of the tab reads. Its release does nothing. */
  readonly gate: LeaseGate;
  /** Hears each change of `held`. Answers the function that stops it. */
  readonly onChange: (listener: (held: boolean) => void) => () => void;
  /** Asks for the lease soon, because a tab said that it closes. */
  readonly look: () => void;
  /** Stops the renewal and gives the lease back when the tab holds it. */
  readonly stop: () => Promise<void>;
};

/** Builds the keeper of one tab. */
export function createLeaseKeeper(
  local: LeaseStore,
  options: {
    readonly ownerId: string;
    /** How long one taken lease lasts, in milliseconds. */
    readonly ttlMs: number;
    readonly clock?: () => number;
    readonly schedule?: Schedule;
    /**
     * Whether the page of one owner is open, or `undefined` where the browser
     * cannot tell.
     */
    readonly isOpen: ((ownerId: string) => Promise<boolean>) | undefined;
  },
): LeaseKeeper {
  const { ownerId, isOpen } = options;
  const clock = options.clock ?? Date.now;
  const schedule = options.schedule ?? timerSchedule;
  // A renewal at a third of the life leaves two more tries before it ends.
  const everyMs = Math.max(1, Math.floor(options.ttlMs / 3));
  const listeners = new Set<(held: boolean) => void>();
  let held = false;
  /** Whether the browser can tell the other tabs that this page ended. */
  let provable = false;
  /** The lease of a page that was gone at the last check. */
  let abandoned: LeaseState | null = null;
  let running = false;
  let cancel: (() => void) | null = null;
  /** The check that runs now. A caller that comes meanwhile waits for it. */
  let ticking: Promise<void> | null = null;
  let stopping: Promise<void> = Promise.resolve();
  // The first check of a start. Until it ends, `held` only states that the
  // tab did not ask yet, and not that another tab holds the lease.
  let checked: Promise<void> = Promise.resolve();

  const set = (next: boolean): void => {
    if (next === held) return;
    held = next;
    for (const listener of [...listeners])
      try {
        listener(held);
      } catch (error: unknown) {
        // The page reports it, and the lease goes on.
        schedule(0, () => {
          throw error;
        });
      }
  };

  /** The answer of `work`, or `fallback` when it fails or is late. */
  const within = <T>(ms: number, work: Promise<T>, fallback: T): Promise<T> =>
    new Promise((resolve) => {
      const stopTimer = schedule(ms, () => resolve(fallback));
      const end = (answer: T): void => {
        stopTimer();
        resolve(answer);
      };
      work.then(end, () => end(fallback));
    });

  /** The lease of another owner whose page ended, or `null`. */
  const leaseOfGonePage = async (): Promise<LeaseState | null> => {
    if (isOpen === undefined) return null;
    const lease = await local.readLeaseState();
    if (lease === null || !lease.provable) return null;
    return (await within(openPageLimitMs, isOpen(lease.ownerId), true))
      ? null
      : lease;
  };

  const take = (from?: LeaseState): Promise<boolean> =>
    local.acquireLease(ownerId, clock() + options.ttlMs, { provable, from });

  /**
   * Whether the stored lease still names this tab and did not end.
   *
   * The timers of a page that the browser paused did not run, so another tab
   * can have the lease by now. An end time that this page remembers cannot
   * tell: a clock that jumped forward and back puts it in the future again.
   */
  const isStillOwner = async (): Promise<boolean> => {
    const lease = await within(checkLimitMs, local.readLeaseState(), null);
    return lease?.ownerId === ownerId && lease.expiresAt > clock();
  };

  /**
   * Takes the lease, also from a page that was gone at the last check too.
   *
   * It answers what it found and decides nothing, because its answer can come
   * after a newer check decided.
   */
  const check = async (before: LeaseState | null): Promise<Check> => {
    if (isOpen !== undefined)
      provable ||= await within(openPageLimitMs, isOpen(ownerId), false);
    if (await take()) return { taken: true, gone: null };
    const gone = await leaseOfGonePage();
    if (
      gone !== null &&
      gone.ownerId === before?.ownerId &&
      gone.expiresAt === before.expiresAt
    )
      return { taken: await take(gone), gone: null };
    return { taken: false, gone };
  };

  /** Stops the sending without a proof of the lease, and asks again soon. */
  const doubt = (): void => {
    abandoned = null;
    tickAfter(noAnswerWaitMs);
    set(false);
  };

  const tick = (): Promise<void> => {
    if (!running) return Promise.resolve();
    ticking ??= within(checkLimitMs, check(abandoned), null).then((found) => {
      ticking = null;
      if (!running) return;
      if (found === null) {
        doubt();
        return;
      }
      abandoned = found.gone;
      tickAfter(found.gone === null ? everyMs : goneOwnerWaitMs);
      set(found.taken);
    });
    return ticking;
  };

  const tickAfter = (ms: number): void => {
    cancel?.();
    cancel = schedule(ms, () => void tick());
  };

  return {
    start: () => {
      if (running) return;
      running = true;
      // A release that still runs would remove the lease of this start.
      checked = stopping.then(tick);
    },
    held: () => held,
    gate: {
      // An engine that starts with the tab asks before the store answered
      // the first take. The gate waits for that answer, so the engine never
      // reads that another tab sends when no other tab is open.
      hold: async () => {
        await checked;
        if (!held) return false;
        if (!(await isStillOwner())) {
          await tick();
          // That check can have begun before the browser paused this page. The
          // engine rests after a refusal, and only a change of `held` wakes it.
          if (!(await isStillOwner()) && running && held) doubt();
        }
        return running && held;
      },
      release: () => Promise.resolve(),
    },
    onChange: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    look: () => {
      if (running && abandoned === null) tickAfter(goodbyeWaitMs);
    },
    stop: () => {
      running = false;
      abandoned = null;
      cancel?.();
      cancel = null;
      const last = ticking;
      stopping = stopping.then(async () => {
        await last;
        set(false);
        // The last check can have taken the lease after this stop began.
        await within(
          checkLimitMs,
          releaseWorkerLease(local, ownerId),
          undefined,
        );
      });
      return stopping;
    },
  };
}
