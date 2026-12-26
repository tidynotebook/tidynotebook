/**
 * One run of a maintenance job under its job lock.
 *
 * `runExclusive` answers whether this process took the lock. Only the
 * process that ran the job reports it, so `maintenance.completed` stays a
 * liveness signal: a run that another replica holds counts for that replica.
 */
import type { Logger, MaintenanceJob } from '@tidynotebook/logging';
import { withJobContext } from '../log-context.ts';
import { createJobFaults } from './job-faults.ts';

/** Who learns how a run ended. A run without the lock tells nobody. */
export type RunOutcome = {
  readonly failed: (failure: unknown) => void;
  readonly succeeded: () => void;
};

export async function runMaintenanceJob(
  job: MaintenanceJob,
  runExclusive: (run: () => Promise<void>) => Promise<boolean>,
  work: () => Promise<unknown>,
  logger: Logger,
  stopped: () => boolean,
  outcome?: RunOutcome,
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
    outcome?.succeeded();
    logger.emit('maintenance.completed', {
      job,
      durationMs: Math.round(performance.now() - started),
    });
  } catch (failure) {
    logger.emit('maintenance.failed', { job });
    outcome?.failed(failure);
  }
}

export type MaintenanceWork = {
  readonly name: MaintenanceJob;
  readonly run: () => Promise<unknown>;
};

/** Runs each job under its lock, and reports the faults that need a person. */
export function createMaintenanceRun(
  runExclusive: (
    job: MaintenanceJob,
    run: () => Promise<void>,
  ) => Promise<boolean>,
  logger: Logger,
  stopped: () => boolean,
  now?: () => number,
): (job: MaintenanceWork, failed?: () => void) => Promise<void> {
  const faults = createJobFaults(now);
  return ({ name, run }, failed) =>
    withJobContext(name, () =>
      runMaintenanceJob(
        name,
        (work) => runExclusive(name, work),
        run,
        logger,
        stopped,
        {
          failed: (failure) => {
            faults.failed(name, failure);
            failed?.();
          },
          succeeded: () => faults.succeeded(name),
        },
      ),
    );
}
