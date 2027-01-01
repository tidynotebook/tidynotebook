import assert from 'node:assert/strict';
import test from 'node:test';
import { OperationalError } from '@tidynotebook/core';
import { removedMessage, scrubQueryText } from '@tidynotebook/logging/sentry';
import {
  scrubAttributes,
  scrubBreadcrumb,
  scrubEvent,
  scrubSpan,
  scrubSpanName,
} from './scrub.ts';

await test('an error event keeps the type and the route, and loses content', () => {
  const event = scrubEvent({
    message: 'note body: my diary',
    transaction: 'GET /published/:token',
    request: {
      url: 'http://notes.example/published/token-1?ticket=t',
      method: 'GET',
      cookies: { session: 'secret' },
      headers: { authorization: 'Bearer tok' },
      data: '{"text":"my diary"}',
      query_string: 'q=diary',
    },
    tags: { 'account.id': 'account-1', 'host.name': 'host-1' },
    user: { id: 'account-1', email: 'a@example.com', ip_address: '1.2.3.4' },
    contexts: {
      trace: { trace_id: 't1', span_id: 's1', data: { url: '/x?q=diary' } },
      device: { cpu_description: 'cpu' },
    },
    exception: {
      values: [
        {
          type: 'TypeError',
          value: 'cannot read "my diary"',
          stacktrace: {
            frames: [
              {
                filename: '/app/server/dist/app.js',
                function: 'save',
                lineno: 3,
                pre_context: ['const text = "my diary";'],
                vars: { text: 'my diary' },
              },
            ],
          },
        },
      ],
    },
    breadcrumbs: [
      { category: 'console', message: 'person@example.com' },
      {
        category: 'http',
        data: { url: '/published/token-1?ticket=t', method: 'GET' },
      },
    ],
    extra: { note: 'my diary' },
    server_name: 'host-1',
  });
  assert.deepEqual(event, {
    message: removedMessage,
    transaction: 'GET /published/[redacted]',
    request: { url: '/published/[redacted]', method: 'GET' },
    tags: { 'account.id': 'account-1' },
    user: { id: 'account-1' },
    contexts: { trace: { trace_id: 't1', span_id: 's1' } },
    exception: {
      values: [
        {
          type: 'TypeError',
          value: removedMessage,
          stacktrace: {
            frames: [
              {
                filename: '/app/server/dist/app.js',
                function: 'save',
                lineno: 3,
              },
            ],
          },
        },
      ],
    },
    breadcrumbs: [
      {
        category: 'http',
        data: { url: '/published/[redacted]', method: 'GET' },
      },
    ],
  });
});

await test('an error event loses the debug images that it carries', () => {
  const event = scrubEvent({
    exception: { values: [{ type: 'TypeError' }] },
    debug_meta: {
      images: [{ type: 'sourcemap', code_file: 'x.js', debug_id: 'forged' }],
    },
  });
  assert.equal('debug_meta' in event, false);
});

await test('an event without a route keeps the method of its request only', () => {
  assert.deepEqual(
    scrubEvent({
      request: { url: 'http://notes.example/api/x/abc123', method: 'POST' },
    }),
    { request: { method: 'POST' } },
  );
});

await test('the release attribute keeps its build commit', () => {
  const release = `core@${'0123456789abcdef'.repeat(2)}01234567`;
  assert.deepEqual(scrubAttributes({ 'sentry.release': release }), {
    'sentry.release': release,
  });
  assert.deepEqual(
    scrubAttributes({
      'sentry.release': { value: release, type: 'string' },
    }),
    { 'sentry.release': { value: release, type: 'string' } },
  );
  assert.deepEqual(
    scrubAttributes({ 'sentry.release': `${release} ${'a'.repeat(40)}` }),
    { 'sentry.release': 'core@[redacted] [redacted]' },
  );
});

await test('the version and the commit leave only in their own fields and only in their exact forms', () => {
  const commit = '0123456789abcdef'.repeat(2) + '01234567';
  const version = `0.39.0+main.${commit.slice(0, 8)}`;
  assert.deepEqual(
    scrubAttributes({ 'service.version': commit, app_version: version }),
    { 'service.version': commit, app_version: version },
  );
  assert.deepEqual(
    scrubAttributes({ 'service.version': version, app_version: commit }),
    { 'service.version': '[removed]', app_version: '[removed]' },
  );
  assert.deepEqual(scrubAttributes({ kind: commit, job: `${commit}aa` }), {
    kind: '[redacted]',
    job: '[redacted]',
  });
  for (const [value, kept] of [
    [version, version],
    [commit, '[removed]'],
    ['Plan for Monday', '[removed]'],
  ] as const)
    assert.deepEqual(scrubEvent({ tags: { app_version: value } }).tags, {
      app_version: kept,
    });
});

