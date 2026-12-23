import type { NotificationHealth } from '@tidynotebook/core';
import type { FastifyInstance } from 'fastify';

/**
 * A receipt depends on the recipient's device, which can be offline or
 * asleep. Only a failure of many monitored pushes of more than one person at
 * once is a server fault.
 */
const systemicReceiptMinimum = 3;
const systemicRecipientMinimum = 2;

function systemicReceiptFailure(health: NotificationHealth): boolean {
  const failures = health.monitoredReceiptGaps + health.lateReceipts;
  return (
    failures >= systemicReceiptMinimum &&
    failures * 2 >= health.monitoredReceipts &&
    health.receiptFailureRecipients >= systemicRecipientMinimum
  );
}

/**
 * One person removes a subscription. The same answer for many people at once is
 * a fault, and it is urgent, because it also turns their channels off. The rule
 * counts people, because a channel that is off gives no more answers, and the
 * good deliveries before the fault stay in the count for one hour.
 */
const systemicGoneRecipientMinimum = 3;

function systemicGoneFailure(health: NotificationHealth): boolean {
  return (
    health.goneRecipients >= systemicGoneRecipientMinimum &&
    health.goneRecipients * 2 >= health.finishedRecipients
  );
}

export function reminderDeliveryHealthy(health: NotificationHealth): boolean {
  return (
    health.overdueSchedules === 0 &&
    health.overdueDeliveries === 0 &&
    health.missedSchedules === 0 &&
    health.deadLetters === 0 &&
    health.failedAttempts < 3 &&
    health.maxDispatchLagSeconds <= 120 &&
    !systemicGoneFailure(health) &&
    !systemicReceiptFailure(health)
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
