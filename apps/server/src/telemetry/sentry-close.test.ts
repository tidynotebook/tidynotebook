/**
 * The stop of the adapter ends within its one deadline, also with an event
 * still in the SDK and an export that never ends.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import * as Sentry from '@sentry/node';
import { telemetry } from '../telemetry.ts';
import { startSentry } from './sentry.ts';

await startSentry(
  {
    dsn: 'https://public@o1.ingest.de.sentry.io/42',
    environment: 'test',
    tracesSampleRate: 0,
    release: null,
    appVersion: 'development',
  },
  (options) => Sentry.createTransport(options, () => new Promise(() => {})),
);

await test('the stop ends within its deadline with a stalled export', async () => {
  Sentry.addEventProcessor(
    (event) =>
      new Promise((resolve) => {
        setTimeout(() => resolve(event), 10_000).unref();
      }),
  );
  Sentry.captureException(new Error('first'));
  Sentry.captureMessage('second');
  const started = performance.now();
  await telemetry().close();
  const elapsed = performance.now() - started;
  assert.ok(elapsed < 2_600, `the stop took ${String(Math.round(elapsed))} ms`);
});
