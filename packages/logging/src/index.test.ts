import assert from 'node:assert/strict';
import test from 'node:test';
import {
  contextAttributes,
  createLogger,
  createMemorySink,
  logContextSchema,
  logEventCatalog,
  parseLogContext,
  redactText,
  type LogContext,
} from './index.ts';

await test('a bound logger writes one fixed record shape', () => {
  const memory = createMemorySink();
  const logger = createLogger(memory.sink, {
    now: () => '2026-09-14T10:00:00.000Z',
  })
    .bind({ requestId: 'request-one' })
    .bind({ accountId: 'account-one' });

  logger.emit('web.problem', { problemCode: 'not_found' });

  assert.deepEqual(memory.records, [
    {
      event: 'web.problem',
      level: 'warn',
      time: '2026-09-14T10:00:00.000Z',
      requestId: 'request-one',
      accountId: 'account-one',
      problemCode: 'not_found',
    },
  ]);
});

await test('the logger drops a field that the event does not declare', () => {
  const memory = createMemorySink();
  const logger = createLogger(memory.sink);
  const fields = {
    problemCode: 'forbidden',
    password: 'must-not-leave',
  };

  logger.emit('web.problem', fields);

  assert.equal(memory.records[0]?.['problemCode'], 'forbidden');
  assert.equal('password' in (memory.records[0] ?? {}), false);
});

await test('the catalog has no secret-shaped field', () => {
  const forbidden = /token|password|secret|cookie|note.?text|content.?path/i;
  for (const [event, definition] of Object.entries(logEventCatalog)) {
    for (const field of definition.fields)
      assert.doesNotMatch(field, forbidden, `${event}.${field}`);
  }
});

await test('a render failure names its boundary and never its message', () => {
  const memory = createMemorySink();
  const logger = createLogger(memory.sink, {
    now: () => '2026-10-02T10:00:00.000Z',
  });
  const fields = {
    scope: 'page',
    cause: 'stop',
    errorName: 'TypeError',
    message: 'Cannot read the text of My private note',
  } as const;

  logger.emit('web.render_failed', fields);

  assert.deepEqual(memory.records, [
    {
      event: 'web.render_failed',
      level: 'error',
      time: '2026-10-02T10:00:00.000Z',
      scope: 'page',
      cause: 'stop',
      errorName: 'TypeError',
    },
  ]);
});

await test('a failed run of a job names the job and nothing of an account', () => {
  const memory = createMemorySink();
  const logger = createLogger(memory.sink, {
    now: () => '2026-10-04T10:00:00.000Z',
  });
  // The removal of locked accounts is a job of the hourly run (record 0201).
  logger.emit('maintenance.failed', { job: 'removals' });
  logger.emit('maintenance.failed', { job: 'trials' });
  assert.deepEqual(memory.records, [
    {
      event: 'maintenance.failed',
      level: 'error',
      time: '2026-10-04T10:00:00.000Z',
      job: 'removals',
    },
    {
      event: 'maintenance.failed',
      level: 'error',
      time: '2026-10-04T10:00:00.000Z',
      job: 'trials',
    },
  ]);
});

await test('welcome events keep their catalog levels for every code', () => {
  const memory = createMemorySink();
  const logger = createLogger(memory.sink, {
    now: () => '2026-10-23T00:00:00.000Z',
  }).bind({ requestId: 'welcome-request' });
  for (const code of ['quota', 'account_locked', 'forbidden', 'unexpected']) {
    logger.emit('welcome_note.refused', { code });
    logger.emit('welcome_note.failed', { code });
  }
  assert.deepEqual(
    memory.records,
    ['quota', 'account_locked', 'forbidden', 'unexpected'].flatMap((code) => [
      {
        event: 'welcome_note.refused',
        level: 'warn',
        time: '2026-10-23T00:00:00.000Z',
        requestId: 'welcome-request',
        code,
      },
      {
        event: 'welcome_note.failed',
        level: 'error',
        time: '2026-10-23T00:00:00.000Z',
        requestId: 'welcome-request',
        code,
      },
    ]),
  );
});

