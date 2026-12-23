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
  goneDeliveries: 0,
  goneRecipients: 0,
  finishedDeliveries: 0,
  acceptedWithoutReceipt: 0,
  unknownReceiptGaps: 0,
  monitoredReceipts: 0,
  monitoredReceiptGaps: 0,
  lateReceipts: 0,
  receiptFailureRecipients: 0,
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
    receiptFailureRecipients: 2,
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

await test('the receipts fail the monitor only for many pushes of two or more people', () => {
  for (const [gaps, late, people, monitored, expected] of [
    [3, 0, 2, 6, false],
    [0, 3, 2, 6, false],
    [2, 3, 2, 5, false],
    [2, 1, 2, 3, false],
    [3, 0, 2, 7, true],
    [2, 0, 2, 2, true],
    [3, 0, 1, 3, true],
    [2, 3, 1, 5, true],
  ] as const)
    assert.equal(
      reminderDeliveryHealthy({
        ...healthy,
        monitoredReceiptGaps: gaps,
        lateReceipts: late,
        receiptFailureRecipients: people,
        monitoredReceipts: monitored,
      }),
      expected,
      `${gaps} gaps and ${late} late receipts of ${people} people`,
    );
});

await test('the answers that a channel is gone fail the monitor only for three people and half of the deliveries', () => {
  for (const [people, gone, finished, expected] of [
    [2, 4, 4, true],
    [3, 3, 7, true],
    [3, 3, 6, false],
    [4, 4, 4, false],
  ] as const)
    assert.equal(
      reminderDeliveryHealthy({
        ...healthy,
        goneRecipients: people,
        goneDeliveries: gone,
        finishedDeliveries: finished,
      }),
      expected,
      `${gone} of ${finished} deliveries, ${people} people`,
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
