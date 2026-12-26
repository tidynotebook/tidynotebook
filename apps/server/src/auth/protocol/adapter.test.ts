/** A sign-in that the database stops makes a report when the outage lasts. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { OperationalError } from '@tidynotebook/core';
import Fastify from 'fastify';
import pg from 'pg';
import { loadServerConfig } from '../../config.ts';
import { setTelemetry, telemetry } from '../../telemetry.ts';
import { authQueries, buildAuth } from '../better-auth.ts';
import { createAuthProtocol } from './adapter.ts';

const origin = 'http://127.0.0.1';
const url = 'postgres://test:test@127.0.0.1:1/test';
const path = '/api/auth/sign-in/email';

await test('a lasting outage at sign-in is reported with its code, and the answer stays the same', async (t) => {
  const pool = new pg.Pool({ connectionString: url });
  const stop = () =>
    Promise.reject(
      Object.assign(new Error('person@example.com'), { code: '57P01' }),
    );
  t.mock.method(pool, 'connect', stop);
  t.mock.method(pool, 'query', stop);
  const config = loadServerConfig({
    TIDYNOTEBOOK_ORIGIN: origin,
    TIDYNOTEBOOK_DATABASE_URL: url,
    TIDYNOTEBOOK_AUTH_DATABASE_URL: 'postgres://auth:auth@127.0.0.1:1/test',
    TIDYNOTEBOOK_STORAGE_ROOT: '/var/lib/notesapp',
    TIDYNOTEBOOK_AUTH_SECRET: 'test-secret-value-for-unit-checks',
    TIDYNOTEBOOK_MAX_BODY_BYTES: '1048576',
    TIDYNOTEBOOK_MAX_HEADER_BYTES: '16384',
    TIDYNOTEBOOK_REQUEST_TIMEOUT_MS: '60000',
  });
  const protocol = createAuthProtocol(
    config,
    buildAuth(
      config,
      { mail: null, sessionAllowed: () => Promise.resolve(true) },
      authQueries(pool),
      new Set(),
    ),
  );
  const reports: unknown[] = [];
  setTelemetry({
    ...telemetry(),
    reportFault: (error, _context, request) => {
      assert.ok(error instanceof OperationalError);
      assert.ok(error.cause instanceof Error && 'sqlState' in error.cause);
      reports.push([error.cause.sqlState, request?.route]);
    },
  });
  const app = Fastify({ genReqId: () => 'request-1' });
  app.post(path, async (request, reply) => {
    const { status, body } = await protocol.handle(request);
    return reply.status(status).send(body);
  });
  t.after(async () => {
    setTelemetry(null);
    await app.close();
  });
  const signIn = async () => {
    const answer = await app.inject({
      method: 'POST',
      url: path,
      headers: { origin },
      payload: { email: 'person@example.com', password: 'a long password' },
    });
    assert.equal(answer.statusCode, 503);
    assert.deepEqual(answer.json(), {
      type: 'https://docs.tidynotebook.com/problems/#storage_unavailable',
      title: 'Storage is temporarily unavailable.',
      status: 503,
      code: 'storage_unavailable',
      detail: 'Authentication storage is temporarily unavailable.',
      instance: path,
      requestId: 'request-1',
    });
  };
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  await signIn();
  assert.deepEqual(reports, []);
  t.mock.timers.tick(3 * 60_000);
  await signIn();
  assert.deepEqual(reports, [['57P01', path]]);
});
