/** The reports of a failure behind an answer that the auth adapter completes. */
import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { faultCode } from '@tidynotebook/logging/sentry';
import Fastify from 'fastify';
import pg from 'pg';
import { loadServerConfig } from '../../config.ts';
import { AttemptCounters } from '../../plugins/attempt-store.ts';
import { setTelemetry, telemetry } from '../../telemetry.ts';
import { authQueries, buildAuth, type AuthOptions } from '../better-auth.ts';
import { createAuthProtocol } from './adapter.ts';

const origin = 'http://127.0.0.1';
const url = 'postgres://test:test@127.0.0.1:1/test';
const signIn = '/api/auth/sign-in/email';
const token = '/api/auth/oauth2/token';
const consent = '/api/auth/oauth2/consent';
const config = loadServerConfig({
  TIDYNOTEBOOK_ORIGIN: origin,
  TIDYNOTEBOOK_MCP_ORIGIN: origin,
  TIDYNOTEBOOK_DATABASE_URL: url,
  TIDYNOTEBOOK_AUTH_DATABASE_URL: 'postgres://auth:auth@127.0.0.1:1/test',
  TIDYNOTEBOOK_STORAGE_ROOT: '/var/lib/notesapp',
  TIDYNOTEBOOK_AUTH_SECRET: 'test-secret-value-for-unit-checks',
  TIDYNOTEBOOK_MAX_BODY_BYTES: '1048576',
  TIDYNOTEBOOK_MAX_HEADER_BYTES: '16384',
  TIDYNOTEBOOK_REQUEST_TIMEOUT_MS: '60000',
});

const driverError = (code: string) =>
  Object.assign(new Error('person@example.com'), { code, severity: 'ERROR' });

/** The adapter with a database that fails each statement with `failure`. */
function serve(t: TestContext, failure: Error) {
  const pool = new pg.Pool({ connectionString: url });
  const stop = () => Promise.reject(failure);
  t.mock.method(pool, 'connect', stop);
  t.mock.method(pool, 'query', stop);
  const options: AuthOptions = {
    mail: null,
    sessionAllowed: () => Promise.resolve(true),
    oauth: { attempts: new AttemptCounters(), pool },
  };
  const protocol = createAuthProtocol(
    config,
    buildAuth(config, options, authQueries(pool), new Set()),
    (request) => (request.url === consent ? stop() : Promise.resolve()),
    { pool, options },
  );
  const reports: unknown[] = [];
  setTelemetry({
    ...telemetry(),
    reportFault: (error, context, request) => {
      reports.push([faultCode(error)?.code, context, request]);
    },
  });
  const app = Fastify({ genReqId: () => 'request-1' });
  app.addContentTypeParser(
    'application/x-www-form-urlencoded',
    { parseAs: 'buffer' },
    (_request, body, next) => {
      next(null, body);
    },
  );
  for (const path of [signIn, token, consent])
    app.post(path, async (request, reply) => {
      const { status, body } = await protocol.handle(request);
      return reply.status(status).send(body);
    });
  t.after(async () => {
    setTelemetry(null);
    await app.close();
  });
  const send = async (path: string, payload: string | object) => {
    const answer = await app.inject({
      method: 'POST',
      url: path,
      headers: {
        origin,
        ...(path === token
          ? { 'content-type': 'application/x-www-form-urlencoded' }
          : {}),
      },
      payload,
    });
    return { status: answer.statusCode, body: answer.json<unknown>() };
  };
  return {
    reports,
    signIn: () =>
      send(signIn, {
        email: 'person@example.com',
        password: 'a long password',
      }),
    token: () =>
      send(
        token,
        'grant_type=refresh_token&client_id=client-1&refresh_token=secret-1',
      ),
    consent: () => send(consent, { accept: true }),
  };
}

const reportOf = (code: string | undefined, route: string) => [
  code,
  {},
  { method: 'POST', route },
];

await test('a lasting outage at sign-in and at OAuth is reported with its code, and the answer stays the same', async (t) => {
  const server = serve(t, driverError('57P01'));
  const refused = {
    status: 503,
    body: {
      type: 'https://docs.tidynotebook.com/problems/#storage_unavailable',
      title: 'Storage is temporarily unavailable.',
      status: 503,
      code: 'storage_unavailable',
      detail: 'Authentication storage is temporarily unavailable.',
      instance: signIn,
      requestId: 'request-1',
    },
  };
  const unavailable = {
    status: 503,
    body: { error: 'temporarily_unavailable' },
  };
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  assert.deepEqual(await server.signIn(), refused);
  assert.deepEqual(await server.token(), unavailable);
  assert.deepEqual(await server.consent(), unavailable);
  assert.deepEqual(server.reports, []);
  t.mock.timers.tick(3 * 60_000);
  assert.deepEqual(await server.signIn(), refused);
  assert.deepEqual(await server.token(), unavailable);
  assert.deepEqual(await server.consent(), unavailable);
  assert.deepEqual(
    server.reports,
    [signIn, token, consent].map((route) => reportOf('57P01', route)),
  );
});

await test('an unexpected failure of an OAuth request is reported at once, and a text that PostgreSQL refuses is not', async (t) => {
  const failed = { status: 500, body: { error: 'server_error' } };
  for (const [failure, reports] of [
    [driverError('42P01'), [reportOf('42P01', token)]],
    [new Error('secret-1'), [reportOf(undefined, token)]],
    [driverError('22021'), []],
    [driverError('22P05'), []],
  ] as const) {
    const server = serve(t, failure);
    assert.deepEqual(await server.token(), failed);
    assert.deepEqual(server.reports, reports);
  }
});
