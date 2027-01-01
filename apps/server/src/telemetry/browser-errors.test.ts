import assert from 'node:assert/strict';
import test from 'node:test';
import { errorsKind } from '../routes/ingest.ts';
import {
  browserErrorEvent,
  createBrowserErrorSink,
  envelopeTarget,
  eventEnvelope,
  type BrowserErrorReport,
} from './browser-errors.ts';
import type { BrowserErrorSettings } from './settings.ts';

const settings: BrowserErrorSettings = {
  dsn: 'https://webkey@o1.ingest.de.sentry.io/42',
  environment: 'staging',
};

const pageCommit = 'c'.repeat(40);
const pageVersion = '0.39.0+main.cccccccc';

const id = '0b6f2d1c-9e01-4f1e-9a43-7c0e1a525d8e';

function report(event: unknown, accountId = 'account-1'): BrowserErrorReport {
  return { accountId, id, event, userAgent: 'Mozilla/5.0 Firefox/150.0' };
}

const browserEvent = {
  event_id: 'f'.repeat(32),
  timestamp: 1_765_000_000,
  platform: 'javascript',
  environment: 'forged',
  release: `core@${pageCommit}`,
  message: 'note text',
  extra: { title: 'secret title' },
  user: { id: 'someone-else', email: 'a@example.com', ip_address: '{{auto}}' },
  tags: {
    app_version: pageVersion,
    'http.route': '/forged',
    note: 'text',
  },
  contexts: { browser: { name: 'x' } },
  breadcrumbs: [{ category: 'console', message: 'note text' }],
  debug_meta: {
    images: [
      {
        type: 'sourcemap',
        code_file: 'https://app.example.com/assets/start-abc.js',
        debug_id: '00000000-0000-4000-8000-000000000000',
      },
    ],
  },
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
    tags: { app_version: pageVersion, 'http.route': '/w/:id/notes/:id' },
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

function versionOf(release: unknown, version: unknown): unknown[] {
  const event = browserErrorEvent(
    report({ ...browserEvent, release, tags: { app_version: version } }),
    settings,
  );
  assert.ok(event);
  return [event['release'], Reflect.get(Object(event['tags']), 'app_version')];
}

await test('a report names the build of its page', () => {
  const release = `core@${pageCommit}`;
  for (const version of [pageVersion, '0.38.40+cccccccc'])
    assert.deepEqual(versionOf(release, version), [release, version]);
});

await test('a page without a commit is a development build', () => {
  assert.deepEqual(versionOf(undefined, 'development'), [
    undefined,
    'development',
  ]);
});

await test('a wrong or missing build of a page is unknown', () => {
  const release = `core@${pageCommit}`;
  for (const [sent, version] of [
    [undefined, undefined],
    [undefined, ''],
    [release, undefined],
    [undefined, pageVersion],
    [`core@${'d'.repeat(40)}`, pageVersion],
    ['core@', 'development'],
    [pageCommit, pageVersion],
    [`web@${pageCommit}`, pageVersion],
    [release, '0.39.0+main.cccccccc <b>'],
    [release, 'my secret note'],
    [{ toString: 'x' }, [pageVersion]],
  ])
    assert.deepEqual(versionOf(sent, version), [undefined, 'unknown']);
});

await test('a report without tags is of an unknown build', () => {
  const { tags: _tags, release: _release, ...older } = browserEvent;
  const event = browserErrorEvent(report(older), settings);
  assert.equal(event?.['release'], undefined);
  assert.deepEqual(event?.['tags'], {
    app_version: 'unknown',
    'http.route': '/w/:id/notes/:id',
  });
});

const startId = '3f1c2b4a-5d6e-4f70-8a9b-0c1d2e3f4a5b';

function withFrames(filenames: readonly string[]): unknown {
  return {
    ...browserEvent,
    exception: {
      values: [
        {
          type: 'TypeError',
          stacktrace: {
            frames: filenames.map((filename) => ({ filename, lineno: 1 })),
          },
        },
      ],
    },
  };
}

await test('the debug images name only the scripts of this build', () => {
  const event = browserErrorEvent(
    report(
      withFrames([
        'https://app.example.com/assets/start-abc.js',
        'https://app.example.com/assets/start-abc.js',
        'https://app.example.com/assets/unknown-1.js',
        'https://app.example.com/static/start-abc.js',
        'https://app.example.com/assets/start-abc.js?v=1#x',
        'assets/start-abc.js',
      ]),
    ),
    settings,
    new Map([['start-abc.js', startId]]),
  );
  assert.deepEqual(event?.['debug_meta'], {
    images: [
      {
        type: 'sourcemap',
        code_file: 'https://app.example.com/assets/start-abc.js',
        debug_id: startId,
      },
      {
        type: 'sourcemap',
        code_file: 'https://app.example.com/assets/start-abc.js?v=1#x',
        debug_id: startId,
      },
    ],
  });
});

await test('the debug images never come from the browser', () => {
  const forged = browserErrorEvent(report(browserEvent), settings);
  assert.equal(forged?.['debug_meta'], undefined);
  const own = browserErrorEvent(
    report(browserEvent),
    settings,
    new Map([['start-abc.js', startId]]),
  );
  assert.deepEqual(own?.['debug_meta'], {
    images: [
      {
        type: 'sourcemap',
        code_file: 'https://app.example.com/assets/start-abc.js',
        debug_id: startId,
      },
    ],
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
  assert.deepEqual(event?.['tags'], { app_version: pageVersion });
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
    auth: 'Sentry sentry_version=7, sentry_key=webkey, sentry_client=tidynotebook-ingest/1',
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
  const admitted: string[] = [];
  let refusal: 'daily_limit' | null = null;
  let time = 1_000_000;
  const sink = createBrowserErrorSink({
    settings,
    now: () => time,
    admit: async (_now, accountId) => {
      admitted.push(accountId);
      return refusal;
    },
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
    admitted,
    refuse: () => {
      refusal = 'daily_limit';
    },
    advance: (ms: number) => {
      time += ms;
    },
  };
}

const settle = () => new Promise((resolve) => setImmediate(resolve));

await test('each report counts in the budget with its account', async () => {
  const { sink, sent, admitted, refuse } = harness();
  await sink.accept(report(browserEvent, 'a'));
  refuse();
  await sink.accept(report(browserEvent, 'b'));
  await settle();
  assert.deepEqual(admitted, ['a', 'b']);
  assert.equal(sent.length, 1);
});

await test('a report that is not an error does not use the budget', async () => {
  const { sink, admitted } = harness();
  await sink.accept(report({ message: 'x' }));
  assert.deepEqual(admitted, []);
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
