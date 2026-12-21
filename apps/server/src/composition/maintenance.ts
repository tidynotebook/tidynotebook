/** The archive, cleanup and erase jobs of the installation. */
import { expireOAuthClients } from '@tidynotebook/storage-server';
import type { Logger, MaintenanceJob } from '@tidynotebook/logging';
import type { FastifyInstance } from 'fastify';
import { createAccountRemoval } from '../jobs/account-removal.ts';
import { createAttachmentCleanup } from '../jobs/attachment-cleanup.ts';
import { runMaintenanceJob } from '../jobs/maintenance-run.ts';
import {
  createObjectCleanup,
  multipartAbortDelay,
} from '../jobs/object-cleanup.ts';
import { createPublicationCleanup } from '../jobs/publication-cleanup.ts';
import { createSyncCleanup } from '../jobs/sync-cleanup.ts';
import { createTrialExpiry } from '../jobs/trials.ts';
import {
  createWorkspaceErasure,
  workspaceErasureIntervalMs,
} from '../jobs/workspace-erasure.ts';
import type { InstallationSettings } from '../installation-settings.ts';
import { currentLogContext, withJobContext } from '../log-context.ts';
import { scratchFolder } from '../routes/scratch.ts';
import { telemetry } from '../telemetry.ts';
import type { Authentication } from './authentication.ts';
import type { CompositionContext } from './context.ts';
import type { Stores } from './stores.ts';

const hourMs = 60 * 60 * 1000;

type Job = {
  readonly name: MaintenanceJob;
  readonly run: () => Promise<unknown>;
};

type MaintenanceParts = {
  readonly app: FastifyInstance;
  readonly logger: Logger;
  readonly stores: Stores;
  readonly settings: InstallationSettings;
  readonly access: Authentication;
};

/** Starts the hourly run and the erase run, and returns their stop. */
export function startMaintenance(
  context: CompositionContext,
  parts: MaintenanceParts,
) {
  const { logger } = parts;
  const { coordination } = parts.stores;
  const { hourly, erasure, closeObjects } = maintenanceJobs(context, parts);
  let stopped = false;
  // Each job runs under a lock that one process takes, so two processes of
  // one installation never run one job at once (record 0121). A process that
  // finds a job running skips that run and tries again next time.
  const run = (
    job: Job,
    reportFailure?: (failure: unknown) => void,
  ): Promise<void> =>
    withJobContext(job.name, () =>
      runMaintenanceJob(
        job.name,
        (work) => coordination.runExclusive(job.name, work),
        job.run,
        logger,
        () => stopped,
        reportFailure,
      ),
    );
  const runHourly = async (): Promise<void> => {
    const runId = telemetry().checkIn('core-maintenance', 'in_progress');
    let failed = false;
    try {
      for (const job of hourly) {
        if (stopped) return;
        await run(job, (failure) => {
          failed = true;
          telemetry().reportFault(failure, currentLogContext());
        });
      }
    } finally {
      telemetry().checkIn('core-maintenance', failed ? 'error' : 'ok', runId);
    }
  };
  const cleanup = repeat(runHourly, hourMs, () => stopped);
  // A deleted workspace is hidden at once and erased soon after, so this
  // job runs more often than the hourly cleanup.
  const erase = repeat(
    () => run(erasure),
    workspaceErasureIntervalMs,
    () => stopped,
  );
  return {
    /** Starts no other job, and waits for the ones that run. */
    stop: async (): Promise<void> => {
      stopped = true;
      cleanup.cancel();
      erase.cancel();
      await closeObjects();
      await cleanup.running();
      await erase.running();
      await coordination.waitForArchiveDeletes();
    },
  };
}

/** Runs `work` at each interval, and never two times at once. */
function repeat(
  work: () => Promise<void>,
  intervalMs: number,
  stopped: () => boolean,
) {
  let running: Promise<void> | undefined;
  const timer = setInterval(() => {
    if (stopped() || running) return;
    running = work().finally(() => {
      running = undefined;
    });
  }, intervalMs);
  timer.unref();
  return {
    cancel: () => {
      clearInterval(timer);
    },
    running: () => running,
  };
}

/** The jobs in the order in which one run does them. */
function maintenanceJobs(
  { config }: CompositionContext,
  { app, logger, stores, settings, access }: MaintenanceParts,
) {
  const { identity, content, attachments, objects, coordination } = stores;
  const cleanupSync = createSyncCleanup(content);
  const erasure: Job = {
    name: 'workspace-erasure',
    run: createWorkspaceErasure(identity, logger),
  };
  const cleanupAttachments = createAttachmentCleanup(attachments);
  const cleanupObjects = createObjectCleanup(
    objects,
    scratchFolder(config.storageRoot),
    coordination,
    () =>
      app.log.warn('The server could not finish a pending archive deletion.'),
    multipartAbortDelay(config.limits.requestTimeoutMs),
  );
  const cleanupPublications = createPublicationCleanup(content);
  // The removal of a locked account past its time, with its mails (record
  // 0201). The mail is the transport of the installation, because the
  // operator, and not a stranger, causes it.
  const removeAccounts = createAccountRemoval({
    store: identity,
    mailer: settings.mailer,
    origin: config.origin,
    portal: config.accountPortal !== null,
    // The run is daily (record 0201): one process claims each day in UTC.
    claimDay: (day) => coordination.claimDailyRun('removals', day),
  });
  const hourly: Job[] = [
    { name: 'sync', run: () => cleanupSync() },
    { name: 'attachments', run: () => cleanupAttachments() },
    // Each staged upload and each import that nobody finished (record 0192).
    { name: 'objects', run: () => cleanupObjects() },
    { name: 'publications', run: () => cleanupPublications() },
    {
      name: 'pending',
      // A sign-up that nobody verified in time leaves nothing (record 0114).
      // The used challenges of the proof of work go once they expire.
      run: async () => {
        await identity.removePendingIdentities(
          new Date(Date.now() - config.accounts.pendingHours * hourMs),
        );
        await identity.pruneChallenges(new Date());
      },
    },
    {
      name: 'attempts',
      // A window is minutes long, so a counter older than a day counts
      // nothing any more.
      run: () => coordination.pruneAttempts(new Date(Date.now() - 24 * hourMs)),
    },
    // A process that stopped without its drain leaves reservations that
    // expired (record 0129).
    { name: 'streams', run: () => coordination.pruneStreams() },
    erasure,
  ];
  if (!config.disableScheduledAccountRemoval)
    hourly.push(
      { name: 'trials', run: createTrialExpiry(identity, access.analytics) },
      { name: 'removals', run: removeAccounts },
    );
  if (config.mcpOrigin !== null)
    hourly.push({
      name: 'oauth-clients',
      run: () => expireOAuthClients(access.authPool),
    });
  return { hourly, erasure, closeObjects: () => cleanupObjects.close() };
}
