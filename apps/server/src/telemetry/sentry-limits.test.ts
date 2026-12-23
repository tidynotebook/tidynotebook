/**
 * The limits of the adapter: the sampling of request traces, the error
 * budget, and the deadline of each export.
 */
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import test from 'node:test';
import { createErrorBudget } from './error-budget.ts';
import { createTracesSampler, isUntracedPath } from './sentry.ts';
import { createDeadlineTransport } from './transport.ts';

await test('a probe is never traced, also when its span has no path', () => {
  const sample = createTracesSampler(1);
  for (const path of ['/api/health', '/api/ready', '/health', '/ready'])
    assert.equal(
      sample({
        name: 'GET',
        attributes: {},
        normalizedRequest: { url: `http://localhost${path}` },
      }),
      false,
      path,
    );
  assert.equal(
    sample({ name: 'GET', attributes: { 'url.path': '/health/live' } }),
    false,
  );
  assert.equal(
    sample({ name: 'GET', attributes: { 'url.path': '/api/notes' } }),
    true,
  );
  assert.equal(
    sample({ name: 'GET', attributes: { 'url.path': '/healthy' } }),
    true,
  );
});

await test('the high-volume paths with no trace value are never traced', () => {
  const sample = createTracesSampler(1);
  for (const path of [
    '/api/workspaces/ws_1/sync/changes',
    '/api/sync/notices',
    '/api/sync/protocol',
    '/api/auth/get-session',
    '/api/ingest',
    '/api/operator/events',
    '/assets/index-abc123.js',
    '/sw.js',
    '/favicon.ico',
    '/manifest.webmanifest',
  ]) {
    assert.equal(isUntracedPath(path), true, path);
    assert.equal(
      sample({
        name: 'GET',
        attributes: {},
        normalizedRequest: { url: `http://localhost${path}?cursor=9` },
      }),
      false,
      path,
    );
  }
  for (const path of [
    '/api/workspaces/ws_1/sync/revisions',
    '/api/workspaces/ws_1/sync/snapshots',
    '/api/workspaces/ws_1/changes',
    '/api/auth/sign-in/email',
    '/api/registrations/open',
    '/api/operator/accounts',
    '/mcp',
    '/published/token',
  ])
    assert.equal(isUntracedPath(path), false, path);
});

await test('the local random value decides, never an incoming trace', () => {
  let next = 0.5;
  const sample = createTracesSampler(0.05, () => next);
  const incoming = {
    name: 'POST',
    attributes: {},
    normalizedRequest: { url: '/api/workspaces' },
    parentSampled: true,
    parentSampleRate: 1,
  };
  assert.equal(sample(incoming), false);
  next = 0.01;
  assert.equal(sample({ ...incoming, parentSampled: false }), true);
});

await test('the error budget refuses the events over its limit in a window', () => {
  const allow = createErrorBudget(2, 1000);
  assert.deepEqual(
    [allow(0), allow(10), allow(20), allow(999)],
    [true, true, false, false],
  );
  assert.equal(allow(1000), true);
});

await test('an export to a stalled endpoint ends at its deadline', async () => {
  // The endpoint takes the request and never answers, as a stalled TLS
  // terminator does.
  const server = createServer(() => {});
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', resolve);
  });
  try {
    const address = server.address();
    assert.ok(address !== null && typeof address === 'object');
    const transport = createDeadlineTransport(
      200,
      new AbortController().signal,
    )({
      url: `http://127.0.0.1:${String(address.port)}/api/42/envelope/`,
      recordDroppedEvent: () => {},
    });
    const started = performance.now();
    await transport
      .send([
        {},
        [
          [
            { type: 'check_in' },
            { check_in_id: 'a', monitor_slug: 'job', status: 'ok' },
          ],
        ],
      ])
      .then(
        () => undefined,
        () => undefined,
      );
    assert.ok(performance.now() - started < 2000);
  } finally {
    server.closeAllConnections();
    server.close();
  }
});