await test('span attributes keep the listed names only', () => {
  assert.deepEqual(
    scrubAttributes({
      'url.full': 'https://app.example/api/x?q=private',
      'url.path': '/api/workspaces/ws%20private/notes',
      'client.address': '1.2.3.4',
      'network.peer.address': '1.2.3.4',
      'server.address': 'host-1',
      'device.cpu_description': 'cpu',
      'http.request.header.cookie': 'a=b',
      'db.query.text': "select * from notes where body = 'diary'",
      'db.operation.name': 'select',
      'http.route': '/published/:token',
      'account.id': 'account-1',
      'sentry.op': 'http.server',
      'sentry.segment.name': 'GET /api/x/abc123',
      'sentry.sdk.integrations': ['Http'],
      note: { value: 'mail me at a@example.com', type: 'string' },
    }),
    {
      'db.operation.name': 'select',
      'http.route': '/published/:token',
      'account.id': 'account-1',
      'sentry.op': 'http.server',
      'sentry.segment.name': 'GET',
    },
  );
});

await test('a span name keeps a route template and never a path value', () => {
  assert.equal(
    scrubSpanName('GET', {
      'http.request.method': 'GET',
      'http.route': '/api/workspaces/:workspaceId',
    }),
    'GET /api/workspaces/:workspaceId',
  );
  assert.equal(
    scrubSpanName('GET /api/workspaces/:workspaceId'),
    'GET /api/workspaces/:workspaceId',
  );
  assert.equal(scrubSpanName('GET /api/workspaces/ws%20private'), 'GET');
  assert.equal(scrubSpanName('GET /api/notes/n1'), 'GET');
  assert.equal(
    scrubSpanName('GET /published/token-1'),
    'GET /published/[redacted]',
  );
  assert.equal(scrubSpanName('POST mail.example:587'), 'POST mail.example:587');
  assert.equal(scrubSpanName('/api/x/abc123'), removedMessage);
  assert.equal(
    scrubSpanName('pg.query:SELECT notesapp'),
    'pg.query:SELECT notesapp',
  );
});

await test('a span keeps a template name and the listed attributes', () => {
  assert.deepEqual(
    scrubSpan({
      name: 'GET',
      attributes: {
        'http.request.method': 'GET',
        'http.route': '/api/notes/:noteId',
        'url.full': 'http://notes.example/api/notes/n1',
      },
      links: [{ attributes: { 'url.full': 'http://x/y' } }],
    }),
    {
      name: 'GET /api/notes/:noteId',
      attributes: {
        'http.request.method': 'GET',
        'http.route': '/api/notes/:noteId',
      },
      links: [{ attributes: {} }],
    },
  );
});

await test('a database span is named by its scrubbed statement and sends no statement attribute', () => {
  const span = scrubSpan({
    name: 'pg.query:SELECT notesapp',
    attributes: {
      'db.system.name': 'postgresql',
      'db.query.text': "select id from notes where title = 'diary'",
      'db.statement': "select id from notes where title = 'diary'",
      'sentry.op': 'db',
    },
  });
  assert.equal(span.name, "select id from notes where title = '?'");
  assert.deepEqual(span.attributes, {
    'db.system.name': 'postgresql',
    'sentry.op': 'db',
    'sentry.description': "select id from notes where title = '?'",
  });
  const other = scrubSpan({
    name: 'pg.query:SELECT notesapp',
    attributes: { 'db.statement': 'select 1 from tasks where id = $1' },
  });
  assert.equal(other.name, 'select 1 from tasks where id = $1');
  assert.deepEqual(other.attributes, {
    'sentry.description': 'select 1 from tasks where id = $1',
  });
});

