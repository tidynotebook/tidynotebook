import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import {
  readBrowserErrorSettings,
  readSentrySettings,
  SentrySettingsError,
} from './settings.ts';

const dsn = 'https://public@o1.ingest.de.sentry.io/42';

await test('no DSN means no adapter', () => {
  assert.equal(readSentrySettings({}), null);
  assert.equal(readSentrySettings({ TIDYNOTEBOOK_SENTRY_DSN: '' }), null);
});

await test('a setting without a DSN is refused', () => {
  assert.throws(
    () => readSentrySettings({ TIDYNOTEBOOK_SENTRY_ENVIRONMENT: 'staging' }),
    (error: unknown) =>
      error instanceof SentrySettingsError &&
      error.issues[0] ===
        'TIDYNOTEBOOK_SENTRY_ENVIRONMENT: set TIDYNOTEBOOK_SENTRY_DSN or TIDYNOTEBOOK_SENTRY_WEB_DSN too.',
  );
});

await test('the browser DSN alone names the environment of its reports', () => {
  const settings = {
    TIDYNOTEBOOK_SENTRY_WEB_DSN: dsn,
    TIDYNOTEBOOK_SENTRY_ENVIRONMENT: 'staging',
  };
  assert.equal(readSentrySettings(settings), null);
  assert.deepEqual(readBrowserErrorSettings(settings), {
    dsn,
    environment: 'staging',
  });
  assert.equal(
    readBrowserErrorSettings({ TIDYNOTEBOOK_SENTRY_WEB_DSN: '' }),
    null,
  );
});

await test('a browser DSN that names no project is refused', () => {
  assert.throws(
    () =>
      readBrowserErrorSettings({
        TIDYNOTEBOOK_SENTRY_WEB_DSN:
          'https://public@o1.ingest.de.sentry.io/web',
      }),
    (error: unknown) =>
      error instanceof SentrySettingsError &&
      error.issues[0]?.startsWith('TIDYNOTEBOOK_SENTRY_WEB_DSN:') === true,
  );
});

await test('a full DSN reads with its defaults', () => {
  assert.deepEqual(
    readSentrySettings({
      TIDYNOTEBOOK_SENTRY_DSN: dsn,
      TIDYNOTEBOOK_BUILD_COMMIT: 'a'.repeat(40),
      TIDYNOTEBOOK_BUILD_VERSION: '0.39.0+aaaaaaaa',
    }),
    {
      dsn,
      environment: null,
      tracesSampleRate: 0.05,
      release: 'a'.repeat(40),
      appVersion: '0.39.0+aaaaaaaa',
    },
  );
  assert.equal(
    readSentrySettings({
      TIDYNOTEBOOK_SENTRY_DSN: dsn,
      TIDYNOTEBOOK_SENTRY_TRACES_SAMPLE_RATE: '0.25',
    })?.tracesSampleRate,
    0.25,
  );
});

await test('a server without a commit or with a wrong text says so', () => {
  const version = (commit: string, text: string) =>
    readSentrySettings({
      TIDYNOTEBOOK_SENTRY_DSN: dsn,
      TIDYNOTEBOOK_BUILD_COMMIT: commit,
      TIDYNOTEBOOK_BUILD_VERSION: text,
    })?.appVersion;
  assert.equal(version('', ''), 'development');
  assert.equal(version('a'.repeat(40), ''), 'unknown');
  assert.equal(version('a'.repeat(40), '0.39.0+bbbbbbbb'), 'unknown');
});

await test('a wrong value names its variable and never the value', () => {
  for (const [name, value] of [
    ['TIDYNOTEBOOK_SENTRY_DSN', 'http://public@host/1'],
    ['TIDYNOTEBOOK_SENTRY_DSN', 'https://host/1'],
    ['TIDYNOTEBOOK_SENTRY_ENVIRONMENT', 'Prod Env'],
    ['TIDYNOTEBOOK_SENTRY_TRACES_SAMPLE_RATE', '2'],
  ] as const) {
    assert.throws(
      () => readSentrySettings({ TIDYNOTEBOOK_SENTRY_DSN: dsn, [name]: value }),
      (error: unknown) =>
        error instanceof SentrySettingsError &&
        error.issues.some((issue) => issue.startsWith(`${name}:`)) &&
        !error.message.includes(value),
    );
  }
});

await test('the Compose values of a DSN-only start read as the defaults', () => {
  const settings = readSentrySettings({
    TIDYNOTEBOOK_SENTRY_DSN: 'https://public@o1.ingest.de.sentry.io/42',
    TIDYNOTEBOOK_SENTRY_ENVIRONMENT: '',
    TIDYNOTEBOOK_SENTRY_TRACES_SAMPLE_RATE: '',
  });
  assert.equal(settings?.environment, null);
  assert.equal(settings?.tracesSampleRate, 0.05);
});

await test('the real preload starts with the Compose values of a DSN-only start', () => {
  const result = spawnSync(
    process.execPath,
    [
      '--conditions=source',
      '--import',
      new URL('./instrument.ts', import.meta.url).href,
      '-e',
      'process.stdout.write("started")',
    ],
    {
      env: {
        PATH: process.env['PATH'] ?? '',
        TIDYNOTEBOOK_SENTRY_DSN: 'https://public@127.0.0.1:9/42',
        TIDYNOTEBOOK_SENTRY_ENVIRONMENT: '',
        TIDYNOTEBOOK_SENTRY_TRACES_SAMPLE_RATE: '',
      },
      encoding: 'utf8',
      timeout: 30_000,
    },
  );
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout, 'started');
});
