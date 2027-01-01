/**
 * What happens to a queued command that the server fails to process.
 *
 * One bad command must not stop the others, and a command that can never
 * succeed must reach the person. A failure of the connection or of the whole
 * server says nothing about a command. Only a server that accepts another
 * command in the same pass proves that a failure belongs to the command. The
 * count lives in the row of the command.
 */
import type { Problem } from './queue.ts';

/** How often the server failed to process one command, and when it last did. */
export type FailedTries = {
  /** The place in the list of waits. */
  readonly count: number;
  readonly at: string;
  /** The failures that belong to the command. Only these use up the tries. */
  readonly proved?: number;
  /**
   * Whether nothing shows that the last failure belongs to the command: the
   * server accepted no other command in that pass, so it can be down.
   */
  readonly unproved?: true;
};

/** The wait after each failure, in milliseconds. */
const waitsMs = [15_000, 60_000, 300_000, 900_000, 2_700_000];

/** How many commands of one queue may fail in one pass. */
const mostFailuresOfQueue = 2;

/** One failure of a command, and whether it belongs to the command. */
export type Failure = { readonly status: number; readonly isProved: boolean };

/**
 * The record of a command after one more failure.
 *
 * Only a proved failure can use up the tries, so a server that fails every
 * write parks nothing. Without proof, a 500 makes the wait longer, and each
 * other answer lets the command wait a short time so that others can go.
 */
export function afterFailure(
  failed: FailedTries | undefined,
  { status, isProved }: Failure,
  now: number,
): FailedTries {
  const { count: before, proved = 0 } = failed ?? { count: 0 };
  const at = new Date(now).toISOString();
  const count =
    isProved || status === 500 ? Math.min(before + 1, waitsMs.length) : before;
  if (isProved) return { count, at, proved: proved + 1 };
  return { count, at, ...(proved > 0 && { proved }), unproved: true };
}

/**
 * Whether a command that failed can go again. A failure with no proof waits
 * only until the server `accepts` a command.
 */
export function isDue(
  failed: FailedTries | undefined,
  now: number,
  accepts = false,
): boolean {
  if (failed === undefined || (accepts && failed.unproved)) return true;
  return msUntilDue(failed, now) === 0;
}

/** How long a command that failed still waits: 0 when it can go again. */
export function msUntilDue(failed: FailedTries, now: number): number {
  const elapsed = now - Date.parse(failed.at);
  // A clock that moved back must not hold a command for a long time.
  if (!(elapsed >= 0)) return 0;
  const wait = waitsMs[Math.max(failed.count, 1) - 1] ?? 0;
  return Math.max(wait - elapsed, 0);
}

/** Whether a command had all its tries, so the person must decide. */
export function isSpent(failed: FailedTries): boolean {
  return (failed.proved ?? 0) > waitsMs.length;
}

/** Whether the server answered that it failed, and not the connection. */
export function isServerFailure(problem: Problem | null): problem is Problem {
  return problem !== null && problem.status >= 500;
}

/** The commands that failed in one pass, over both queues. */
export type PassFailures = {
  /** The mutations that this pass does not send again. */
  readonly tried: Set<string>;
  /** The names that the server refused for each new note in this pass. */
  readonly names: Map<string, readonly string[]>;
  /** Whether the server accepted a command in this pass. */
  accepts(): boolean;
  /**
   * Notes that the last try of one command failed. `record` writes that, and
   * it runs again with proof when the server accepts another command later in
   * the pass. Answers whether the queue can go on with other commands.
   */
  failed(
    problem: Problem | null,
    record: (failure: Failure) => Promise<void>,
  ): Promise<'held' | 'deferred'>;
  /** Notes that the server accepted a command, so it is not down. */
  accepted(): Promise<void>;
  /**
   * Starts the other queue. Answers whether failed commands ended this one,
   * and not the connection, so the commands of the other queue can go.
   */
  nextQueue(): boolean;
};

export function createPassFailures(): PassFailures {
  let failures = 0;
  let isAccepting = false;
  let unproved: (() => Promise<void>)[] = [];
  return {
    tried: new Set(),
    names: new Map(),
    accepts: () => isAccepting,
    async failed(problem, record) {
      if (!isServerFailure(problem)) return 'deferred';
      const { status } = problem;
      failures += 1;
      await record({ status, isProved: isAccepting });
      if (!isAccepting) unproved.push(() => record({ status, isProved: true }));
      return failures < mostFailuresOfQueue ? 'held' : 'deferred';
    },
    async accepted() {
      isAccepting = true;
      const proved = unproved;
      unproved = [];
      for (const record of proved) await record();
    },
    nextQueue() {
      const isFull = failures >= mostFailuresOfQueue;
      failures = 0;
      return isFull;
    },
  };
}
