/**
 * One run of a maintenance job under its job lock.
 *
 * `runExclusive` answers whether this process took the lock. Only the
 * process that ran the job reports it, so `maintenance.completed` stays a
 * liveness signal: a run that another replica holds counts for that replica.
 */
import type { Logger, MaintenanceJob } from '@notesapp/logging';

export async function runMaintenanceJob(
  job: MaintenanceJob,
  runExclusive: (run: () => Promise<void>) => Promise<boolean>,
  work: () => Promise<unknown>,
  logger: Logger,
  stopped: () => boolean,
  reportFailure: (failure: unknown) => void = () => undefined,
): Promise<void> {
  const started = performance.now();
  try {
    const ran = await runExclusive(async () => {
      if (!stopped()) await work();
    });
    if (!ran) return;
    logger.emit('maintenance.completed', {
      job,
      durationMs: Math.round(performance.now() - started),
    });
  } catch (failure) {
    logger.emit('maintenance.failed', { job });
    reportFailure(failure);
  }
}
