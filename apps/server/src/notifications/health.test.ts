import assert from 'node:assert/strict';
import test from 'node:test';
import { setImmediate } from 'node:timers/promises';
import fastify from 'fastify';
import { reminderDeliveryHealthy, startNotificationHealth } from './health.ts';

const healthy = {
  overdueSchedules: 0,
  overdueDeliveries: 0,
  missedSchedules: 0,
  failedAttempts: 0,
  deadLetters: 0,
  acceptedWithoutReceipt: 0,
  unknownReceiptGaps: 0,
  monitoredReceipts: 0,
  monitoredReceiptGaps: 0,
  receiptGapRecipients: 0,
  lateReceipts: 0,
  lateReceiptRecipients: 0,
  silentRecipients: 0,
  receiptResends: 0,
  maxDispatchLagSeconds: 0,
};

await test('the notice monitor answers with status only and reports metrics to the operator', async (t) => {
  const app = fastify();
  const health = {
    ...healthy,
    acceptedWithoutReceipt: 5,
    monitoredReceipts: 6,
    monitoredReceiptGaps: 3,
    receiptGapRecipients: 2,
  };
  const reported: unknown[] = [];
  const stop = startNotificationHealth(
    app,
    async () => health,
    (value) => reported.push(value),
  );
  t.after(async () => {
    await stop();
    await app.close();
  });
  await setImmediate();
  const response = await app.inject({
    method: 'GET',
    url: '/health/reminders',
  });
  assert.equal(response.statusCode, 503);
  assert.equal(response.body, 'degraded');
  assert.equal(response.headers['cache-control'], 'no-store');
  assert.deepEqual(reported, [health]);
  assert.equal(reminderDeliveryHealthy(healthy), true);
  assert.equal(
    reminderDeliveryHealthy({
      ...healthy,
      acceptedWithoutReceipt: 100,
      unknownReceiptGaps: 100,
    }),
    true,
  );
  assert.equal(
    reminderDeliveryHealthy({
      ...healthy,
      monitoredReceipts: 6,
      monitoredReceiptGaps: 2,
    }),
    true,
  );
  assert.equal(
    reminderDeliveryHealthy({
      ...healthy,
      monitoredReceipts: 7,
      monitoredReceiptGaps: 3,
      receiptGapRecipients: 3,
    }),
    true,
  );
  assert.equal(
    reminderDeliveryHealthy({
      ...healthy,
      monitoredReceipts: 6,
      monitoredReceiptGaps: 3,
      receiptGapRecipients: 2,
    }),
    false,
  );
  assert.equal(
    reminderDeliveryHealthy({
      ...healthy,
      monitoredReceipts: 10,
      lateReceipts: 4,
      lateReceiptRecipients: 4,
    }),
    true,
  );
  assert.equal(
    reminderDeliveryHealthy({
      ...healthy,
      monitoredReceipts: 6,
      lateReceipts: 3,
      lateReceiptRecipients: 2,
    }),
    false,
  );
  assert.equal(
    reminderDeliveryHealthy({
      ...healthy,
      lateReceipts: 3,
      lateReceiptRecipients: 3,
    }),
    false,
  );
  assert.equal(
    reminderDeliveryHealthy({
      ...healthy,
      lateReceipts: 2,
      lateReceiptRecipients: 2,
    }),
    true,
  );
  assert.equal(reminderDeliveryHealthy({ ...healthy, deadLetters: 1 }), false);
  assert.equal(
    reminderDeliveryHealthy({ ...healthy, failedAttempts: 3 }),
    false,
  );
  assert.equal(
    reminderDeliveryHealthy({ ...healthy, maxDispatchLagSeconds: 121 }),
    false,
  );
});

await test('one unconfirmed push of one device keeps the monitor healthy', async (t) => {
  const app = fastify();
  const stop = startNotificationHealth(
    app,
    async () => ({
      ...healthy,
      acceptedWithoutReceipt: 1,
      monitoredReceipts: 1,
      monitoredReceiptGaps: 1,
      receiptResends: 1,
      maxDispatchLagSeconds: 9,
    }),
    () => {},
  );
  t.after(async () => {
    await stop();
    await app.close();
  });
  await setImmediate();
  const response = await app.inject({
    method: 'GET',
    url: '/health/reminders',
  });
  assert.equal(response.statusCode, 200);
  assert.equal(response.body, 'ok');
  assert.equal(
    reminderDeliveryHealthy({
      ...healthy,
      monitoredReceipts: 1,
      lateReceipts: 1,
    }),
    true,
  );
});

await test('the devices of one person do not fail the monitor at once', () => {
  assert.equal(
    reminderDeliveryHealthy({
      ...healthy,
      acceptedWithoutReceipt: 3,
      monitoredReceipts: 3,
      monitoredReceiptGaps: 3,
      receiptGapRecipients: 1,
    }),
    true,
  );
  assert.equal(
    reminderDeliveryHealthy({
      ...healthy,
      lateReceipts: 5,
      lateReceiptRecipients: 1,
    }),
    true,
  );
});

await test('one active person without reminders for a day fails the monitor', () => {
  assert.equal(
    reminderDeliveryHealthy({ ...healthy, silentRecipients: 1 }),
    false,
  );
});
