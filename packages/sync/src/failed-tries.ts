/**
 * What happens to a queued command that the server fails to process.
 *
 * One bad command must not stop the others, and a command that can never
 * succeed must reach the person. A failure of the connection or of the whole
 * server says nothing about a command, so only a failure that belongs to the
 * command counts, and the count lives in the row of the command.
 */
import type { Problem } from './queue.ts';

/** How often the server failed to process one command, and when it last did. */
export type FailedTries = { readonly count: number; readonly at: string };

/**
 * The wait after each failure, in milliseconds. A failure after the last wait
 * is the end, so a server fault of less than an hour parks nothing.
 */
const waitsMs = [15_000, 60_000, 300_000, 900_000, 2_700_000];

/** How many commands may fail in one pass. A server that is down fails all. */
const mostFailuresOfPass = 2;

/** The record of a command after one more failure. */
export function afterFailure(
  failed: FailedTries | undefined,
  now: number,
): FailedTries {
  return {
    count: (failed?.count ?? 0) + 1,
    at: new Date(now).toISOString(),
  };
}

/** Whether a command that failed can go again. */
export function isDue(failed: FailedTries | undefined, now: number): boolean {
  if (failed === undefined) return true;
  const elapsed = now - Date.parse(failed.at);
  // A clock that moved back must not hold a command for a long time.
  return !(elapsed >= 0 && elapsed < (waitsMs[failed.count - 1] ?? 0));
}

/** Whether a command had all its tries, so the person must decide. */
export function isSpent(failed: FailedTries): boolean {
  return failed.count > waitsMs.length;
}

/** Whether the server answered that it failed, and not the connection. */
export function isServerFailure(problem: Problem | null): problem is Problem {
  return problem !== null && problem.status >= 500;
}

/** The commands that failed in one pass, over both queues. */
export type PassFailures = {
  /** The mutations that this pass does not send again. */
  readonly tried: Set<string>;
  /**
   * Notes that the last try of one command failed. `count` records it, and it
   * runs only when the failure belongs to the command: at once for a 500, and
   * after the server accepted another command for each other failure of the
   * server. Answers whether the pass can go on with other commands.
   */
  failed(
    problem: Problem | null,
    count: () => Promise<void>,
  ): Promise<'held' | 'deferred'>;
  /** Notes that the server accepted a command, so it is not down. */
  accepted(): Promise<void>;
};

export function createPassFailures(): PassFailures {
  let failures = 0;
  let unproved: (() => Promise<void>)[] = [];
  return {
    tried: new Set(),
    async failed(problem, count) {
      if (!isServerFailure(problem)) return 'deferred';
      if (problem.status === 500) await count();
      else unproved.push(count);
      failures += 1;
      return failures < mostFailuresOfPass ? 'held' : 'deferred';
    },
    async accepted() {
      const proved = unproved;
      unproved = [];
      for (const count of proved) await count();
    },
  };
}
