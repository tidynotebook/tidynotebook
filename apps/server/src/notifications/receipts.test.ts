import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import fastify from 'fastify';
import { classifyError } from '../plugins/problem.ts';
import {
  createNotificationReceiptHandler,
  createNotificationReceipts,
} from './receipts.ts';

await test('only a receipt signed for this installation reaches the store', async (t) => {
  const app = fastify();
  t.after(() => app.close());
  const ids: string[] = [];
  let rateChecks = 0;
  const receipts = createNotificationReceipts('unit test secret');
  const record = createNotificationReceiptHandler(receipts, async (id) => {
    ids.push(id);
  });
  app.setErrorHandler((error, _request, reply) =>
    reply.status(classifyError(error).status).send(),
  );
  const url = '/api/notification-receipt';
  app.post(url, async (request, reply) => {
    const result = await record(request, reply, async () => {
      rateChecks++;
    });
    return reply.status(result.status).send(result.body);
  });
  const id = randomUUID();
  const receipt = receipts.issue(id);
  const post = (value: unknown) =>
    app.inject({ method: 'POST', url, payload: { receipt: value } });
  assert.equal((await post(null)).statusCode, 400);
  assert.equal(
    (await post(createNotificationReceipts('another install').issue(id)))
      .statusCode,
    400,
  );
  assert.deepEqual(ids, []);
  const replies = await Promise.all([post(receipt), post(receipt)]);
  assert.deepEqual(
    replies.map((reply) => reply.statusCode),
    [204, 204],
  );
  assert.equal((await post(receipt)).statusCode, 204);
  assert.deepEqual(ids, [id]);
  assert.equal(rateChecks, 3);
});
