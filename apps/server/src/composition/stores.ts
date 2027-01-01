/** The stores and the pools that the server reads and writes. */
import { createUsageMeter } from '@tidynotebook/core';
import {
  createDocumentService,
  openAttachmentStore,
  openCoordination,
  openIdentityStore,
  openNotificationWork,
  openObjectStore,
  openWorkspaceStore,
} from '@tidynotebook/storage-server';
import { objectStoreSettings } from '../config.ts';
import { createFeatureSwitches } from '../feature-switches.ts';
import { notificationProviders } from '../notifications/providers.ts';
import { createNotificationReceipts } from '../notifications/receipts.ts';
import {
  configurationProbe,
  databaseProbes,
  storageProbe,
} from '../routes/health.ts';
import { usageWriteIntervalMs } from '../usage/writes.ts';
import type { CompositionContext } from './context.ts';

export type Stores = Awaited<ReturnType<typeof openStores>>;

export async function openStores({
  config,
  options,
  opened,
  log,
}: CompositionContext) {
  const identity = openIdentityStore(config.databaseUrl);
  const notifications = notificationProviders(
    config.notifications,
    config.origin,
  );
  const notificationWork = openNotificationWork(
    config.databaseUrl,
    notifications.adapters.map((adapter) => adapter.kind),
  );
  opened.push(() => notificationWork.close());
  const receipts = createNotificationReceipts(config.authSecret);
  opened.push(() => identity.close());
  if (config.disableScheduledAccountRemoval)
    await identity.disableScheduledAccountRemoval();
  const switched = createFeatureSwitches({
    config,
    store: identity,
    logger: log,
  });
  opened.push(() => Promise.resolve(switched.close()));
  // The attempt counters and the job locks that every process shares.
  const coordination = openCoordination(config.databaseUrl, {
    archiveInactivityCleanup: () => switched.config.archiveInactivityCleanup,
  });
  opened.push(() => coordination.close());
  // The content store uses the same runtime role. It opens its own pool,
  // because a content transaction holds the workspace lock for the length of a
  // changeset and must not queue behind an identity lookup.
  const content = openWorkspaceStore(
    config.databaseUrl,
    createDocumentService(),
    {
      reportNoteFault: () => log.emit('maintenance.failed', { job: 'notes' }),
      reportSearchStop: () => log.emit('search.stopped', {}),
    },
  );
  opened.push(() => content.close());
  // The counts of each month and their limits. The sums live in the memory of
  // this process and reach the monthly table, which every process shares, at
  // each write. A check keeps the limits of an account for one interval of the
  // writes.
  const usageIntervalMs = options.usageWriteIntervalMs ?? usageWriteIntervalMs;
  const usage = createUsageMeter({
    store: coordination,
    caps: config.usageCaps,
    clock: () => new Date(),
    subjectTtlMs: usageIntervalMs,
  });
  // Every byte that a later request reads lives in the object store, so any
  // process of the installation answers that request. An S3 store tells the
  // meter each call that it makes.
  const objects = openObjectStore(
    options.objectStore ?? objectStoreSettings(config),
    (kind) => {
      usage.countObjectCall(kind);
    },
  );
  opened.push(() => Promise.resolve(objects.close()));
  const probes = options.probes ?? [
    configurationProbe(config),
    storageProbe(config.storageRoot, objects),
    ...databaseProbes(() => content.probeDatabase()),
  ];
  const attachments = openAttachmentStore(config.databaseUrl, objects, {
    reclaimExpiredArchiveReads: true,
    reportTaskArchiveRecovery: (pending) =>
      log.emit('archive.backend_recovery', { pending }),
    reportDeletionFailure: (failure) =>
      log.emit('attachment.deletion_failed', failure),
  });
  opened.push(() => attachments.close());
  return {
    identity,
    notifications,
    notificationWork,
    receipts,
    switched,
    coordination,
    content,
    usage,
    usageIntervalMs,
    objects,
    probes,
    attachments,
  };
}
