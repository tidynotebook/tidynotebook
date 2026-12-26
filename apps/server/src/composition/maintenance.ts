/** The archive, cleanup and erase jobs of the installation. */
import {
  clearOAuthRepeats,
  expireOAuthClients,
  isDatabaseTimeout,
  isDatabaseUnavailable,
} from '@tidynotebook/storage-server';
import type { Logger, MaintenanceJob } from '@tidynotebook/logging';
import { createFailureStreaks } from '@tidynotebook/logging/sentry';
import type { FastifyInstance } from 'fastify';
import { createAccountRemoval } from '../jobs/account-removal.ts';
import { createAttachmentCleanup } from '../jobs/attachment-cleanup.ts';
import { runMaintenanceJob } from '../jobs/maintenance-run.ts';
import {
  createObjectCleanup,
  multipartAbortDelay,
} from '../jobs/object-cleanup.ts';
import { createPublicationCleanup } from '../jobs/publication-cleanup.ts';
import { repeat, repeatHourly } from '../jobs/repeat.ts';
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
const oauthRepeatsIntervalMs = 60 * 1000;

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
  let stopped = false;
  const { hourly, erasure, repeats, closeObjects } = maintenanceJobs(
    context,
    parts,
    () => stopped,
  );
  // Each job runs under a lock that one process takes, so two processes of
  // one installation never run one job at once. A process that finds a job
  // running skips that run and tries again next time.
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
  // The next run repairs a job that met a short outage of the database, so
  // only a second one in a row makes a report.
  const outages = createFailureStreaks<MaintenanceJob>();
  const runHourly = async (): Promise<void> => {
    const runId = telemetry().checkIn('core-maintenance', 'in_progress');
    let failed = false;
    try {
      for (const job of hourly) {
        if (stopped) return;
        let outage = false;
        await run(job, (failure) => {
          failed = true;
          outage = isDatabaseUnavailable(failure) || isDatabaseTimeout(failure);
          if (!outage || outages.failed(job.name, Date.now()))
            telemetry().reportFault(failure, currentLogContext());
        });
        if (!outage) outages.succeeded(job.name);
      }
    } finally {
      telemetry().checkIn('core-maintenance', failed ? 'error' : 'ok', runId);
    }
  };
  const cleanup = repeatHourly(runHourly, () => stopped);
  // A deleted workspace is hidden at once and erased soon after, so this
  // job runs more often than the hourly cleanup.
  const erase = repeat(
    () => run(erasure),
    workspaceErasureIntervalMs,
    () => stopped,
  );
  // A stored answer holds tokens, so it goes soon after its time ends.
  const clearRepeats =
    repeats === null
      ? null
      : repeat(
          () => run(repeats),
          oauthRepeatsIntervalMs,
          () => stopped,
        );
  return {
    /** Starts no other job, and waits for the ones that run. */
    stop: async (): Promise<void> => {
      stopped = true;
      cleanup.cancel();
      erase.cancel();
      clearRepeats?.cancel();
      await closeObjects();
      await cleanup.running();
      await erase.running();
      await clearRepeats?.running();
      await coordination.waitForArchiveDeletes();
    },
  };
}

/** The jobs in the order in which one run does them. */
function maintenanceJobs(
  { config }: CompositionContext,
  { app, logger, stores, settings, access }: MaintenanceParts,
  stopped: () => boolean,
) {
  const { identity, content, attachments, objects, coordination } = stores;
  const cleanupSync = createSyncCleanup(content, stopped);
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
  // The removal of a locked account past its time, with its mails. The mail is
  // the transport of the installation, because the operator, and not a
  // stranger, causes it.
  const removeAccounts = createAccountRemoval({
    store: identity,
    mailer: settings.mailer,
    origin: config.origin,
    portal: config.accountPortal !== null,
    // The run is daily: one process claims each day in UTC.
    claimDay: (day) => coordination.claimDailyRun('removals', day),
  });
  const hourly: Job[] = [
    { name: 'sync', run: () => cleanupSync() },
    { name: 'attachments', run: () => cleanupAttachments() },
    // Each staged upload and each import that nobody finished.
    { name: 'objects', run: () => cleanupObjects() },
    { name: 'publications', run: () => cleanupPublications() },
    { name: 'tag-renames', run: () => content.cleanupTagRenames() },
    {
      name: 'pending',
      // A sign-up that nobody verified in time leaves nothing. The used
      // challenges of the proof of work go once they expire.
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
    // expired.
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
  const repeats: Job | null =
    config.mcpOrigin === null
      ? null
      : {
          name: 'oauth-repeats',
          run: () => clearOAuthRepeats(access.authPool),
        };
  return {
    hourly,
    erasure,
    repeats,
    closeObjects: () => cleanupObjects.close(),
  };
}
