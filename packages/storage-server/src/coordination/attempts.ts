import { OperationalError } from '@tidynotebook/core';
import type { CoordinationQuery } from './queries.ts';

/** The count of one key and the milliseconds left in its window. */
export type AttemptCount = {
  readonly current: number;
  readonly ttl: number;
};

export type AttemptCounters = {
  /** Counts one attempt against `key` and answers the state after it. */
  countAttempt(key: string, windowMs: number): Promise<AttemptCount>;
  /** Takes back one attempt whose work did not happen. */
  giveBackAttempt(key: string): Promise<void>;
  /** Answers the state of `key` without counting an attempt against it. */
  readAttempt(key: string, windowMs: number): Promise<AttemptCount>;
  /**
   * Counts one attempt against every key, or against none of them when one
   * key is at its maximum. A refused admission writes no row.
   */
  admitAttempts(
    limits: readonly { readonly key: string; readonly max: number }[],
    windowMs: number,
  ): Promise<{ readonly admitted: boolean; readonly ttl: number }>;
  /** Deletes the counters whose window started before `before`. */
  pruneAttempts(before: Date): Promise<number>;
};

/** The longest key that the counter table stores. */
export const maxAttemptKeyLength = 512;

/** Reads one count row of a counter function. */
function countOf(
  rows: readonly { current: number; ttl_ms: number }[],
): AttemptCount {
  const row = rows[0];
  return row === undefined
    ? { current: 0, ttl: 0 }
    : { current: row.current, ttl: row.ttl_ms };
}

/** Refuses a key that the table would refuse, before it reaches SQL. */
export function checkKey(key: string): void {
  if (key.length === 0 || key.length > maxAttemptKeyLength)
    throw new OperationalError(
      'unexpected',
      'Tidy Notebook: an attempt key has no usable length.',
    );
}

/** The attempt counters of the limited routes. */
export function attemptCounters(query: CoordinationQuery): AttemptCounters {
  return {
    async countAttempt(key, windowMs) {
      checkKey(key);
      const result = await query(
        'select current, ttl_ms from notesapp_count_attempt($1, $2) /* not null: current, ttl_ms */',
        [key, Math.max(1, Math.round(windowMs))],
      );
      return countOf(result.rows);
    },

    async giveBackAttempt(key) {
      checkKey(key);
      await query('select notesapp_give_back_attempt($1)', [key]);
    },

    async readAttempt(key, windowMs) {
      checkKey(key);
      const result = await query(
        'select current, ttl_ms from notesapp_read_attempt($1, $2) /* not null: current, ttl_ms */',
        [key, Math.max(1, Math.round(windowMs))],
      );
      return countOf(result.rows);
    },

    async admitAttempts(limits, windowMs) {
      for (const { key } of limits) checkKey(key);
      const result = await query(
        'select admitted, ttl_ms from notesapp_admit_attempts($1, $2, $3) /* not null: admitted, ttl_ms */',
        [
          limits.map(({ key }) => key),
          limits.map(({ max }) => max),
          Math.max(1, Math.round(windowMs)),
        ],
      );
      const row = result.rows[0];
      return row === undefined
        ? { admitted: false, ttl: 0 }
        : { admitted: row.admitted, ttl: row.ttl_ms };
    },

    async pruneAttempts(before) {
      const result = await query(
        'select notesapp_prune_attempts($1) as removed',
        [before.toISOString()],
      );
      return result.rows[0]?.removed ?? 0;
    },
  };
}
