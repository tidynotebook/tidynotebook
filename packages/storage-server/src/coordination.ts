/**
 * What every server process of one installation shares besides the data
 * (record 0121): the attempt counters of the limited routes, the right to
 * run one maintenance job, the reservations of the open notice streams
 * (record 0129), the archive jobs that run (record 0170), and the counts of
 * each month (record 0193).
 *
 * PostgreSQL already holds every other shared fact of the product, so it
 * holds these too. The counters live in `attempt_counters` and change through
 * `notesapp_count_attempt`, one statement that two processes cannot split,
 * or through `notesapp_admit_attempts`, which locks its keys in one order. A
 * job runs under a session advisory lock that one process takes and the other
 * cannot, so one run happens once.
 */
import { randomUUID } from 'node:crypto';
import {
  actionsForRole,
  monthFirstDay,
  OperationalError,
  workspaceRoles,
  type ArchiveJobFence,
  type MonthlyUsageStore,
} from '@tidynotebook/core';
import pg from 'pg';
import { assertArchiveJobFence } from './archive-job-fence.ts';
import type {
  ArchiveDelete,
  ArchiveIntakeCandidate,
} from './object-store/cleanup.ts';
import { importIntakeFromKey } from './object-store/keys.ts';
import type { MultipartCursor, MultipartSession } from './object-store/port.ts';
import {
  databaseWorkloads,
  type ServerQueryLimits,
} from './database-workloads.ts';
import {
  openPool,
  poolSizes,
  restoreQueryWorkload,
  servingPool,
  setQueryDeadline,
  withSignalClient,
  setQueryWorkload,
} from './pool.ts';
import { storedUsageOf, usageArrays, usageSubjectOf } from './usage-rows.ts';
import { operational } from './workspace-store/errors.ts';
import { defaultConnectionTimeoutMs } from './workspace-store/index.ts';

const archiveWriteRoles = workspaceRoles.filter((role) =>
  actionsForRole(role).includes('write'),
);

export type ArchiveCleanupDeadline = {
  readonly signal: AbortSignal;
  readonly expiresAt: number;
  readonly claim?: ArchiveDeleteClaim;
};

type MultipartScan = {
  readonly scope: string;
  readonly version: string;
  readonly keyMarker: string | null;
  readonly uploadIdMarker: string | null;
  readonly clientOrder: boolean;
};

export type ArchiveMultipartQueue = {
  read(
    key: string,
    deadline: ArchiveCleanupDeadline,
  ): Promise<readonly (MultipartSession & { readonly ready: boolean })[]>;
  defer(
    session: MultipartSession,
    delayMs: number,
    deadline: ArchiveCleanupDeadline,
  ): Promise<void>;
  due(
    workspaceId: string | undefined,
    deadline: ArchiveCleanupDeadline,
  ): Promise<readonly MultipartSession[]>;
  recordAttempt(
    session: MultipartSession,
    deadline: ArchiveCleanupDeadline,
  ): Promise<void>;
  finish(
    session: MultipartSession,
    deadline: ArchiveCleanupDeadline,
  ): Promise<void>;
  nextScan(
    workspaceId: string | undefined,
    deadline: ArchiveCleanupDeadline,
  ): Promise<MultipartScan | undefined>;
  savePage(
    scan: MultipartScan,
    sessions: readonly MultipartSession[],
    next: MultipartCursor | null,
    delayMs: number,
    deadline: ArchiveCleanupDeadline,
  ): Promise<void>;
};

export type ArchiveDeleteClaim = {
  readonly key: string;
  readonly owner: string;
  readonly signal: AbortSignal;
  readonly assertHeld: () => void;
};

const archiveDeleteLeaseMs = 60_000;
const archiveDeleteRenewMs = 10_000;
const archiveJobReleaseBudgetMs = 5_000;

/** The count of one key and the milliseconds left in its window. */
export type AttemptCount = {
  readonly current: number;
  readonly ttl: number;
};

/**
 * The shared state of the server processes of one installation.
 *
 * It is the store of the monthly counts as well: each process adds the sums
 * of its memory to the one monthly table, and a check reads the totals that
 * every process wrote (record 0193).
 */
