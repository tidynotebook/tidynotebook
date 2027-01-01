/**
 * The adapter, started with a transport that keeps each envelope, sends no
 * address, credential or note text in an error, a log or a metric.
 */
import assert from 'node:assert/strict';
import { request } from 'node:http';
import test from 'node:test';
import * as Sentry from '@sentry/node';
import Fastify from 'fastify';
import { createServerLogger } from '../logging.ts';
import { attachLogContext, addRequestLogContext } from '../log-context.ts';
import { telemetry } from '../telemetry.ts';
import { shareErrorBudget } from './error-budget.ts';
import { forgetCapturedRequestHeader, startSentry } from './sentry.ts';

const sent: string[] = [];

await startSentry(
  {
    dsn: 'https://public@o1.ingest.de.sentry.io/42',
    environment: 'test',
    tracesSampleRate: 1,
    release: null,
    appVersion: '0.39.0+main.aaaaaaaa',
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

/** Each sent item of the type has the version of the build. */
function assertVersion(type: string): void {
  const records = sent.flatMap((body) => {
    const lines = body.split('\n');
    return lines.flatMap((line, index) => {
      if (!line.startsWith(`{"type":"${type}"`)) return [];
      const payload: unknown = JSON.parse(lines[index + 1] ?? '');
      assert.ok(typeof payload === 'object' && payload !== null);
      const items: unknown = 'items' in payload ? payload.items : [payload];
      assert.ok(Array.isArray(items));
      return items.map((item: unknown) => item);
    });
  });
  assert.ok(records.length > 0, type);
  for (const record of records)
    assert.match(
      JSON.stringify(record),
      /"app_version":(?:\{"value":)?"0\.39\.0\+main\.aaaaaaaa"/,
      type,
    );
}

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
      verb: 'commit',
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
  for (const type of ['event', 'log', 'trace_metric']) assertVersion(type);
  assert.match(all, /database\.query_failed/);
  assert.match(all, /db\.query\.fault/);
  assert.match(all, /"verb":\{"value":"commit"/);
  assert.match(all, /db\.checkout\.failure/);
  assert.match(all, /queue_timeout/);
  assert.match(all, /account-1/);
  assert.match(all, /ws-1/);
});

function get(
  port: number,
  target: string,
  headers: Readonly<Record<string, string>> = {},
): Promise<void> {
  return new Promise((resolve, reject) => {
    request({ host: '127.0.0.1', port, path: target, headers }, (response) => {
      response.resume();
      response.on('end', resolve);
    })
      .on('error', reject)
      .end();
  });
}

await test('a listening server sends route templates and no path value', async () => {
  // The SDK reads a request from the socket, so only a server that listens
  // shows the attributes of the HTTP integration, such as the full URL.
  sent.length = 0;
  const app = Fastify();
  app.get('/published/:token', async () => {
    throw new Error('the note "my secret diary" failed');
  });
  app.get('/api/workspaces/:workspaceId/notes', async () => ({ ok: true }));
  app.setErrorHandler(async (error, request, reply) => {
    telemetry().reportFault(
      error,
      {},
      { method: request.method, route: request.routeOptions.url ?? '' },
    );
    await reply.status(500).send({});
  });
  await app.listen({ host: '127.0.0.1', port: 0 });
  try {
    const address = app.server.address();
    assert.ok(address !== null && typeof address === 'object');
    await get(address.port, '/published/publication-token-1?ticket=t', {
      'x-forwarded-for': '203.0.113.9',
    });
    await get(address.port, '/api/workspaces/ws%20private%C3%A9/notes');
  } finally {
    await app.close();
  }
  await Sentry.flush(2000);
  const all = sent.join('\n');
  for (const secret of [
    'publication-token-1',
    'ticket',
    'private',
    '203.0.113.9',
    'my secret diary',
    'cpu_description',
    'kernel_version',
  ])
    assert.equal(all.includes(secret), false, `sent: ${secret}`);
  assert.match(all, /"url":"\/published\/\[redacted\]"/);
  assert.match(all, /"name":"GET \/api\/workspaces\/:workspaceId\/notes"/);
  assert.match(all, /"handled":true/);
  assertVersion('span');
});

await test('a span status and the probes send no text and no trace', async () => {
  sent.length = 0;
  const app = Fastify();
  app.get('/api/notes/:noteId', async () => {
    Sentry.startSpan({ name: 'db query' }, (span) => {
      // A driver span sets the text of its error as the status message.
      span.setStatus({ code: 2, message: 'value "secret-param-41" refused' });
    });
    return { ok: true };
  });
  app.get('/api/missing/:noteId', async () => {
    throw Object.assign(new Error('handled-secret-42 is not here'), {
      statusCode: 404,
    });
  });
  for (const probe of ['/health', '/ready', '/api/health', '/api/ready'])
    app.get(probe, async () => ({ ok: true }));
  app.setErrorHandler(async (_error, _request, reply) => {
    await reply.status(404).send({});
  });
  await app.listen({ host: '127.0.0.1', port: 0 });
  try {
    const address = app.server.address();
    assert.ok(address !== null && typeof address === 'object');
    await get(address.port, '/api/notes/n1');
    await get(address.port, '/api/missing/n2');
    for (const probe of ['/health', '/ready', '/api/health', '/api/ready'])
      await get(address.port, probe);
  } finally {
    await app.close();
  }
  await Sentry.flush(2000);
  const all = sent.join('\n');
  for (const secret of [
    'secret-param-41',
    'handled-secret-42',
    'status.message',
  ])
    assert.equal(all.includes(secret), false, `sent: ${secret}`);
  assert.match(all, /GET \/api\/notes\/:noteId/);
  assert.match(
    all,
    /"name":"db query"[^}]*"status":"error"|"status":"error"[^}]*"name":"db query"/,
  );
  for (const probe of ['/health', '/ready', '/api/health', '/api/ready'])
    assert.equal(all.includes(`GET ${probe}"`), false, `traced: ${probe}`);
});

