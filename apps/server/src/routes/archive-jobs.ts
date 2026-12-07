/**
 * The bounds of the import and export jobs that run at once (record 0170).
 *
 * An import keeps an archive of up to 4 GiB on the storage volume, and an
 * export reads every live file of a workspace, so the number of such jobs
 * bounds the disk and the database work of the server. Each job holds one
 * reservation of `archive_jobs` in PostgreSQL while it runs, so the bound
 * holds across every process of the installation (record 0121). A job renews
 * its reservation while it runs, and a process that stops leaves a
 * reservation that expires.
 *
 * A reservation also states the most bytes that its job may write to the
 * storage volume, and answers the bytes of the other running jobs. An import
 * reserves before it checks the free space, so two imports that start
 * together never both count the same room.
 */
import { randomUUID } from 'node:crypto';
import type { ArchiveJobFence } from '@notesapp/core';
import type { FastifyReply } from 'fastify';
import {
  CoordinationLockTimeoutError,
  type ArchiveBackendUnconfirmedError,
  type ArchiveDelete,
  type CoordinationHandle,
} from '@notesapp/storage-server';
import {
  ArchiveJobLeaseLostError,
  ArchiveJobRefusedError,
} from '../plugins/problem.ts';

/** How many archive jobs one account runs at once. */
export const archiveJobsPerAccount = 1;

/** How many archive jobs the installation runs at once. */
export const archiveJobsPerInstallation = 2;

/** The seconds after which a refused person may try again. */
export const archiveJobRetryAfterSeconds = 30;

/** How long one reservation lives without a renewal. */
const reservationTtlMs = 60_000;

/** How often a running job renews its reservation. */
const renewalMs = 20_000;

const renewalRetryMs = 1_000;

// PostgreSQL owns the lease for as long as the job's generation exists.
// Expiry permits takeover, but a workspace transaction holds the row until it
// ends. The local deadline stops I/O that runs outside that transaction.
export type ArchiveJobLease = ArchiveJobFence & {
  /**
   * The most bytes that the other running jobs may write to the storage
   * volume, at the time of the reservation.
   */
  readonly otherDiskBytes: number;
  readonly signal: AbortSignal;
  readonly assertHeld: () => void;
  readonly withFence: (
    run: (
      assertHeld: () => void,
      finishDelete: (entry: ArchiveDelete) => Promise<void>,
    ) => Promise<void>,
  ) => Promise<void>;
  readonly release: (
    unconfirmed?: ArchiveBackendUnconfirmedError,
  ) => Promise<void>;
};

/**
 * Reserves the job of one account, or refuses it.
 *
 * `diskBytes` is the most that the job may write to the storage volume: the
 * body of an import, and nothing for an export.
 */
export type ArchiveJobs = {
  readonly dueArchiveDeletes: CoordinationHandle['dueArchiveDeletes'];
  readonly withArchiveDeleteClaim: CoordinationHandle['withArchiveDeleteClaim'];
  readonly readArchiveDeleteSession: CoordinationHandle['readArchiveDeleteSession'];
  readonly finishArchiveDelete: CoordinationHandle['finishArchiveDelete'];
  readonly retryArchiveDelete: CoordinationHandle['retryArchiveDelete'];
  readonly claimArchiveRetirementDelete: CoordinationHandle['claimArchiveRetirementDelete'];
  readonly preserveArchiveIntake: CoordinationHandle['preserveArchiveIntake'];
  readonly runObjectCleanup: (
    run: () => Promise<void>,
    workspaceId?: string,
    signal?: AbortSignal,
  ) => Promise<boolean>;
  readonly queueOrphanedArchiveIntake: CoordinationHandle['queueOrphanedArchiveIntake'];
  readonly queueExpiredArchiveIntakes: CoordinationHandle['queueExpiredArchiveIntakes'];
  readonly reserve: (
    accountId: string,
    diskBytes: number,
    recoveryMs?: number,
  ) => Promise<ArchiveJobLease>;
  /** Orders concurrent starts before they try to reserve the archive job. */
  readonly serializeImportStart: <T>(
    accountId: string,
    run: () => Promise<T>,
  ) => Promise<T>;
};