export type CoordinationHandle = MonthlyUsageStore & {
  readonly archiveMultipart: ArchiveMultipartQueue;
  /** Counts one attempt against `key` and answers the state after it. */
  countAttempt(key: string, windowMs: number): Promise<AttemptCount>;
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
  /**
   * Replaces the tab's reservation, or reserves a new stream if the account
   * holds fewer than `limit` live streams across all processes.
   */
  reserveStream(
    id: string,
    accountId: string,
    tabId: string | null,
    ttlMs: number,
    limit: number,
  ): Promise<boolean>;
  /** Moves the expiry of a reservation, and answers false when it is gone. */
  renewStream(id: string, ttlMs: number): Promise<boolean>;
  /** Ends a reservation. Ending one that is gone does nothing. */
  releaseStream(id: string): Promise<void>;
  /** Deletes the reservations that expired, and answers how many. */
  pruneStreams(): Promise<number>;
  /**
   * Reserves one archive job of an account, and answers `reserved`, or the
   * limit that refused it: `account` or `installation` (record 0170).
   *
   * @param diskBytes the most bytes that the job may write to the storage
   *   volume. A reserved job answers the sum of this value over every other
   *   live job, read under the lock of the reservation (migration 0029).
   */
  reserveArchiveJob(
    id: string,
    accountId: string,
    ttlMs: number,
    limits: { readonly account: number; readonly installation: number },
    diskBytes: number,
  ): Promise<ArchiveJobReservation>;
  /** Moves the expiry of a job, and answers false if the generation is gone. */
  renewArchiveJob(id: string, ttlMs: number): Promise<boolean>;
  /** Ends a job. Ending one that is gone does nothing. */
  releaseArchiveJob(id: string): Promise<void>;
  /** Holds the matching reservation while the caller changes archive storage. */
  withArchiveJobFence(
    fence: ArchiveJobFence,
    accountId: string,
    run: (connection: {
      readonly signal: AbortSignal;
      readonly renew: (ttlMs: number) => Promise<boolean>;
      readonly finishDelete: (entry: ArchiveDelete) => Promise<void>;
    }) => Promise<void>,
  ): Promise<void>;
  dueArchiveDeletes(
    now: Date,
    workspaceId?: string,
    deadline?: ArchiveCleanupDeadline,
  ): Promise<readonly ArchiveDelete[]>;
  withArchiveDeleteClaim(
    key: string,
    signal: AbortSignal,
    run: (claim: ArchiveDeleteClaim) => Promise<boolean>,
  ): Promise<boolean>;
  readArchiveDeleteSession(
    deadline: ArchiveCleanupDeadline & { readonly claim: ArchiveDeleteClaim },
  ): Promise<string | null>;
  waitForArchiveDeletes(): Promise<void>;
  queueExpiredArchiveIntakes(
    intakes: readonly ArchiveIntakeCandidate[],
    now: Date,
    inactiveBefore: Date,
    deadline?: ArchiveCleanupDeadline,
  ): Promise<readonly string[]>;
  queueOrphanedArchiveIntake(
    accountId: string,
    workspaceId: string,
    importId: string,
    generation: string,
    sessionId: string | null,
  ): Promise<boolean>;
  finishArchiveDelete(
    entry: ArchiveDelete,
    deadline?: ArchiveCleanupDeadline,
  ): Promise<void>;
  retryArchiveDelete(
    entry: ArchiveDelete,
    now: Date,
    deadline?: ArchiveCleanupDeadline,
  ): Promise<void>;
  claimArchiveRetirementDelete(
    entry: ArchiveDelete,
    now: Date,
    deadline?: ArchiveCleanupDeadline,
  ): Promise<boolean>;
  preserveArchiveIntake(
    entry: ArchiveDelete,
    latestPart: Date,
    deadline?: ArchiveCleanupDeadline,
  ): Promise<boolean>;
  /** Closes every pooled connection. */
  close(): Promise<void>;
};

/**
 * The answer of one reservation of an archive job.
 *
 * A reserved job carries `otherDiskBytes`, the disk that every other live job
 * may still write, so an import counts it before it takes a body.
 */
export type ArchiveJobReservation =
  | { readonly state: 'reserved'; readonly otherDiskBytes: number }
  | { readonly state: 'account' | 'installation' };

