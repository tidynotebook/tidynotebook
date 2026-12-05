import type { NotificationHealth } from '@notesapp/core';
import type { FastifyInstance } from 'fastify';

export function reminderDeliveryHealthy(health: NotificationHealth): boolean {
  const highReceiptGapRate =
    health.monitoredReceiptGaps >= 3 &&
    health.monitoredReceiptGaps * 2 >= health.monitoredReceipts;
  return (
    health.overdueSchedules === 0 &&
    health.overdueDeliveries === 0 &&
    health.missedSchedules === 0 &&
    health.deadLetters === 0 &&
    health.failedAttempts < 3 &&
    health.maxDispatchLagSeconds <= 120 &&
    !highReceiptGapRate
  );
}

export function startNotificationHealth(
  app: FastifyInstance,
  read: () => Promise<NotificationHealth | undefined>,
  report: (health: NotificationHealth) => void,
) {
  let sample: { time: number; healthy: boolean } | undefined;
  let reading: Promise<void> | undefined;

  function refresh() {
    reading ??= read()
      .then((health) => {
        if (health === undefined) return;
        sample = { time: Date.now(), healthy: reminderDeliveryHealthy(health) };
        report(health);
      })
      .catch(() => {
        sample = undefined;
      })
      .finally(() => {
        reading = undefined;
      });
  }

  app.get('/health/reminders', async (_request, reply) => {
    const healthy =
      sample?.healthy === true && Date.now() - sample.time < 90_000;
    return reply
      .header('cache-control', 'no-store')
      .status(healthy ? 200 : 503)
      .send(healthy ? 'ok' : 'degraded');
  });
  refresh();
  const timer = setInterval(refresh, 60_000);
  timer.unref();
  return async () => {
    clearInterval(timer);
    await reading;
  };
}
