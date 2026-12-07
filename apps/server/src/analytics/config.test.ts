import assert from 'node:assert/strict';
import test from 'node:test';
import { readAnalyticsConfig } from './config.ts';

const sources = {
  projectKey: 'NOTESAPP_ANALYTICS_POSTHOG_KEY',
  idKey: 'NOTESAPP_ANALYTICS_ID_KEY',
};
const idKey = 'a'.repeat(32);

await test('analytics is off when nothing names a sink', () => {
  assert.deepEqual(readAnalyticsConfig({}, sources), {
    ok: true,
    config: { sink: 'off' },
  });
  assert.deepEqual(
    readAnalyticsConfig(
      { NOTESAPP_ANALYTICS: 'off', NOTESAPP_ANALYTICS_POSTHOG_KEY: 'x' },
      sources,
    ),
    { ok: true, config: { sink: 'off' } },
  );
});

await test('the log sink needs a pseudonym key and takes the policy', () => {
  assert.deepEqual(
    readAnalyticsConfig(
      {
        NOTESAPP_ANALYTICS: 'log',
        NOTESAPP_ANALYTICS_ID_KEY: idKey,
        NOTESAPP_ANALYTICS_MIN_PRIORITY: 'p1',
        NOTESAPP_ANALYTICS_DISABLED_EVENTS: 'note.edited',
      },
      sources,
    ),
    {
      ok: true,
      config: {
        sink: 'log',
        idKey,
        policy: { minPriority: 'p1', disabledEvents: ['note.edited'] },
      },
    },
  );
  const short = readAnalyticsConfig(
    { NOTESAPP_ANALYTICS: 'log', NOTESAPP_ANALYTICS_ID_KEY: 'short-secret' },
    sources,
  );
  assert.equal(short.ok, false);
  assert.ok(!JSON.stringify(short).includes('short-secret'));
});

await test('the PostHog sink needs an https origin and a project key', () => {
  assert.deepEqual(
    readAnalyticsConfig(
      {
        NOTESAPP_ANALYTICS: 'posthog',
        NOTESAPP_ANALYTICS_ID_KEY: idKey,
        NOTESAPP_ANALYTICS_POSTHOG_HOST: 'https://eu.i.posthog.com',
        NOTESAPP_ANALYTICS_POSTHOG_KEY: 'phc_key',
      },
      sources,
    ),
    {
      ok: true,
      config: {
        sink: 'posthog',
        idKey,
        host: 'https://eu.i.posthog.com',
        projectKey: 'phc_key',
        policy: { minPriority: 'p2', disabledEvents: [] },
      },
    },
  );
  for (const host of [
    undefined,
    'http://eu.i.posthog.com',
    'https://eu.i.posthog.com/batch',
    'https://user:secret@eu.i.posthog.com',
  ]) {
    const read = readAnalyticsConfig(
      {
        NOTESAPP_ANALYTICS: 'posthog',
        NOTESAPP_ANALYTICS_ID_KEY: idKey,
        NOTESAPP_ANALYTICS_POSTHOG_KEY: 'phc_key',
        ...(host === undefined
          ? {}
          : { NOTESAPP_ANALYTICS_POSTHOG_HOST: host }),
      },
      sources,
    );
    assert.equal(read.ok, false, host);
  }
  const missingKey = readAnalyticsConfig(
    {
      NOTESAPP_ANALYTICS: 'posthog',
      NOTESAPP_ANALYTICS_ID_KEY: idKey,
      NOTESAPP_ANALYTICS_POSTHOG_HOST: 'https://eu.i.posthog.com',
    },
    { ...sources, projectKey: 'NOTESAPP_ANALYTICS_POSTHOG_KEY_FILE' },
  );
  assert.deepEqual(missingKey.ok ? [] : missingKey.issues, [
    'NOTESAPP_ANALYTICS_POSTHOG_KEY_FILE: the PostHog sink needs the project API key, up to 256 characters with no space.',
  ]);
});

await test('an unknown disabled event stops startup and is not echoed', () => {
  const read = readAnalyticsConfig(
    {
      NOTESAPP_ANALYTICS: 'log',
      NOTESAPP_ANALYTICS_ID_KEY: idKey,
      NOTESAPP_ANALYTICS_DISABLED_EVENTS: 'note.edited,note.edit',
    },
    sources,
  );
  assert.equal(read.ok, false);
  assert.ok(!JSON.stringify(read).includes('note.edit,'));
});