/** Reads one row of `notesapp_reserve_archive_job`. */
export function archiveReservation(row: {
  readonly state?: unknown;
  readonly other_disk_bytes?: unknown;
}): ArchiveJobReservation {
  const { state } = row;
  if (state === 'account' || state === 'installation') return { state };
  // PostgreSQL sends a bigint as a decimal string.
  const bytes =
    typeof row.other_disk_bytes === 'string' &&
    /^\d+$/.test(row.other_disk_bytes)
      ? Number(row.other_disk_bytes)
      : Number.NaN;
  if (state === 'reserved' && Number.isSafeInteger(bytes))
    return { state, otherDiskBytes: bytes };
  throw new OperationalError(
    'unexpected',
    'Tidy Notebook: the archive job reservation answered an unknown state.',
  );
}

/** The longest key that the counter table stores. */
export const maxAttemptKeyLength = 512;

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

async function renewArchiveReservation(
  client: pg.Pool | pg.PoolClient,
  id: string,
  ttlMs: number,
): Promise<boolean> {
  const result = await client.query<{ renewed: boolean }>(
    'select notesapp_renew_archive_job($1, $2) as renewed',
    [id, Math.max(1, Math.round(ttlMs))],
  );
  return result.rows[0]?.renewed === true;
}

async function finishArchiveDeleteOn(
  client: pg.Pool | pg.PoolClient,
  { key, action }: ArchiveDelete,
): Promise<void> {
  await client.query('select notesapp_finish_archive_import_delete($1, $2)', [
    key,
    action,
  ]);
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
      const taken = await client.query<{ taken: boolean }>(
        'select pg_try_advisory_lock(hashtext($1)::bigint) as taken',
        [key],
      );
      if (taken.rows[0]?.taken !== true) return;
      try {
        return await run();
      } finally {
        if (!signal?.aborted)
          await client.query(
            'select pg_advisory_unlock(hashtext($1)::bigint)',
            [key],
          );
      }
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

/** Reads one count row of a counter function. */
function countOf(
  rows: readonly { current: number; ttl_ms: number }[],
): AttemptCount {
  const row = rows[0];
  return row === undefined
    ? { current: 0, ttl: 0 }
    : { current: row.current, ttl: row.ttl_ms };
}

/** Opens the shared state of one installation over the runtime role. */
export function openCoordination(
  databaseUrl: string,
  options: {
    readonly poolSize?: number;
    /** Read at each run, because an operator can switch it off. */
    readonly archiveInactivityCleanup?: () => boolean;
  } = {},
): CoordinationHandle {
  const archiveInactivityCleanup =
    options.archiveInactivityCleanup ?? (() => false);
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
  const archiveDeletes = new Set<Promise<boolean>>();

  async function query<Row extends pg.QueryResultRow>(
    text: string,
    values?: unknown[],
    deadline?: ArchiveCleanupDeadline,
  ): Promise<pg.QueryResult<Row>> {
    try {
      if (!deadline) return await pool.query<Row>(text, values);
      return await withSignalClient(
        pool,
        async (client) => {
          await client.query('begin');
          await setQueryDeadline(client, deadline.expiresAt);
          deadline.signal.throwIfAborted();
          if (deadline.claim) {
            const { rows } = await client.query<{ held: boolean }>(
              'select public.notesapp_hold_archive_delete_claim($1, $2) as held',
              [deadline.claim.key, deadline.claim.owner],
            );
            if (rows[0]?.held !== true) throw lostArchiveDeleteClaim();
          }
          deadline.signal.throwIfAborted();
          const result = await client.query<Row>(text, values);
          await client.query('commit');
          return result;
        },
        deadline.signal,
      );
    } catch (error) {
      throw operational(error);
    }
  }

  function lostArchiveDeleteClaim(): OperationalError {
    return new OperationalError(
      'unavailable',
      'The archive cleanup claim expired.',
    );
  }

  async function runArchiveDelete(
    key: string,
    signal: AbortSignal,
    run: (claim: ArchiveDeleteClaim) => Promise<boolean>,
  ): Promise<boolean> {
    const owner = randomUUID();
    const values = [key, owner, archiveDeleteLeaseMs];
    const started = performance.now();
    const acquired = await withSignalClient(
      pool,
      (client) =>
        client.query<{ held: boolean }>(
          'select public.notesapp_acquire_archive_delete_claim($1, $2, $3) as held',
          values,
        ),
      signal,
    );
    if (acquired.rows[0]?.held !== true) return false;

    const stopped = new AbortController();
    const lost = new AbortController();
    const renewSignal = AbortSignal.any([stopped.signal, lost.signal]);
    const claimSignal = AbortSignal.any([signal, lost.signal]);
    const expire = () => lost.abort(lostArchiveDeleteClaim());
    let confirmedUntil = started + archiveDeleteLeaseMs;
    const claim: ArchiveDeleteClaim = {
      key,
      owner,
      signal: claimSignal,
      assertHeld: () => {
        if (performance.now() >= confirmedUntil) expire();
        claimSignal.throwIfAborted();
      },
    };
    let expiry: NodeJS.Timeout | undefined;
    const armExpiry = (requestedAt: number) => {
      clearTimeout(expiry);
      confirmedUntil = requestedAt + archiveDeleteLeaseMs;
      const remaining = confirmedUntil - performance.now();
      if (remaining <= 0) expire();
      else expiry = setTimeout(expire, Math.ceil(remaining)).unref();
    };
    armExpiry(started);
    // Keep renewing after the request stops waiting, until storage settles.
    let renewing: Promise<void> | undefined;
    const renew = async () => {
      const renewalStarted = performance.now();
      try {
        const result = await withSignalClient(
          pool,
          (client) =>
            client.query<{ held: boolean }>(
              'select public.notesapp_renew_archive_delete_claim($1, $2, $3) as held',
              values,
            ),
          renewSignal,
        );
        if (renewSignal.aborted) return;
        if (result.rows[0]?.held !== true) expire();
        else armExpiry(renewalStarted);
      } catch {
        // The last confirmed expiry still bounds the claim.
      }
    };
    const heartbeat = setInterval(() => {
      if (!renewSignal.aborted && !renewing)
        renewing = renew().finally(() => {
          renewing = undefined;
        });
    }, archiveDeleteRenewMs).unref();
    try {
      claim.assertHeld();
      return await run(claim);
    } finally {
      stopped.abort();
      clearTimeout(expiry);
      clearInterval(heartbeat);
      await renewing;
      await query(
        'select public.notesapp_release_archive_delete_claim($1, $2)',
        [key, owner],
      ).catch(() => undefined);
    }
  }

  /** Refuses a key that the table would refuse, before it reaches SQL. */
  const checkKey = (key: string): void => {
    if (key.length === 0 || key.length > maxAttemptKeyLength)
      throw new OperationalError(
        'unexpected',
        'Tidy Notebook: an attempt key has no usable length.',
      );
  };

  return {
    archiveMultipart: {
      async read(key, deadline) {
        const { rows } = await query<MultipartSession & { ready: boolean }>(
          `select object_key as key, session_id as "sessionId", not_before <= clock_timestamp() as ready
           from archive_multipart_retries where object_key = $1 order by not_before limit 32`,
          [key],
          deadline,
        );
        return rows;
      },
      async defer({ key, sessionId }, delayMs, deadline) {
        const intake = importIntakeFromKey(key);
        if (intake === null) return;
        await query(
          'select public.notesapp_defer_archive_multipart($1, $2, $3, $4)',
          [key, sessionId, intake.workspaceId, delayMs],
          deadline,
        );
      },
      async due(workspaceId, deadline) {
        const { rows } = await query<MultipartSession>(
          `select object_key as key, session_id as "sessionId" from archive_multipart_retries
           where not_before <= clock_timestamp() and ($1::uuid is null or workspace_id = $1)
           order by last_attempt_at nulls first, not_before, object_key, session_id limit 32`,
          [workspaceId ?? null],
          deadline,
        );
        return rows;
      },
      async recordAttempt({ key, sessionId }, deadline) {
        await query(
          'select public.notesapp_attempt_archive_multipart($1, $2)',
          [key, sessionId],
          deadline,
        );
      },
      async finish({ key, sessionId }, deadline) {
        const intake = importIntakeFromKey(key);
        if (intake === null) return;
        await query(
          'select public.notesapp_finish_archive_multipart($1, $2, $3, $4, $5)',
          [
            key,
            sessionId,
            intake.workspaceId,
            intake.accountId,
            intake.importId,
          ],
          deadline,
        );
      },
      async nextScan(workspaceId, deadline) {
        const { rows } = await query<MultipartScan>(
          `select scope, version::text, key_marker as "keyMarker", upload_id_marker as "uploadIdMarker", client_order as "clientOrder"
           from archive_multipart_scans where ready_at <= clock_timestamp() and ($1::text is null or scope = $1)
           order by ready_at, scope limit 1`,
          [workspaceId ?? null],
          deadline,
        );
        return rows[0];
      },
      async savePage(scan, sessions, next, delayMs, deadline) {
        const candidates = sessions.flatMap((session) => {
          const intake = importIntakeFromKey(session.key);
          return intake &&
            (scan.scope === 'all' || scan.scope === intake.workspaceId)
            ? [{ ...session, ...intake }]
            : [];
        });
        await query(
          'select public.notesapp_save_archive_multipart_page($1, $2, $3, $4, $5, $6, $7)',
          [
            scan.scope,
            scan.version,
            next?.keyMarker ?? null,
            next?.uploadIdMarker ?? null,
            next?.clientOrder === true,
            JSON.stringify(candidates),
            delayMs,
          ],
          deadline,
        );
      },
    },
    async countAttempt(key, windowMs) {
      checkKey(key);
      const result = await query<{ current: number; ttl_ms: number }>(
        'select current, ttl_ms from notesapp_count_attempt($1, $2)',
        [key, Math.max(1, Math.round(windowMs))],
      );
      return countOf(result.rows);
    },

    async readAttempt(key, windowMs) {
      checkKey(key);
      const result = await query<{ current: number; ttl_ms: number }>(
        'select current, ttl_ms from notesapp_read_attempt($1, $2)',
        [key, Math.max(1, Math.round(windowMs))],
      );
      return countOf(result.rows);
    },

    async admitAttempts(limits, windowMs) {
      for (const { key } of limits) checkKey(key);
      const result = await query<{ admitted: boolean; ttl_ms: number }>(
        'select admitted, ttl_ms from notesapp_admit_attempts($1, $2, $3)',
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
      const result = await query<{ removed: number }>(
        'select notesapp_prune_attempts($1) as removed',
        [before.toISOString()],
      );
      return result.rows[0]?.removed ?? 0;
    },

    async claimDailyRun(job, day) {
      const result = await query<{ claimed: boolean }>(
        'select notesapp_claim_daily_run($1, $2::date) as claimed',
        [job, day],
      );
      return result.rows[0]?.claimed ?? false;
    },

    async runExclusive(job, run, signal) {
      return (
        (await withJobLock(
          pool,
          jobLockName(job),
          async () => {
            await run();
            return true;
          },
          signal,
        )) ?? false
      );
    },

    withArchiveDeleteClaim(key, signal, run) {
      const work = runArchiveDelete(key, signal, run);
      archiveDeletes.add(work);
      return work.finally(() => {
        archiveDeletes.delete(work);
      });
    },

    async readArchiveDeleteSession(deadline) {
      const { rows } = await query<{ sessionId: string | null }>(
        'select public.notesapp_archive_delete_session($1) as "sessionId"',
        [deadline.claim.key],
        deadline,
      );
      return rows[0]?.sessionId ?? null;
    },

    async waitForArchiveDeletes() {
      await Promise.allSettled(archiveDeletes);
    },

    async runSerialized(key, run) {
      checkKey(key);
      return serializedOn(
        importLocks,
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
        registrationLocks,
        'select pg_advisory_lock(hashtext($1), hashtext($2))',
        'select pg_advisory_unlock(hashtext($1), hashtext($2))',
        [registrationLockSpace, key],
        run,
      );
    },

    async reserveStream(id, accountId, tabId, ttlMs, limit) {
      const result = await query<{ reserved: boolean }>(
        'select notesapp_reserve_stream($1, $2, $3, $4, $5) as reserved',
        [id, accountId, tabId, Math.max(1, Math.round(ttlMs)), limit],
      );
      return result.rows[0]?.reserved === true;
    },

    async renewStream(id, ttlMs) {
      const result = await query<{ renewed: boolean }>(
        'select notesapp_renew_stream($1, $2) as renewed',
        [id, Math.max(1, Math.round(ttlMs))],
      );
      return result.rows[0]?.renewed === true;
    },

    async releaseStream(id) {
      await query('select notesapp_release_stream($1)', [id]);
    },

    async pruneStreams() {
      const result = await query<{ removed: number }>(
        'select notesapp_prune_streams() as removed',
      );
      return result.rows[0]?.removed ?? 0;
    },

    async reserveArchiveJob(id, accountId, ttlMs, limits, diskBytes) {
      if (!Number.isSafeInteger(diskBytes) || diskBytes < 0)
        throw new OperationalError(
          'unexpected',
          'Tidy Notebook: the disk of an archive job is not a byte count.',
        );
      const result = await query<{ state: unknown; other_disk_bytes: unknown }>(
        'select state, other_disk_bytes from notesapp_reserve_archive_job($1, $2, $3, $4, $5, $6)',
        [
          id,
          accountId,
          Math.max(1, Math.round(ttlMs)),
          limits.account,
          limits.installation,
          diskBytes,
        ],
      );
      return archiveReservation(result.rows[0] ?? {});
    },

    async renewArchiveJob(id, ttlMs) {
      return renewArchiveReservation(pool, id, ttlMs).catch(
        (error: unknown) => {
          throw operational(error);
        },
      );
    },

    async releaseArchiveJob(id) {
      await query('select notesapp_release_archive_job($1)', [id], {
        signal: AbortSignal.timeout(archiveJobReleaseBudgetMs),
        expiresAt: performance.now() + archiveJobReleaseBudgetMs,
      });
    },

    async withArchiveJobFence(fence, accountId, run) {
      const client = await pool.connect().catch((error: unknown) => {
        throw operational(error);
      });
      let discard = false;
      const connection = new AbortController();
      // Object storage calls can run while the database client is idle.
      const disconnected = () => {
        discard = true;
        connection.abort();
      };
      client.on('error', disconnected);
      try {
        await client.query('begin');
        await assertArchiveJobFence(client, accountId, fence);
        await run({
          signal: connection.signal,
          renew: (ttlMs) =>
            renewArchiveReservation(client, fence.id, ttlMs).catch(
              (error: unknown) => {
                connection.abort();
                throw error;
              },
            ),
          finishDelete: (entry) => finishArchiveDeleteOn(client, entry),
        });
        const { command } = await client.query('commit');
        if (command !== 'COMMIT')
          throw new OperationalError(
            'unavailable',
            'The server could not confirm the archive job transaction.',
          );
      } catch (error) {
        await client.query('rollback').catch(() => {
          discard = true;
        });
        const failure = operational(error);
        throw failure.kind === 'unavailable' ? failure : error;
      } finally {
        client.off('error', disconnected);
        client.release(discard);
      }
    },

    async dueArchiveDeletes(now, workspaceId, deadline) {
      const result = await query<
        Omit<
          ArchiveDelete,
          'retirementObservedAt' | 'retirementDeleteStarted'
        > & {
          observedAt: Date | null;
          deleteStarted: boolean;
        }
      >(
        'select object_key as key, action, session_id as "sessionId", retirement_observed_at as "observedAt", retirement_delete_started as "deleteStarted" from notesapp_due_archive_import_deletes($1, $2, $3)',
        [now, workspaceId ?? null, archiveInactivityCleanup()],
        deadline,
      );
      return result.rows.map(({ observedAt, deleteStarted, ...entry }) =>
        observedAt === null
          ? entry
          : {
              ...entry,
              retirementObservedAt: observedAt,
              ...(deleteStarted
                ? { retirementDeleteStarted: true as const }
                : {}),
            },
      );
    },

    async queueExpiredArchiveIntakes(intakes, now, inactiveBefore, deadline) {
      if (intakes.length === 0) return [];
      const { rows } = await query<{ key: string }>(
        'select public.notesapp_queue_expired_archive_intakes($1, $2, $3, $4, $5) as key',
        [
          JSON.stringify(intakes),
          now,
          inactiveBefore,
          archiveWriteRoles,
          archiveInactivityCleanup(),
        ],
        deadline,
      );
      return rows.map(({ key }) => key);
    },

    async queueOrphanedArchiveIntake(
      accountId,
      workspaceId,
      importId,
      generation,
      sessionId,
    ) {
      const result = await query<{ queued: boolean }>(
        'select public.notesapp_queue_orphaned_archive_intake($1, $2, $3, $4, $5, $6) as queued',
        [
          accountId,
          workspaceId,
          importId,
          generation,
          sessionId,
          archiveWriteRoles,
        ],
      );
      return result.rows[0]?.queued === true;
    },

    async finishArchiveDelete({ key, action }, deadline) {
      await query(
        'select notesapp_finish_archive_import_delete($1, $2)',
        [key, action],
        deadline,
      );
    },

    async retryArchiveDelete({ key, action }, now, deadline) {
      await query(
        'select notesapp_retry_archive_import_delete($1, $2, $3)',
        [key, action, now],
        deadline,
      );
    },

    async claimArchiveRetirementDelete(
      { key, retirementObservedAt },
      now,
      deadline,
    ) {
      if (retirementObservedAt === undefined) return false;
      const { rows } = await query<{ claimed: boolean }>(
        'select public.notesapp_claim_archive_retirement_delete($1, $2, $3) as claimed',
        [key, retirementObservedAt, now],
        deadline,
      );
      return rows[0]?.claimed === true;
    },

    async preserveArchiveIntake(
      { key, retirementObservedAt },
      latestPart,
      deadline,
    ) {
      const intake = importIntakeFromKey(key);
      if (intake === null || retirementObservedAt === undefined) return false;
      const { rows } = await query<{ kept: boolean }>(
        'select public.notesapp_keep_archive_intake($1, $2, $3, $4, $5, $6) as kept',
        [
          intake.workspaceId,
          intake.accountId,
          intake.importId,
          retirementObservedAt,
          latestPart,
          archiveWriteRoles,
        ],
        deadline,
      );
      return rows[0]?.kept === true;
    },

    async addUsage(entries) {
      if (entries.length === 0) return;
      const client = await pool.connect().catch((error: unknown) => {
        throw operational(error);
      });
      let discard = false;
      try {
        await client.query('begin');
        await setQueryWorkload(client, 'usageWrite');
        await client.query(
          `select notesapp_add_monthly_usage($1::date[], $2::uuid[],
            $3::bigint[], $4::bigint[], $5::bigint[], $6::bigint[])`,
          [...usageArrays(entries)],
        );
        await client.query('commit');
      } catch (error) {
        await client.query('rollback').catch(() => {
          discard = true;
        });
        throw operational(error);
      } finally {
        client.release(discard);
      }
    },

    async usageSubject(key) {
      const result = await query<Record<string, unknown>>(
        `select account_id, published_transfer_limit_bytes::text
            as published_transfer_limit_bytes,
          download_limit_bytes::text as download_limit_bytes
          from notesapp_usage_subject($1, $2)`,
        'accountId' in key ? [key.accountId, null] : [null, key.workspaceId],
      );
      return usageSubjectOf(result.rows[0]);
    },

    async storedUsage(month, accountId) {
      const result = await query<Record<string, unknown>>(
        `select account_published_transfer_bytes::text
            as account_published_transfer_bytes,
          account_download_bytes::text as account_download_bytes,
          account_object_writes::text as account_object_writes,
          account_object_reads::text as account_object_reads,
          installation_published_transfer_bytes::text
            as installation_published_transfer_bytes,
          installation_download_bytes::text as installation_download_bytes,
          installation_object_writes::text as installation_object_writes,
          installation_object_reads::text as installation_object_reads
          from notesapp_stored_usage($1::date, $2)`,
        [monthFirstDay(month), accountId],
      );
      return storedUsageOf(result.rows[0]);
    },

    async close() {
      await Promise.all([
        pool.end(),
        importLocks.end(),
        registrationLocks.end(),
      ]);
    },
  };
}