await test('the ambient context reaches each record and a bound context wins', () => {
  const memory = createMemorySink();
  let ambient: LogContext = {
    requestId: 'ambient-request',
    routeGroup: 'sync',
  };
  const logger = createLogger(memory.sink, {
    now: () => '2026-12-08T00:00:00.000Z',
    ambient: () => ambient,
  });
  logger.emit('web.problem', { problemCode: 'a' });
  ambient = { accountId: 'account-two' };
  logger.bind({ accountId: 'account-bound' }).emit('web.problem', {
    problemCode: 'b',
  });
  assert.deepEqual(
    memory.records.map(({ requestId, routeGroup, accountId }) => ({
      requestId,
      routeGroup,
      accountId,
    })),
    [
      {
        requestId: 'ambient-request',
        routeGroup: 'sync',
        accountId: undefined,
      },
      {
        requestId: undefined,
        routeGroup: undefined,
        accountId: 'account-bound',
      },
    ],
  );
});

await test('a context value that does not fit its schema is dropped', () => {
  const memory = createMemorySink();
  const raw: Record<string, unknown> = {
    accountId: 'person@example.com',
    routeGroup: 'everything',
    workspaceId: 'workspace-1',
  };
  createLogger(memory.sink, { ambient: () => parseLogContext(raw) }).emit(
    'web.problem',
    { problemCode: 'x' },
  );
  const [record] = memory.records;
  assert.ok(record);
  assert.equal('accountId' in record, false);
  assert.equal('routeGroup' in record, false);
  assert.equal(record['workspaceId'], 'workspace-1');
});

await test('every string field passes the redaction step', () => {
  const memory = createMemorySink();
  createLogger(memory.sink).emit('http.request.completed', {
    method: 'GET',
    url: '/api/x/person@example.com/Bearer abc.def',
    statusCode: 200,
    durationMs: 1,
  });
  assert.equal(memory.records[0]?.['url'], '/api/x/[redacted]/[redacted]');
});

await test('the redaction removes addresses, tokens and long secrets', () => {
  assert.equal(redactText('mail a.b+c@example.org now'), 'mail [redacted] now');
  assert.equal(
    redactText('eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.c2ln'),
    '[redacted]',
  );
  assert.equal(redactText('k=' + 'A'.repeat(40)), 'k=[redacted]');
  const uuid = '0b6f0f8e-58b6-4c49-9b7a-1f1c2c3d4e5f';
  assert.equal(
    redactText(`/api/workspaces/${uuid}`),
    `/api/workspaces/${uuid}`,
  );
});

await test('each context field maps to one export attribute', () => {
  const attributes = contextAttributes({
    requestId: 'r-1',
    accountId: 'a-1',
    workspaceId: 'w-1',
    clientKind: 'mcp',
    event: 'web.problem',
  });
  assert.deepEqual(attributes, {
    'request.id': 'r-1',
    'account.id': 'a-1',
    'workspace.id': 'w-1',
    'client.kind': 'mcp',
  });
  const names = Object.values(logContextSchema).map((entry) => entry.attribute);
  assert.equal(new Set(names).size, names.length);
});

await test('the redaction keeps a long address path', () => {
  const path =
    '/.well-known/oauth-authorization-server/api/auth/oauth2/public-client';
  assert.equal(redactText(path), path);
  assert.equal(
    redactText('/api/workspaces/abcdefghij/files/klmnopqrst/history'),
    '/api/workspaces/abcdefghij/files/klmnopqrst/history',
  );
});

await test('no event field has the name of a context field', () => {
  for (const [event, definition] of Object.entries(logEventCatalog))
    for (const field of definition.fields)
      assert.equal(field in logContextSchema, false, `${event}.${field}`);
});

await test('the deploy tool is a client kind of the operator routes', () => {
  assert.deepEqual(
    parseLogContext({ routeGroup: 'operator', clientKind: 'deploy' }),
    { routeGroup: 'operator', clientKind: 'deploy' },
  );
});
