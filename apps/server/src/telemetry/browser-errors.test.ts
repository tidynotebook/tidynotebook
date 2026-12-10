import assert from 'node:assert/strict';
import test from 'node:test';
import { AttemptCounters } from '../plugins/attempt-store.ts';
import { errorsKind } from '../routes/ingest.ts';
import {
  browserErrorEvent,
  browserErrorLimits,
  createBrowserErrorSink,
  envelopeTarget,
  eventEnvelope,
  type BrowserErrorReport,
} from './browser-errors.ts';
import type { BrowserErrorSettings } from './settings.ts';

const settings: BrowserErrorSettings = {
  dsn: 'https://webkey@o1.ingest.de.sentry.io/42',
  environment: 'staging',
  release: 'c'.repeat(40),
};

const id = '0b6f2d1c-9e01-4f1e-9a43-7c0e1a525d8e';

function report(event: unknown, accountId = 'account-1'): BrowserErrorReport {
  return { accountId, id, event, userAgent: 'Mozilla/5.0 Firefox/150.0' };
}

const browserEvent = {
  event_id: 'f'.repeat(32),
  timestamp: 1_765_000_000,
  platform: 'javascript',
  environment: 'forged',
  release: 'forged',
  message: 'note text',
  extra: { title: 'secret title' },
  user: { id: 'someone-else', email: 'a@example.com', ip_address: '{{auto}}' },
  tags: { 'http.route': '/forged', note: 'text' },
  contexts: { browser: { name: 'x' } },
  breadcrumbs: [{ category: 'console', message: 'note text' }],
  request: {
    url: 'https://app.example.com/w/:id/notes/:id?q=secret',
    headers: { Cookie: 'session=1' },
  },
  exception: {
    values: [
      {
        type: 'TypeError',
        value: "Cannot read properties of undefined (reading 'title')",
        mechanism: { type: 'onerror', handled: false, data: { x: 1 } },
        stacktrace: {
          frames: [
            {
              filename: 'https://app.example.com/assets/start-abc.js',
              function: 'render',
              lineno: 1,
              colno: 4200,
              in_app: true,
              vars: { note: 'text' },
              context_line: 'secret source',
            },
          ],
        },
      },
    ],
  },
};

await test('a report keeps the closed list of fields', () => {
  const event = browserErrorEvent(report(browserEvent), settings);
  assert.deepEqual(event, {
    event_id: id.replaceAll('-', ''),
    timestamp: 1_765_000_000,
    platform: 'javascript',
    level: 'error',
    message: '[removed]',
    tags: { 'http.route': '/w/:id/notes/:id' },
    request: {
      url: '/w/:id/notes/:id',
      headers: { 'User-Agent': 'Mozilla/5.0 Firefox/150.0' },
    },
    user: { id: 'account-1' },
    contexts: {},
    exception: {
      values: [
        {
          type: 'TypeError',
          value: '[removed]',
          mechanism: { type: 'onerror', handled: false },
          stacktrace: {
            frames: [
              {
                filename: 'https://app.example.com/assets/start-abc.js',
                function: 'render',
                lineno: 1,
                colno: 4200,
                in_app: true,
              },
            ],
          },
        },
      ],
    },
    breadcrumbs: [],
    environment: 'staging',
    release: `core@${'c'.repeat(40)}`,
  });
});

await test('a path that holds a value does not leave', () => {
  const event = browserErrorEvent(
    report({
      ...browserEvent,
      request: { url: 'https://app.example.com/w/0b6f2d1c/notes' },
    }),
    settings,
  );
  assert.equal(event?.['tags'] && Object.keys(event['tags']).length, 0);
  assert.deepEqual(event?.['request'], {
    headers: { 'User-Agent': 'Mozilla/5.0 Firefox/150.0' },
  });
});

await test('a report without an exception is dropped', () => {
  assert.equal(browserErrorEvent(report({ message: 'x' }), settings), null);
  assert.equal(browserErrorEvent(report('text'), settings), null);
});

await test('the envelope names the project of the DSN', () => {
  assert.deepEqual(envelopeTarget(settings.dsn), {
    url: 'https://o1.ingest.de.sentry.io/api/42/envelope/',
    auth: 'Sentry sentry_version=7, sentry_key=webkey, sentry_client=notesapp-ingest/1',
  });
  const lines = eventEnvelope(settings.dsn, { event_id: 'e1' }, 0).split('\n');
  assert.deepEqual(
    lines.map((line) => JSON.parse(line)),
    [
      {
        event_id: 'e1',
        sent_at: '1970-01-01T00:00:00.000Z',
        dsn: settings.dsn,
      },
      { type: 'event' },
      { event_id: 'e1' },
    ],
  );
});

function harness(status = 200, retryAfter: string | null = null) {
  const sent: string[] = [];
  let time = 1_000_000;
  const sink = createBrowserErrorSink({
    settings,
    attempts: new AttemptCounters(),
    now: () => time,
    send: async (_url, init) => {
      sent.push(typeof init?.body === 'string' ? init.body : '');
      return new Response(null, {
        status,
        headers: retryAfter === null ? {} : { 'retry-after': retryAfter },
      });
    },
  });
  return {
    sink,
    sent,
    advance: (ms: number) => {
      time += ms;
    },
  };
}

const settle = () => new Promise((resolve) => setImmediate(resolve));

await test('one account sends at most its daily share', async () => {
  const { sink, sent, advance } = harness();
  for (let index = 0; index < browserErrorLimits.accountDay + 3; index += 1) {
    await sink.accept(report(browserEvent));
    advance(3_600_000 / browserErrorLimits.hour + 1);
  }
  await settle();
  assert.equal(sent.length, browserErrorLimits.accountDay);
});

await test('the installation sends at most its hourly share', async () => {
  const { sink, sent } = harness();
  for (let index = 0; index < browserErrorLimits.hour + 5; index += 1)
    await sink.accept(report(browserEvent, `account-${String(index)}`));
  await settle();
  assert.equal(sent.length, browserErrorLimits.hour);
});

await test('a 429 of Sentry stops the sends for its wait', async () => {
  const { sink, sent, advance } = harness(429, '120');
  await sink.accept(report(browserEvent, 'a'));
  await settle();
  await sink.accept(report(browserEvent, 'b'));
  await settle();
  assert.equal(sent.length, 1);
  advance(121_000);
  await sink.accept(report(browserEvent, 'c'));
  await settle();
  assert.equal(sent.length, 2);
});

await test('the errors kind is off without a sink', () => {
  assert.equal(errorsKind(null).enabled(), false);
  assert.equal(errorsKind(null).honorsPrivacySignals, false);
});
