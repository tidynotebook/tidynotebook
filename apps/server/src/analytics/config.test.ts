import assert from 'node:assert/strict';
import test from 'node:test';
import { readAnalyticsConfig } from './config.ts';

const sources = {
  projectKey: 'NOTESAPP_ANALYTICS_POSTHOG_KEY',
  idKey: 'NOTESAPP_ANALYTICS_ID_KEY',
};
const idKey = 'a'.repeat(32);
const origin = 'https://app.tidynotebook.com';

await test('analytics is off when nothing names a sink', () => {
  assert.deepEqual(readAnalyticsConfig({}, sources, [origin]), {
    ok: true,
    config: { sink: 'off' },
  });
  assert.deepEqual(
    readAnalyticsConfig(
      { NOTESAPP_ANALYTICS: 'off', NOTESAPP_ANALYTICS_POSTHOG_KEY: 'x' },
      sources,
      [origin],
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
      [origin],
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
    [origin],
  );
  assert.equal(short.ok, false);
  assert.ok(!JSON.stringify(short).includes('short-secret'));
});

await test('the PostHog sink runs only at the hosted origin it names', () => {
  assert.deepEqual(
    readAnalyticsConfig(
      {
        NOTESAPP_ANALYTICS: 'posthog',
        NOTESAPP_ANALYTICS_HOSTED: 'true',
        NOTESAPP_ANALYTICS_ID_KEY: idKey,
        NOTESAPP_ANALYTICS_HOSTED_ORIGIN: `${origin}/`,
        NOTESAPP_ANALYTICS_POSTHOG_KEY: 'phc_key',
      },
      sources,
      [origin],
    ),
    {
      ok: true,
      config: {
        sink: 'posthog',
        idKey,
        projectKey: 'phc_key',
        policy: { minPriority: 'p2', disabledEvents: [] },
      },
    },
  );
  // A configuration copied to a self-hosted installation names another
  // origin, so it stops at startup.
  for (const hosted of [undefined, 'not a url', 'https://notes.example.org'])
    assert.deepEqual(
      readAnalyticsConfig(
        {
          NOTESAPP_ANALYTICS: 'posthog',
          NOTESAPP_ANALYTICS_HOSTED: 'true',
          NOTESAPP_ANALYTICS_ID_KEY: idKey,
          NOTESAPP_ANALYTICS_POSTHOG_KEY: 'phc_key',
          ...(hosted === undefined
            ? {}
            : { NOTESAPP_ANALYTICS_HOSTED_ORIGIN: hosted }),
        },
        sources,
        [origin],
      ),
      {
        ok: false,
        issues: [
          'NOTESAPP_ANALYTICS_HOSTED_ORIGIN: the PostHog sink belongs to the hosted service. Set it to an origin that this deployment serves, such as NOTESAPP_ORIGIN.',
        ],
      },
      hosted,
    );
  const missingKey = readAnalyticsConfig(
    {
      NOTESAPP_ANALYTICS: 'posthog',
      NOTESAPP_ANALYTICS_HOSTED: 'true',
      NOTESAPP_ANALYTICS_ID_KEY: idKey,
      NOTESAPP_ANALYTICS_HOSTED_ORIGIN: origin,
    },
    { ...sources, projectKey: 'NOTESAPP_ANALYTICS_POSTHOG_KEY_FILE' },
    [origin],
  );
  assert.deepEqual(missingKey.ok ? [] : missingKey.issues, [
    'NOTESAPP_ANALYTICS_POSTHOG_KEY_FILE: the PostHog sink needs the project API key, up to 256 characters with no space.',
  ]);
});

await test('the PostHog sink takes an optional environment name and refuses a wrong one', () => {
  const hosted = {
    NOTESAPP_ANALYTICS: 'posthog',
    NOTESAPP_ANALYTICS_HOSTED: 'true',
    NOTESAPP_ANALYTICS_ID_KEY: idKey,
    NOTESAPP_ANALYTICS_HOSTED_ORIGIN: origin,
    NOTESAPP_ANALYTICS_POSTHOG_KEY: 'phc_key',
  };
  for (const environment of [undefined, ''] as const) {
    const read = readAnalyticsConfig(
      {
        ...hosted,
        ...(environment === undefined
          ? {}
          : { NOTESAPP_ANALYTICS_ENVIRONMENT: environment }),
      },
      sources,
      [origin],
    );
    assert.equal(read.ok && 'environment' in read.config, false);
  }
  const named = readAnalyticsConfig(
    { ...hosted, NOTESAPP_ANALYTICS_ENVIRONMENT: 'staging' },
    sources,
    [origin],
  );
  assert.equal(
    named.ok && named.config.sink === 'posthog'
      ? named.config.environment
      : null,
    'staging',
  );
  for (const wrong of ['Staging', '1st', 'pre prod', 'a'.repeat(33)])
    assert.deepEqual(
      readAnalyticsConfig(
        { ...hosted, NOTESAPP_ANALYTICS_ENVIRONMENT: wrong },
        sources,
        [origin],
      ),
      {
        ok: false,
        issues: [
          'NOTESAPP_ANALYTICS_ENVIRONMENT: use 1 to 32 lowercase letters, digits and hyphens that start with a letter, such as staging, or leave it empty.',
        ],
      },
      wrong,
    );
});

await test('a self-hosted server keeps the PostHog sink off, even when the origins match', () => {
  for (const hosted of [undefined, 'false'])
    assert.deepEqual(
      readAnalyticsConfig(
        {
          NOTESAPP_ANALYTICS: 'posthog',
          NOTESAPP_ANALYTICS_ID_KEY: idKey,
          NOTESAPP_ANALYTICS_HOSTED_ORIGIN: 'https://notes.example.org',
          NOTESAPP_ANALYTICS_POSTHOG_KEY: 'phc_key',
          ...(hosted === undefined
            ? {}
            : { NOTESAPP_ANALYTICS_HOSTED: hosted }),
        },
        sources,
        ['https://notes.example.org'],
      ),
      {
        ok: false,
        issues: [
          'NOTESAPP_ANALYTICS_HOSTED: the PostHog sink belongs to the hosted service and is off on a self-hosted server. Use the log sink, or turn analytics off.',
        ],
      },
      hosted,
    );
});

await test('the hosted origin may be any origin that the deployment serves', () => {
  const read = readAnalyticsConfig(
    {
      NOTESAPP_ANALYTICS: 'posthog',
      NOTESAPP_ANALYTICS_HOSTED: 'true',
      NOTESAPP_ANALYTICS_ID_KEY: idKey,
      NOTESAPP_ANALYTICS_HOSTED_ORIGIN: 'https://staging.tidynotebook.com',
      NOTESAPP_ANALYTICS_POSTHOG_KEY: 'phc_key',
    },
    sources,
    [origin, 'https://staging.tidynotebook.com'],
  );
  assert.equal(read.ok, true);
});

await test('an unknown disabled event stops startup and is not echoed', () => {
  const read = readAnalyticsConfig(
    {
      NOTESAPP_ANALYTICS: 'log',
      NOTESAPP_ANALYTICS_ID_KEY: idKey,
      NOTESAPP_ANALYTICS_DISABLED_EVENTS: 'note.edited,note.edit',
    },
    sources,
    [origin],
  );
  assert.equal(read.ok, false);
  assert.ok(!JSON.stringify(read).includes('note.edit,'));
});
