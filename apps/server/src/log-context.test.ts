import assert from 'node:assert/strict';
import test from 'node:test';
import Fastify from 'fastify';
import { createLogger, createMemorySink } from '@tidynotebook/logging';
import {
  addRequestLogContext,
  attachLogContext,
  currentLogContext,
  logRequestId,
  requestLogContext,
  routeGroupOf,
  setProcessLogContext,
  withJobContext,
} from './log-context.ts';

await test('each route template has one group', () => {
  const cases: [string, string | undefined, string][] = [
    ['GET', '/api/health/live', 'health'],
    ['GET', '/api/ready', 'health'],
    ['POST', '/mcp', 'mcp'],
    ['GET', '/.well-known/oauth-protected-resource/mcp', 'mcp'],
    ['POST', '/api/auth/sign-in/email', 'auth'],
    ['GET', '/api/workspaces/:workspaceId/sync/changes', 'sync'],
    ['GET', '/api/sync/notices', 'sync'],
    ['POST', '/api/workspaces/:workspaceId/imports', 'transfer'],
    ['GET', '/api/workspaces/:workspaceId/export', 'transfer'],
    ['GET', '/published/:token', 'published'],
    ['GET', '/api/operator/accounts', 'operator'],
    ['GET', '/api/workspaces', 'api_read'],
    ['PATCH', '/api/workspaces/:workspaceId', 'api_write'],
    ['GET', '/assets/*', 'static'],
    ['GET', undefined, 'unmatched'],
  ];
  for (const [method, template, group] of cases)
    assert.equal(
      routeGroupOf(method, template),
      group,
      `${method} ${String(template)}`,
    );
});

await test('a record in a request gets the request context without a bind', async () => {
  const memory = createMemorySink();
  const logger = createLogger(memory.sink, { ambient: currentLogContext });
  setProcessLogContext({ release: 'abc123', environment: 'staging' });
  const app = Fastify({
    genReqId: () => '7d0c4d4e-9b1a-4f7e-8c2d-2b4a6f0e1c37',
  });
  attachLogContext(app);
  app.addHook('preHandler', async (request) => {
    addRequestLogContext(request, {
      accountId: 'account-1',
      clientKind: 'web',
    });
    // A later step cannot replace the account.
    addRequestLogContext(request, { accountId: 'account-2' });
  });
  let afterResponse: unknown;
  app.addHook('onResponse', async (request) => {
    afterResponse = requestLogContext(request);
  });
  app.get('/api/workspaces/:workspaceId/notes', async () => {
    await new Promise((resolve) => setTimeout(resolve, 1));
    logger.emit('web.problem', { problemCode: 'x' });
    return {};
  });
  try {
    await app.inject({ method: 'GET', url: '/api/workspaces/ws-9/notes' });
  } finally {
    await app.close();
    setProcessLogContext({});
  }
  const context = Object.fromEntries(
    Object.entries(memory.records[0] ?? {}).filter(
      ([name]) => !['event', 'level', 'time', 'problemCode'].includes(name),
    ),
  );
  assert.deepEqual(context, {
    requestId: '7d0c4d4e-9b1a-4f7e-8c2d-2b4a6f0e1c37',
    accountId: 'account-1',
    workspaceId: 'ws-9',
    routeGroup: 'api_read',
    clientKind: 'web',
    release: 'abc123',
    environment: 'staging',
  });
  assert.deepEqual(afterResponse, {
    release: 'abc123',
    environment: 'staging',
    requestId: '7d0c4d4e-9b1a-4f7e-8c2d-2b4a6f0e1c37',
    routeGroup: 'api_read',
    workspaceId: 'ws-9',
    accountId: 'account-1',
    clientKind: 'web',
  });
});

await test('a job runs in a context of its own', async () => {
  const memory = createMemorySink();
  const logger = createLogger(memory.sink, { ambient: currentLogContext });
  await withJobContext('sync', async () => {
    await Promise.resolve();
    logger.emit('maintenance.failed', { job: 'sync' });
  });
  logger.emit('maintenance.failed', { job: 'objects' });
  assert.equal(memory.records[0]?.['jobName'], 'sync');
  assert.equal(memory.records[0]?.['clientKind'], 'job');
  assert.equal('jobName' in (memory.records[1] ?? {}), false);
});

await test('a record keeps a request id of the UUID form only', () => {
  const uuid = '7D0C4D4E-9B1A-4F7E-8C2D-2B4A6F0E1C37';
  assert.equal(logRequestId(uuid), uuid.toLowerCase());
  const replaced = logRequestId('my.secret.diary');
  assert.match(replaced, /^[0-9a-f-]{36}$/);
  assert.notEqual(replaced, 'my.secret.diary');
});
