import { OperationalError } from '@tidynotebook/core';
import type pg from 'pg';
import {
  databaseWorkloads,
  type ServerQueryLimits,
} from '../database-workloads.ts';
import {
  restoreQueryWorkload,
  setQueryWorkload,
  withSignalClient,
} from '../pool.ts';
import { operational } from '../workspace-store/errors.ts';
import { checkKey } from './attempts.ts';
import type { CoordinationQuery } from './queries.ts';

export type CoordinationLocks = {
  /**
   * Runs `run` when no other process runs the job of this name, and answers
   * whether it ran. A process that finds the job running skips this run.
   */
  runExclusive(
    job: string,
    run: () => Promise<void>,
    signal?: AbortSignal,
  ): Promise<boolean>;
  /**
   * Runs `run` while no other process runs work of the same `key`, and
   * waits for such work to end first. It answers what `run` answers, and
   * refuses with an unavailable error when the wait passes
   * `serialWaitTimeoutMs`.
   */
  runSerialized<T>(key: string, run: () => Promise<T>): Promise<T>;
  /**
   * Runs `run` while no other process registers the same address `key`, as
   * `runSerialized` does, on a small pool of its own and in a lock space of
   * its own.
   */
  runRegistrationSerialized<T>(key: string, run: () => Promise<T>): Promise<T>;
  /**
   * Claims the run of one daily job for one day in UTC, as `YYYY-MM-DD`, and
   * answers whether this call claimed it. One process of the installation
   * claims each day, and a day before the last claimed one claims nothing.
   */
  claimDailyRun(job: string, day: string): Promise<boolean>;
};

/** The lock key of one job, apart from every workspace and account lock. */
function jobLockName(job: string): string {
  return `notesapp:job:${job}`;
}

/** The lock key of one serialized work, apart from every other lock. */
function serialLockName(key: string): string {
  return `notesapp:serial:${key}`;
}

/** The first key of every registration lock. */
const registrationLockSpace = 'notesapp:address-registration';

/**
 * Runs `run` under one session advisory lock of a connection of `locks`. A
 * session lock, as a job takes, so the work may run calls of its own outside
 * this connection. The wait is bounded, and a process that dies frees the
 * lock with its connection.
 */
async function serializedOn<T>(
  locks: pg.Pool,
  lock: string,
  unlock: string,
  parameters: readonly string[],
  run: () => Promise<T>,
): Promise<T> {
  let client: pg.PoolClient;
  try {
    client = await locks.connect();
  } catch (error) {
    throw operational(error);
  }
  let failed = false;
  let previous: ServerQueryLimits | undefined;
  try {
    try {
      previous = await setQueryWorkload(client, 'importStart', false);
    } catch (error) {
      failed = true;
      throw operational(error);
    }
    try {
      await client.query(lock, [...parameters]);
    } catch (error) {
      failed = true;
      const failure = operational(error);
      throw failure.kind === 'timeout'
        ? new CoordinationLockTimeoutError(failure)
        : failure;
    }
    try {
      return await run();
    } finally {
      try {
        await client.query(unlock, [...parameters]);
      } catch {
        // Closing the session releases the lock without changing the result of the work.
        failed = true;
      }
    }
  } finally {
    if (!failed)
      await restoreQueryWorkload(client, previous, false).catch(() => {
        failed = true;
      });
    client.release(failed);
  }
}

async function withJobLock<T>(
  pool: pg.Pool,
  key: string,
  run: () => Promise<T>,
  signal?: AbortSignal,
): Promise<T | undefined> {
  return withSignalClient(
    pool,
    async (client) => {
      const taken = await client.query(
        'select pg_try_advisory_lock(hashtext($1)::bigint) as taken',
        [key],
      );
      if (taken.rows[0]?.taken !== true) return;
      // A failed run closes the session, and that frees the lock. An unlock
      // here could fail too and hide the failure of the run.
      const result = await run();
      if (!signal?.aborted)
        await client.query('select pg_advisory_unlock(hashtext($1)::bigint)', [
          key,
        ]);
      return result;
    },
    signal,
  );
}

/** How long a serialized work waits for the work before it. */
export const serialWaitTimeoutMs = databaseWorkloads.importStart.lockTimeoutMs;

export class CoordinationLockTimeoutError extends OperationalError {
  constructor(cause: OperationalError) {
    super(
      'timeout',
      'Tidy Notebook: the previous operation still holds the lock.',
      { cause },
    );
  }
}

/** The pools whose sessions hold the locks. */
export type LockPools = {
  readonly jobs: pg.Pool;
  readonly imports: pg.Pool;
  readonly registrations: pg.Pool;
};

/** The work that one process of the installation does at a time. */
export function coordinationLocks(
  pools: LockPools,
  query: CoordinationQuery,
): CoordinationLocks {
  return {
    async claimDailyRun(job, day) {
      const result = await query(
        'select notesapp_claim_daily_run($1, $2::date) as claimed',
        [job, day],
      );
      return result.rows[0]?.claimed ?? false;
    },

    async runExclusive(job, run, signal) {
      return (
        (await withJobLock(
          pools.jobs,
          jobLockName(job),
          async () => {
            await run();
            return true;
          },
          signal,
        )) ?? false
      );
    },

    async runSerialized(key, run) {
      checkKey(key);
      return serializedOn(
        pools.imports,
        'select pg_advisory_lock(hashtext($1)::bigint)',
        'select pg_advisory_unlock(hashtext($1)::bigint)',
        [serialLockName(key)],
        run,
      );
    },

    async runRegistrationSerialized(key, run) {
      checkKey(key);
      // A pool of its own, so sign-ups that wait for one address never take
      // the connections of an import start. The two-key form keeps these
      // locks apart from every single-key lock of the database.
      return serializedOn(
        pools.registrations,
        'select pg_advisory_lock(hashtext($1), hashtext($2))',
        'select pg_advisory_unlock(hashtext($1), hashtext($2))',
        [registrationLockSpace, key],
        run,
      );
    },
  };
}
