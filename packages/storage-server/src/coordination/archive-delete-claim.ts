import { randomUUID } from 'node:crypto';
import type pg from 'pg';
import { withSignalClient } from '../pool.ts';
import {
  lostArchiveDeleteClaim,
  type ArchiveDeleteClaim,
  type CoordinationQuery,
} from './queries.ts';

const archiveDeleteLeaseMs = 60_000;
const archiveDeleteRenewMs = 10_000;
/**
 * Runs `run` while this process holds the claim to delete one archive object,
 * and answers `false` when another process holds it.
 */
export async function runArchiveDelete(
  pool: pg.Pool,
  query: CoordinationQuery,
  key: string,
  signal: AbortSignal,
  run: (claim: ArchiveDeleteClaim) => Promise<boolean>,
): Promise<boolean> {
  const owner = randomUUID();
  const values = [key, owner, archiveDeleteLeaseMs] as const;
  const started = performance.now();
  const acquired = await withSignalClient(
    pool,
    (client) =>
      client.query(
        'select public.notesapp_acquire_archive_delete_claim($1, $2, $3) as held /* not null: held */',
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
          client.query(
            'select public.notesapp_renew_archive_delete_claim($1, $2, $3) as held /* not null: held */',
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
    await query('select public.notesapp_release_archive_delete_claim($1, $2)', [
      key,
      owner,
    ]).catch(() => undefined);
  }
}
