import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import fastify from 'fastify';
import {
  createNotificationReceipts,
  mountNotificationReceipt,
} from './receipts.ts';

await test('only a receipt signed for this installation reaches the store', async (t) => {
  const app = fastify();
  t.after(() => app.close());
  const ids: string[] = [];
  const receipts = createNotificationReceipts('unit test secret');
  mountNotificationReceipt(app, receipts, async (id) => {
    ids.push(id);
  });
  const id = randomUUID();
  const receipt = receipts.issue(id);
  const url = '/api/notification-receipt';
  const post = (value: unknown) =>
    app.inject({ method: 'POST', url, payload: { receipt: value } });
  assert.equal((await post(null)).statusCode, 400);
  assert.equal(
    (await post(createNotificationReceipts('another install').issue(id)))
      .statusCode,
    400,
  );
  assert.deepEqual(ids, []);
  assert.equal((await post(receipt)).statusCode, 204);
  assert.deepEqual(ids, [id]);
});
