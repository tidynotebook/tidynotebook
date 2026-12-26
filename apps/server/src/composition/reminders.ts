/** The delivery of reminders, and the health that it reports. */
import type { Logger } from '@tidynotebook/logging';
import type { FastifyInstance } from 'fastify';
import { createNotificationChannelSeal } from '../auth/seal.ts';
import { createReminderFaults } from '../jobs/job-faults.ts';
import {
  createNotificationJobs,
  startNotificationJobs,
} from '../jobs/notifications.ts';
import { startNotificationHealth } from '../notifications/health.ts';
import type { Metrics } from '../metrics.ts';
import type { CompositionContext } from './context.ts';
import type { Stores } from './stores.ts';

export function startReminders(
  { config, opened }: CompositionContext,
  { notificationWork, notifications, receipts }: Stores,
  app: FastifyInstance,
  logger: Logger,
  metrics?: Metrics,
) {
  const stopHealth = startNotificationHealth(
    app,
    () => notificationWork.health(),
    (health) => {
      metrics?.reminders(health);
      logger.emit('notifications.health', health);
    },
  );
  opened.push(stopHealth);
  const reportFailure = createReminderFaults();
  const stopJobs = startNotificationJobs(
    createNotificationJobs(
      notificationWork,
      notifications.adapters,
      createNotificationChannelSeal(config.authSecret),
      receipts.issue,
    ),
    (job, failure) => {
      logger.emit('maintenance.failed', { job });
      reportFailure(job, failure);
    },
  );
  opened.push(stopJobs);
  return {
    stop: async (): Promise<void> => {
      await stopJobs();
      await stopHealth();
    },
  };
}
