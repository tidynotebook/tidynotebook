/**
 * Which failures of the background jobs become a report. The log holds each
 * failure. An outage of the database is reported only when it lasts.
 */
import type { Logger, MaintenanceJob } from '@tidynotebook/logging';
import {
  createFailureStreaks,
  createOutageWatch,
  readSafely,
} from '@tidynotebook/logging/sentry';
import {
  isDatabaseTimeout,
  isDatabaseUnavailable,
} from '@tidynotebook/storage-server';
import { telemetry } from '../telemetry.ts';
import { WorkspaceErasureFailedError } from './workspace-erasure.ts';

const isOutage = (failure: unknown): boolean =>
  failure instanceof WorkspaceErasureFailedError
    ? isOutage(failure.cause)
    : readSafely(
        () => isDatabaseUnavailable(failure) || isDatabaseTimeout(failure),
        false,
      );

const report = (job: MaintenanceJob, failure: unknown): void => {
  telemetry().reportFault(failure, { jobName: job, clientKind: 'job' });
};

/** The faults of the jobs that take a lock and then complete or fail. */
export function createJobFaults(now: () => number = Date.now): {
  readonly failed: (job: MaintenanceJob, failure: unknown) => void;
  readonly succeeded: (job: MaintenanceJob) => void;
} {
  const streaks = createFailureStreaks<MaintenanceJob>();
  return {
    failed: (job, failure) => {
      const lasts = streaks.failed(job, now());
      if (lasts || !isOutage(failure)) report(job, failure);
    },
    succeeded: streaks.succeeded,
  };
}

export type ReminderJob = 'schedules' | 'planner' | 'sender';

/**
 * The faults of the reminder jobs. They work in batches, so one batch can
 * pass in each cycle while another always fails. A success therefore does not
 * end an outage here.
 */
export function createReminderFaults(
  logger: Logger,
  now: () => number = Date.now,
): (job: ReminderJob, failure: unknown) => void {
  const outages = {
    schedules: createOutageWatch(),
    planner: createOutageWatch(),
    sender: createOutageWatch(),
  };
  return (job, failure) => {
    logger.emit('maintenance.failed', { job });
    if (!isOutage(failure) || outages[job].failed(now())) report(job, failure);
  };
}
