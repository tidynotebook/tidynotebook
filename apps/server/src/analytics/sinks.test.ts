import assert from 'node:assert/strict';
import test from 'node:test';
import { postHogSink, SinkError } from './sinks.ts';

const event = {
  uuid: '00000000-0000-4000-8000-000000000009',
  name: 'account.signed_in',
  distinctId: 'pseudonym',
  timestamp: '2026-12-08T10:00:00.000Z',
  properties: { feature: 'account' },
};

await test('the PostHog sink posts one batch with GeoIP off', async () => {
  const calls: { url: string; body: unknown }[] = [];
  const sink = postHogSink({
    projectKey: 'phc_test',
    post: (url, body) => {
      calls.push({ url, body: JSON.parse(body) });
      return Promise.resolve(200);
    },
  });
  await sink.send([event]);
  assert.deepEqual(calls, [
    {
      url: 'https://eu.i.posthog.com/batch/',
      body: {
        api_key: 'phc_test',
        batch: [
          {
            event: 'account.signed_in',
            uuid: event.uuid,
            timestamp: event.timestamp,
            properties: {
              feature: 'account',
              distinct_id: 'pseudonym',
              $geoip_disable: true,
              $lib: 'tidynotebook-server',
            },
          },
        ],
      },
    },
  ]);
});

await test('the PostHog sink marks each event with the environment it names', async () => {
  const bodies: unknown[] = [];
  const sink = postHogSink({
    projectKey: 'phc_test',
    environment: 'staging',
    post: (_url, body) => {
      bodies.push(JSON.parse(body));
      return Promise.resolve(200);
    },
  });
  await sink.send([event]);
  assert.deepEqual(bodies, [
    {
      api_key: 'phc_test',
      batch: [
        {
          event: 'account.signed_in',
          uuid: event.uuid,
          timestamp: event.timestamp,
          properties: {
            feature: 'account',
            distinct_id: 'pseudonym',
            $geoip_disable: true,
            $lib: 'tidynotebook-server',
            environment: 'staging',
          },
        },
      ],
    },
  ]);
});

await test('a failed answer says whether the batch can be sent again', async () => {
  const cases: readonly [number, boolean][] = [
    [429, true],
    [503, true],
    [400, false],
    [401, false],
  ];
  for (const [status, retry] of cases) {
    const sink = postHogSink({
      projectKey: 'phc_test',
      post: () => Promise.resolve(status),
    });
    await assert.rejects(
      sink.send([event]),
      (error) =>
        error instanceof SinkError &&
        error.retry === retry &&
        error.reason === `status ${String(status)}`,
    );
  }
});

await test('a network failure can be sent again', async () => {
  const sink = postHogSink({
    projectKey: 'phc_test',
    post: () => Promise.reject(new TypeError('connect failed')),
  });
  await assert.rejects(
    sink.send([event]),
    (error) => error instanceof SinkError && error.retry,
  );
});

await test('an abort at shutdown stops the send', async () => {
  const stop = new AbortController();
  const sink = postHogSink({
    projectKey: 'phc_test',
    post: (_url, _body, signal) =>
      new Promise((_resolve, reject) => {
        signal.addEventListener('abort', () => {
          reject(signal.reason);
        });
      }),
  });
  const sending = sink.send([event], stop.signal);
  stop.abort();
  await assert.rejects(sending, (error) => error instanceof SinkError);
});
