/**
 * What every server process of one installation shares besides the data: the
 * attempt counters of the limited routes, the right to run one maintenance job,
 * the reservations of the open notice streams, the archive jobs that run, the
 * messages of the mail quota, and the counts of each month.
 *
 * PostgreSQL already holds every other shared fact of the product, so it
 * holds these too. The counters live in `attempt_counters` and change through
 * `notesapp_count_attempt`, one statement that two processes cannot split,
 * or through `notesapp_admit_attempts`, which locks its keys in one order. A
 * job runs under a session advisory lock that one process takes and the other
 * cannot, so one run happens once.
 */
import type { MonthlyUsageStore } from '@tidynotebook/core';
import {
  archiveDeletes,
  type ArchiveDeletes,
} from './coordination/archive-deletes.ts';
import { archiveJobs, type ArchiveJobs } from './coordination/archive-jobs.ts';
import {
  archiveMultipartQueue,
  type ArchiveMultipartQueue,
} from './coordination/archive-multipart.ts';
import {
  attemptCounters,
  type AttemptCounters,
} from './coordination/attempts.ts';
import {
  coordinationLocks,
  type CoordinationLocks,
} from './coordination/locks.ts';
import { mailCounter, type MailCounter } from './coordination/mail-count.ts';
import { monthlyUsage } from './coordination/monthly-usage.ts';
import { coordinationQueries } from './coordination/queries.ts';
import {
  streamReservations,
  type StreamReservations,
} from './coordination/streams.ts';
import { openPool, poolSizes, servingPool } from './pool.ts';
import { defaultConnectionTimeoutMs } from './workspace-store/index.ts';

/**
 * The shared state of the server processes of one installation.
 *
 * It is the store of the monthly counts as well: each process adds the sums
 * of its memory to the one monthly table, and a check reads the totals that
 * every process wrote.
 */
export type CoordinationHandle = MonthlyUsageStore &
  AttemptCounters &
  CoordinationLocks &
  MailCounter &
  StreamReservations &
  ArchiveJobs &
  ArchiveDeletes & {
    readonly archiveMultipart: ArchiveMultipartQueue;
    /** Closes every pooled connection. */
    close(): Promise<void>;
  };

/** Opens the shared state of one installation over the runtime role. */
export function openCoordination(
  databaseUrl: string,
  options: {
    readonly poolSize?: number;
    /** Read at each run, because an operator can switch it off. */
    readonly archiveInactivityCleanup?: () => boolean;
  } = {},
): CoordinationHandle {
  const pool = openPool({
    connectionString: databaseUrl,
    poolName: 'coordination',
    ...servingPool(options.poolSize ?? poolSizes.coordination),
    connectionTimeoutMillis: defaultConnectionTimeoutMs,
  });
  const importLocks = openPool({
    connectionString: databaseUrl,
    poolName: 'importLocks',
    max: options.poolSize ?? poolSizes.importLocks,
    connectionTimeoutMillis: defaultConnectionTimeoutMs,
    idleTimeoutMillis: 1000,
  });
  const registrationLocks = openPool({
    connectionString: databaseUrl,
    max: options.poolSize ?? poolSizes.registrationLocks,
    connectionTimeoutMillis: defaultConnectionTimeoutMs,
    idleTimeoutMillis: 1000,
  });
  const query = coordinationQueries(pool);

  return {
    archiveMultipart: archiveMultipartQueue(query),
    ...attemptCounters(query),
    ...coordinationLocks(
      { jobs: pool, imports: importLocks, registrations: registrationLocks },
      query,
    ),
    ...mailCounter(query),
    ...streamReservations(query),
    ...archiveJobs(pool, query),
    ...archiveDeletes(
      pool,
      query,
      options.archiveInactivityCleanup ?? (() => false),
    ),
    ...monthlyUsage(pool, query),

    async close() {
      await Promise.all([
        pool.end(),
        importLocks.end(),
        registrationLocks.end(),
      ]);
    },
  };
}