await test('the stop cancels an export that has not ended', async () => {
  const server = createServer(() => {});
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', resolve);
  });
  try {
    const address = server.address();
    assert.ok(address !== null && typeof address === 'object');
    const stop = new AbortController();
    const transport = createDeadlineTransport(
      60_000,
      stop.signal,
    )({
      url: `http://127.0.0.1:${String(address.port)}/api/42/envelope/`,
      recordDroppedEvent: () => {},
    });
    const started = performance.now();
    const sending = transport
      .send([
        {},
        [
          [
            { type: 'check_in' },
            { check_in_id: 'a', monitor_slug: 'job', status: 'ok' },
          ],
        ],
      ])
      .then(
        () => undefined,
        () => undefined,
      );
    setTimeout(() => {
      stop.abort();
    }, 100);
    await sending;
    assert.ok(performance.now() - started < 2000);
  } finally {
    server.closeAllConnections();
    server.close();
  }
});

type ExportOutcome = {
  readonly bodies: readonly string[];
  readonly dropped: readonly string[];
  readonly delivered: boolean;
};

/** Sends one batch of three logs to an endpoint that gives these answers. */
async function exportLogs(
  answers: readonly (number | 'reset')[],
): Promise<ExportOutcome> {
  const bodies: string[] = [];
  const server = createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on('data', (chunk: Buffer) => chunks.push(chunk));
    request.on('end', () => {
      bodies.push(Buffer.concat(chunks).toString());
      const answer = answers[bodies.length - 1] ?? 200;
      if (answer === 'reset') request.socket.destroy();
      else response.writeHead(answer).end();
    });
  });
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', resolve);
  });
  const dropped: string[] = [];
  try {
    const address = server.address();
    assert.ok(address !== null && typeof address === 'object');
    const transport = createDeadlineTransport(
      2000,
      new AbortController().signal,
      10,
    )({
      url: `http://127.0.0.1:${String(address.port)}/api/42/envelope/`,
      recordDroppedEvent: (reason, category, count) => {
        dropped.push(`${reason} ${category} ${String(count)}`);
      },
    });
    const delivered = await transport
      .send([
        {},
        [
          [
            {
              type: 'log',
              item_count: 3,
              content_type: 'application/vnd.sentry.items.log+json',
            },
            {
              items: [
                { timestamp: 0, level: 'warn', body: 'database.query_failed' },
                { timestamp: 0, level: 'error', body: 'http.request.failed' },
                { timestamp: 0, level: 'info', body: 'http.request.completed' },
              ],
            },
          ],
        ],
      ])
      .then(
        () => true,
        () => false,
      );
    return { bodies, dropped, delivered };
  } finally {
    server.closeAllConnections();
    server.close();
  }
}

await test('an export that Sentry takes is sent once', async () => {
  const outcome = await exportLogs([200]);
  assert.equal(outcome.bodies.length, 1);
  assert.deepEqual(outcome.dropped, []);
  assert.equal(outcome.delivered, true);
});

await test('a transient answer gets one more attempt with the same batch', async () => {
  for (const status of [408, 500, 502, 503]) {
    const outcome = await exportLogs([status, 200]);
    assert.equal(outcome.bodies.length, 2, String(status));
    assert.equal(outcome.bodies[1], outcome.bodies[0]);
    assert.deepEqual(outcome.dropped, [], String(status));
    assert.equal(outcome.delivered, true, String(status));
  }
});

await test('a closed connection gets one more attempt', async () => {
  const outcome = await exportLogs(['reset', 200]);
  assert.equal(outcome.bodies.length, 2);
  assert.deepEqual(outcome.dropped, []);
  assert.equal(outcome.delivered, true);

  const twice = await exportLogs(['reset', 503, 200]);
  assert.equal(twice.bodies.length, 2);
  assert.deepEqual(twice.dropped, ['network_error log_item 3']);
  assert.equal(twice.delivered, false);
});

await test('a batch that Sentry still refuses counts as lost, not as sent', async () => {
  const transient = await exportLogs([502, 502]);
  assert.equal(transient.bodies.length, 2);
  assert.deepEqual(transient.dropped, ['network_error log_item 3']);
  assert.equal(transient.delivered, false);

  const refused = await exportLogs([400]);
  assert.equal(refused.bodies.length, 1);
  assert.deepEqual(refused.dropped, ['network_error log_item 3']);
  assert.equal(refused.delivered, false);
});

await test('the SDK keeps its own handling of 413 and 429', async () => {
  const tooLarge = await exportLogs([413]);
  assert.equal(tooLarge.bodies.length, 1);
  assert.deepEqual(tooLarge.dropped, ['send_error log_item 3']);

  const limited = await exportLogs([429]);
  assert.equal(limited.bodies.length, 1);
  assert.deepEqual(limited.dropped, []);
  assert.equal(limited.delivered, true);
});
