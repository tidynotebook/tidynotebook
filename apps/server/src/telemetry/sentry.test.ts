/**
 * The adapter, started with a transport that keeps each envelope, sends no
 * address, credential or note text in an error, a log or a metric.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import * as Sentry from '@sentry/node';
import Fastify from 'fastify';
import { createServerLogger } from '../logging.ts';
import { attachLogContext, addRequestLogContext } from '../log-context.ts';
import { telemetry } from '../telemetry.ts';
import { startSentry } from './sentry.ts';

const sent: string[] = [];

await startSentry(
  {
    dsn: 'https://public@o1.ingest.de.sentry.io/42',
    environment: 'test',
    tracesSampleRate: 1,
    release: null,
  },
  (options) =>
    Sentry.createTransport(options, async (request) => {
      const body = request.body;
      sent.push(
        typeof body === 'string' ? body : new TextDecoder().decode(body),
      );
      return { statusCode: 200 };
    }),
);

await test('an error, a log and a metric leave the process scrubbed', async () => {
  const app = Fastify({ genReqId: () => 'request-1' });
  const logger = createServerLogger(app.log);
  attachLogContext(app);
  app.addHook('preHandler', async (request) => {
    addRequestLogContext(request, {
      accountId: 'account-1',
      clientKind: 'web',
    });
  });
  app.post('/api/workspaces/:workspaceId/notes', async (request) => {
    telemetry().reportFault(
      new Error('cannot save "my secret diary" for person@example.com'),
      { accountId: 'account-1', workspaceId: 'ws-1' },
    );
    logger.emit('database.query_failed', {
      pool: 'content',
      kind: 'statement_timeout',
    });
    logger.emit('database.checkout_failed', {
      pool: 'identity',
      waitMs: 1000,
      cause: 'queue_timeout',
    });
    logger.emit('http.request.completed', {
      method: 'POST',
      url: '/api/workspaces/ws-1/notes?q=person@example.com',
      statusCode: 500,
      durationMs: 12,
    });
    return { id: request.id };
  });
  try {
    await app.inject({
      method: 'POST',
      url: '/api/workspaces/ws-1/notes?q=diary',
      headers: {
        cookie: 'session=cookie-secret',
        authorization: 'Bearer bearer-secret',
      },
      payload: { text: 'my secret diary' },
    });
  } finally {
    await app.close();
  }
  await Sentry.flush(2000);
  const all = sent.join('\n');
  for (const secret of [
    'my secret diary',
    'person@example.com',
    'cookie-secret',
    'bearer-secret',
    'q=diary',
  ])
    assert.equal(all.includes(secret), false, `sent: ${secret}`);
  assert.match(all, /"type":"Error"/);
  assert.match(all, /database\.query_failed/);
  assert.match(all, /db\.query\.fault/);
  assert.match(all, /db\.checkout\.failure/);
  assert.match(all, /queue_timeout/);
  assert.match(all, /account-1/);
  assert.match(all, /ws-1/);
});
