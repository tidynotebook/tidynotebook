import assert from 'node:assert/strict';
import test from 'node:test';
import { readSentrySettings, SentrySettingsError } from './settings.ts';

const dsn = 'https://public@o1.ingest.de.sentry.io/42';

await test('no DSN means no adapter', () => {
  assert.equal(readSentrySettings({}), null);
  assert.equal(readSentrySettings({ NOTESAPP_SENTRY_DSN: '' }), null);
});

await test('a setting without a DSN is refused', () => {
  assert.throws(
    () => readSentrySettings({ NOTESAPP_SENTRY_ENVIRONMENT: 'staging' }),
    (error: unknown) =>
      error instanceof SentrySettingsError &&
      error.issues[0] ===
        'NOTESAPP_SENTRY_ENVIRONMENT: set NOTESAPP_SENTRY_DSN too.',
  );
});

await test('a full DSN reads with its defaults', () => {
  assert.deepEqual(
    readSentrySettings({
      NOTESAPP_SENTRY_DSN: dsn,
      NOTESAPP_BUILD_COMMIT: 'a'.repeat(40),
    }),
    {
      dsn,
      environment: null,
      tracesSampleRate: 0.05,
      release: 'a'.repeat(40),
    },
  );
  assert.equal(
    readSentrySettings({
      NOTESAPP_SENTRY_DSN: dsn,
      NOTESAPP_SENTRY_TRACES_SAMPLE_RATE: '0.25',
    })?.tracesSampleRate,
    0.25,
  );
});

await test('a wrong value names its variable and never the value', () => {
  for (const [name, value] of [
    ['NOTESAPP_SENTRY_DSN', 'http://public@host/1'],
    ['NOTESAPP_SENTRY_DSN', 'https://host/1'],
    ['NOTESAPP_SENTRY_ENVIRONMENT', 'Prod Env'],
    ['NOTESAPP_SENTRY_TRACES_SAMPLE_RATE', '2'],
  ] as const) {
    assert.throws(
      () => readSentrySettings({ NOTESAPP_SENTRY_DSN: dsn, [name]: value }),
      (error: unknown) =>
        error instanceof SentrySettingsError &&
        error.issues.some((issue) => issue.startsWith(`${name}:`)) &&
        !error.message.includes(value),
    );
  }
});
