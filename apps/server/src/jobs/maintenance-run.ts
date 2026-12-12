/**
 * One run of a maintenance job under its job lock.
 *
 * `runExclusive` answers whether this process took the lock. Only the
 * process that ran the job reports it, so `maintenance.completed` stays a
 * liveness signal: a run that another replica holds counts for that replica.
 */
import type { Logger, MaintenanceJob } from '@tidynotebook/logging';

export async function runMaintenanceJob(
  job: MaintenanceJob,
  runExclusive: (run: () => Promise<void>) => Promise<boolean>,
  work: () => Promise<unknown>,
  logger: Logger,
  stopped: () => boolean,
  reportFailure: (failure: unknown) => void = () => undefined,
): Promise<void> {
  const started = performance.now();
  let finished = false;
  try {
    const ran = await runExclusive(async () => {
      // A stop can start while this process waits for the lock.
      if (stopped()) return;
      await work();
      finished = true;
    });
    if (!ran || !finished) return;
    logger.emit('maintenance.completed', {
      job,
      durationMs: Math.round(performance.now() - started),
    });
  } catch (failure) {
    logger.emit('maintenance.failed', { job });
    reportFailure(failure);
  }
}
