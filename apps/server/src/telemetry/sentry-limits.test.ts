/**
 * The limits of the adapter: the sampling of request traces, the error
 * budget, and the deadline of each export.
 */
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import test from 'node:test';
import { createErrorBudget } from './error-budget.ts';
import { createDeadlineTransport, createTracesSampler } from './sentry.ts';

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