/** The archive jobs of one installation, held in PostgreSQL. */
export function coordinatedArchiveJobs(
  coordination: Pick<
    CoordinationHandle,
    | 'reserveArchiveJob'
    | 'renewArchiveJob'
    | 'releaseArchiveJob'
    | 'withArchiveJobFence'
    | 'dueArchiveDeletes'
    | 'withArchiveDeleteClaim'
    | 'readArchiveDeleteSession'
    | 'finishArchiveDelete'
    | 'retryArchiveDelete'
    | 'claimArchiveRetirementDelete'
    | 'preserveArchiveIntake'
    | 'runExclusive'
    | 'queueOrphanedArchiveIntake'
    | 'queueExpiredArchiveIntakes'
    | 'runSerialized'
  >,
): ArchiveJobs {
  return {
    dueArchiveDeletes: (...args) => coordination.dueArchiveDeletes(...args),
    withArchiveDeleteClaim: (...args) =>
      coordination.withArchiveDeleteClaim(...args),
    readArchiveDeleteSession: (...args) =>
      coordination.readArchiveDeleteSession(...args),
    finishArchiveDelete: (...args) => coordination.finishArchiveDelete(...args),
    retryArchiveDelete: (...args) => coordination.retryArchiveDelete(...args),
    claimArchiveRetirementDelete: (...args) =>
      coordination.claimArchiveRetirementDelete(...args),
    preserveArchiveIntake: (...args) =>
      coordination.preserveArchiveIntake(...args),
    runObjectCleanup: (run, workspaceId, signal) =>
      coordination.runExclusive(
        workspaceId === undefined ? 'objects' : `objects:${workspaceId}`,
        run,
        signal,
      ),
    queueOrphanedArchiveIntake: (...args) =>
      coordination.queueOrphanedArchiveIntake(...args),
    queueExpiredArchiveIntakes: (...args) =>
      coordination.queueExpiredArchiveIntakes(...args),
    async serializeImportStart(accountId, run) {
      try {
        return await coordination.runSerialized(
          `import-start:${accountId}`,
          run,
        );
      } catch (error) {
        if (error instanceof CoordinationLockTimeoutError)
          throw new ArchiveJobRefusedError(
            'archive_job_running',
            'Another import is starting for this account. Try again after it starts.',
          );
        throw error;
      }
    },
    reserve: async (accountId, diskBytes, recoveryMs = 0) => {
      const id = randomUUID();
      const requestedAt = performance.now();
      // A task cursor can run past the local deadline if cancellation fails.
      const databaseTtlMs = reservationTtlMs + recoveryMs;
      const reservation = await coordination.reserveArchiveJob(
        id,
        accountId,
        databaseTtlMs,
        {
          account: archiveJobsPerAccount,
          installation: archiveJobsPerInstallation,
        },
        diskBytes,
      );
      if (reservation.state === 'account')
        throw new ArchiveJobRefusedError(
          'archive_job_running',
          'An import or an export of this account runs now. Wait until it ends, then try again.',
        );
      if (reservation.state !== 'reserved')
        throw new ArchiveJobRefusedError(
          'archive_jobs_busy',
          'The server runs as many imports and exports as it can now. Try again in a minute.',
        );
      const controller = new AbortController();
      const { signal } = controller;
      let confirmedUntil = requestedAt + reservationTtlMs;
      let renewal: NodeJS.Timeout | undefined;
      let renewing: Promise<void> | undefined;
      let expiry: NodeJS.Timeout | undefined;
      let released = false;
      let retryMs = renewalRetryMs;
      const renewReservation = () =>
        coordination.renewArchiveJob(id, databaseTtlMs);
      let renewCurrent = renewReservation;

      function stopTimers(): void {
        clearTimeout(renewal);
        clearTimeout(expiry);
      }

      function abortLease(): ArchiveJobLeaseLostError {
        stopTimers();
        const error = new ArchiveJobLeaseLostError();
        controller.abort(error);
        return error;
      }

      function lost(): never {
        throw abortLease();
      }

      function assertHeld(): void {
        if (!signal.aborted && performance.now() >= confirmedUntil)
          abortLease();
        signal.throwIfAborted();
      }

      async function renew(): Promise<void> {
        const startedAt = performance.now();
        try {
          assertHeld();
          const renewed = await renewCurrent();
          if (released || signal.aborted) return;
          assertHeld();
          if (!renewed) {
            abortLease();
            return;
          }
          retryMs = renewalRetryMs;
          schedule(startedAt);
        } catch {
          if (released || signal.aborted) return;
          scheduleRenewal(retryMs);
          retryMs = Math.min(retryMs * 2, 5_000);
        }
      }

      function scheduleRenewal(delay: number): void {
        renewal = setTimeout(
          () => {
            renewing = renew().finally(() => {
              renewing = undefined;
            });
          },
          Math.max(0, delay),
        ).unref();
      }

      async function pauseRenewal(): Promise<void> {
        clearTimeout(renewal);
        await renewing;
        clearTimeout(renewal);
      }

      function resumeRenewal(): void {
        if (!released && !signal.aborted)
          scheduleRenewal(
            confirmedUntil - reservationTtlMs + renewalMs - performance.now(),
          );
      }

      function setExpiry(startedAt: number): boolean {
        // PostgreSQL can start the lease before its answer reaches this server.
        confirmedUntil = startedAt + reservationTtlMs;
        const elapsed = performance.now() - startedAt;
        if (elapsed >= reservationTtlMs) {
          abortLease();
          return false;
        }
        clearTimeout(expiry);
        expiry = setTimeout(
          abortLease,
          Math.ceil(reservationTtlMs - elapsed),
        ).unref();
        return true;
      }

      function schedule(startedAt: number): void {
        if (setExpiry(startedAt))
          scheduleRenewal(renewalMs - (performance.now() - startedAt));
      }

      schedule(requestedAt);
      return {
        id,
        otherDiskBytes: reservation.otherDiskBytes,
        signal,
        assertHeld,
        lost,
        async withFence(run) {
          assertHeld();
          // A renewal from another session waits for this transaction's lock.
          await pauseRenewal();
          const priorExpiry = confirmedUntil;
          try {
            assertHeld();
            await coordination.withArchiveJobFence(
              { id, lost },
              accountId,
              async (connection) => {
                const assertFenced = () => {
                  if (connection.signal.aborted) lost();
                  assertHeld();
                };
                assertFenced();
                renewCurrent = () => connection.renew(databaseTtlMs);
                resumeRenewal();
                try {
                  await run(assertFenced, connection.finishDelete);
                } finally {
                  await pauseRenewal();
                  renewCurrent = renewReservation;
                }
                assertFenced();
              },
            );
          } catch (error) {
            if (!released && !signal.aborted && confirmedUntil !== priorExpiry)
              setExpiry(priorExpiry - reservationTtlMs);
            throw error;
          } finally {
            resumeRenewal();
          }
        },
        release: async (unconfirmed) => {
          if (released) return;
          released = true;
          stopTimers();
          const release = () => coordination.releaseArchiveJob(id);
          if (unconfirmed)
            unconfirmed.recover?.({ renew: renewReservation, release });
          else await release();
        },
      };
    },
  };
}

/**
 * Reserves the job of one account for one answer, and writes `Retry-After`
 * on the answer when the job is refused.
 */
export function reserveArchiveJob(
  jobs: ArchiveJobs,
  reply: FastifyReply,
  accountId: string,
  diskBytes: number,
  recoveryMs?: number,
): Promise<ArchiveJobLease> {
  return withArchiveJobRetryAfter(reply, () =>
    jobs.reserve(accountId, diskBytes, recoveryMs),
  );
}

export async function withArchiveJobRetryAfter<T>(
  reply: FastifyReply,
  run: () => Promise<T>,
): Promise<T> {
  try {
    return await run();
  } catch (error) {
    if (error instanceof ArchiveJobRefusedError)
      reply.header('retry-after', String(archiveJobRetryAfterSeconds));
    throw error;
  }
}
