import { OperationalError, type ArchiveJobFence } from '@tidynotebook/core';
import type pg from 'pg';
import { assertArchiveJobFence } from '../archive-job-fence.ts';
import type { ArchiveDelete } from '../object-store/cleanup.ts';
import { operational } from '../workspace-store/errors.ts';
import type { CoordinationQuery } from './queries.ts';

const archiveJobReleaseBudgetMs = 5_000;

export type ArchiveJobs = {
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

/** The archive jobs that run (record 0170). */
export function archiveJobs(
  pool: pg.Pool,
  query: CoordinationQuery,
): ArchiveJobs {
  return {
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
  };
}