await test('the SDK does not read the name of the host', () => {
  const client = Sentry.getClient();
  assert.ok(client);
  const options = client.getOptions();
  assert.ok(!('serverName' in options) || options.serverName === undefined);
});

await test('a removed header leaves the request copy of the SDK', () => {
  Sentry.withIsolationScope((scope) => {
    scope.setSDKProcessingMetadata({
      normalizedRequest: {
        method: 'GET',
        headers: { 'x-edge-proof': 'edge-secret', accept: 'text/html' },
      },
    });
    forgetCapturedRequestHeader('x-edge-proof');
    forgetCapturedRequestHeader('x-absent');
    assert.deepEqual(
      scope.getScopeData().sdkProcessingMetadata.normalizedRequest,
      {
        method: 'GET',
        headers: { accept: 'text/html' },
      },
    );
  });
});

await test('a fault has its code, leaves each six hours, and takes no place when the budget refuses it', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  t.after(() => shareErrorBudget(null));
  const leaves = async (): Promise<boolean> => {
    sent.length = 0;
    telemetry().reportFault(
      Object.assign(new Error('person@example.com'), { code: 'ECONNREFUSED' }),
      {},
    );
    await Sentry.flush(2000);
    return sent.some((body) => body.includes('"value":"ECONNREFUSED"'));
  };
  let admitted = false;
  shareErrorBudget({
    admit: async () => ({ admitted, ttl: 0 }),
    count: () => ({ current: 0, ttl: 0 }),
    read: () => ({ current: 0, ttl: 0 }),
  });
  const left: boolean[] = [];
  // One place in the code, because the SDK compares the stack of two events.
  for (const step of ['refused', 'admitted', 'again', 'later']) {
    admitted = step !== 'refused';
    if (step === 'later') t.mock.timers.tick(6 * 3_600_000);
    left.push(await leaves());
  }
  assert.deepEqual(left, [false, true, false, true]);
});