await test('the description of a database span holds no literal', () => {
  const literals = [
    'my diary',
    'quoted',
    'escaped',
    'tagged',
    'dollar',
    'open',
  ];
  const statements = [
    "update notes set body = 'my diary' where id = $1",
    "select 'it''s quoted', E'escaped\\'x' from t",
    'select $tag$tagged$tag$, $$dollar$$',
    "insert into notes (body) values ('open",
  ];
  for (const statement of statements) {
    const span = scrubSpan({
      name: 'pg.query',
      attributes: {
        'db.query.text': statement,
        'sentry.description': statement,
        'sentry.op': 'db',
      },
    });
    const description = span.attributes['sentry.description'];
    assert.equal(description, span.name);
    assert.equal(typeof description, 'string');
    for (const literal of literals)
      assert.ok(!String(description).includes(literal), `${statement}`);
  }
});

await test('a span without a statement sends no description it did not scrub', () => {
  const span = scrubSpan({
    name: 'GET /api/notes',
    attributes: { 'sentry.description': "select 'my diary'" },
  });
  assert.equal('sentry.description' in span.attributes, false);
});

await test('a parameterized statement keeps its text', () => {
  const text = 'select id from notes where workspace_id = $1 and id = $2';
  assert.equal(scrubQueryText(text), text);
});

await test('a quoted literal leaves as a mark, and the statement keeps its shape', () => {
  assert.equal(
    scrubQueryText("update x set y = 'my diary' where id = $1"),
    "update x set y = '?' where id = $1",
  );
  assert.equal(
    scrubQueryText("select 'it''s', E'a\\'b', $tag$secret$tag$, $$x$$"),
    "select '?', '?', '?', '?'",
  );
  const timeouts = scrubQueryText(
    "select set_config('statement_timeout', $1, $2)",
  );
  const context = scrubQueryText(
    "select set_config('notesapp.account_id', $1, true)",
  );
  assert.equal(timeouts, "select set_config('?', $1, $2)");
  assert.equal(context, "select set_config('?', $1, true)");
  // Two different statements keep two different texts, so Sentry does not
  // report them as one query that repeats.
  assert.notEqual(
    scrubQueryText("select a from t where k = 'x'"),
    scrubQueryText("select b from u where k = 'y'"),
  );
});

await test('a quote that no literal closes keeps the first keyword only', () => {
  assert.equal(
    scrubQueryText("update x set y = 'open"),
    `update ${removedMessage}`,
  );
  assert.equal(scrubQueryText('select $tag$open'), `select ${removedMessage}`);
});

await test('a console breadcrumb is dropped', () => {
  assert.equal(scrubBreadcrumb({ category: 'console', message: 'x' }), null);
});

await test('a free text span status becomes a status code', () => {
  const span = scrubSpan({
    name: 'db query',
    status: 'value "secret" refused',
    attributes: {
      'sentry.status.message': 'value "secret" refused',
      'sentry.op': 'db',
      'sentry.custom_span_name': 'secret',
    },
  });
  assert.equal(span.status, 'error');
  assert.deepEqual(span.attributes, { 'sentry.op': 'db' });
  const event = scrubEvent({
    contexts: { trace: { status: 'value "secret" refused', op: 'db' } },
  });
  assert.deepEqual(event.contexts?.['trace'], {
    status: 'internal_error',
    op: 'db',
  });
  assert.deepEqual(
    scrubEvent({ contexts: { trace: { status: 'not_found' } } }).contexts,
    { trace: { status: 'not_found' } },
  );
});

await test('a storage failure names its fault or its kind, and not its message', () => {
  const event = (fault: OperationalError['fault']) =>
    scrubEvent(
      { exception: { values: [{ type: 'Error', value: 'a@example.com' }] } },
      new OperationalError('unavailable', 'a@example.com /home/a tn_token', {
        fault,
      }),
    );
  for (const fault of ['object_store_unavailable', 'connection_lost'] as const)
    assert.deepEqual(event(fault), {
      exception: { values: [{ type: 'Error', value: fault }] },
      fingerprint: ['Error', fault],
    });
  assert.deepEqual(event('query_timeout'), {
    exception: { values: [{ type: 'Error', value: 'query_timeout' }] },
    fingerprint: ['{{ default }}', 'query_timeout'],
  });
  assert.deepEqual(event(null), {
    exception: { values: [{ type: 'Error', value: 'storage_unavailable' }] },
    fingerprint: ['{{ default }}', 'storage_unavailable'],
  });
});
