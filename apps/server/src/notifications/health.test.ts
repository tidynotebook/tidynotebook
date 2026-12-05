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
  monitoredReceipts: 0,
  monitoredReceiptGaps: 0,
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
    reminderDeliveryHealthy({ ...healthy, acceptedWithoutReceipt: 100 }),
    true,
  );
  assert.equal(
    reminderDeliveryHealthy({ ...health, monitoredReceipts: 7 }),
    true,
  );
  assert.equal(
    reminderDeliveryHealthy({
      ...health,
      monitoredReceipts: 2,
      monitoredReceiptGaps: 2,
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
