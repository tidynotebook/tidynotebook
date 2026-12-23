import assert from 'node:assert/strict';
import test from 'node:test';
import { Writable } from 'node:stream';
import rateLimit from '@fastify/rate-limit';
import { operations } from '@tidynotebook/api-contract';
import Fastify from 'fastify';
import { loadServerConfig } from '../config.ts';
import { attachLogContext } from '../log-context.ts';
import { createServerLogger } from '../logging.ts';
import { attachRequestLogging } from '../request-log.ts';
import {
  answerOAuthFailure,
  oauthProblemCode,
  recordOAuthRefusal,
} from './oauth-refusal.ts';
import {
  registerOperations,
  toRoutePath,
  type ProtocolAdapter,
  type ProtocolResult,
} from './register.ts';
import { checkEdge, checkHost } from './request-gates.ts';

await test('only a standard OAuth code of a refused answer reaches the log', () => {
  const codeOf = (status: number, body: unknown) =>
    oauthProblemCode({ status, body });
  assert.equal(codeOf(400, { error: 'invalid_grant' }), 'invalid_grant');
  assert.equal(codeOf(401, { error: 'invalid_client' }), 'invalid_client');
  assert.equal(codeOf(400, { error: 'person_name' }), 'oauth_error_other');
  assert.equal(codeOf(400, { error: 'consent_required' }), 'oauth_error_other');
  assert.equal(codeOf(400, { error: { text: 'x' } }), 'oauth_error_other');
  assert.equal(codeOf(200, { error: 'invalid_grant' }), undefined);
  assert.equal(codeOf(400, { message: 'invalid_grant' }), undefined);
  assert.equal(codeOf(500, undefined), undefined);
});

await test('the record of an OAuth refusal has its code and nothing else of the answer', async () => {
  const lines: string[] = [];
  const stream = new Writable({
    write(chunk: Buffer, _encoding, callback) {
      lines.push(chunk.toString('utf8'));
      callback();
    },
  });
  const app = Fastify({ logger: { level: 'info', stream } });
  attachLogContext(app);
  attachRequestLogging(app);
  const refusal = {
    error: 'invalid_client',
    error_description: 'secret-client at https://person.example',
  };
  app.get('/refused', async (request, reply) => {
    recordOAuthRefusal(request, { status: 400, body: refusal });
    return reply.status(400).send(JSON.stringify(refusal));
  });
  app.get('/failed', { errorHandler: answerOAuthFailure }, () => {
    throw new Error('secret-client');
  });
  const answers: string[] = [];
  try {
    for (const url of ['/refused', '/failed'])
      answers.push((await app.inject({ url })).body);
  } finally {
    await app.close();
  }
  assert.deepEqual(answers, [
    JSON.stringify(refusal),
    '{"error":"server_error"}',
  ]);
  const records = lines
    .flatMap((line) => line.split('\n'))
    .filter((line) => line.includes('http.request.completed'));
  assert.deepEqual(
    records.map((line) => /"problemCode":"([^"]*)"/.exec(line)?.[1]),
    ['invalid_client', 'server_error'],
  );
  assert.equal(/secret-client|person\.example/.test(records.join('')), false);
});

const edgeSecret = 'oauth-refusal-edge-secret-0123456789abcdef';

/** The codes in the log of OAuth routes that `adapter` serves behind the gates. */
async function loggedCodes(
  requests: readonly {
    readonly url: string;
    readonly headers?: Readonly<Record<string, string>>;
  }[],
): Promise<{ statuses: number[]; codes: (string | undefined)[] }> {
  const lines: string[] = [];
  const stream = new Writable({
    write(chunk: Buffer, _encoding, callback) {
      lines.push(chunk.toString('utf8'));
      callback();
    },
  });
  const config = loadServerConfig({
    TIDYNOTEBOOK_ORIGIN: 'http://127.0.0.1',
    TIDYNOTEBOOK_DATABASE_URL: 'postgres://app:app@127.0.0.1:5432/notesapp',
    TIDYNOTEBOOK_AUTH_DATABASE_URL:
      'postgres://auth:auth@127.0.0.1:5432/notesapp',
    TIDYNOTEBOOK_STORAGE_ROOT: '/var/lib/notesapp',
    TIDYNOTEBOOK_AUTH_SECRET: 'oauth-refusal-test-secret-0123456789',
    TIDYNOTEBOOK_LOG_LEVEL: 'warn',
    TIDYNOTEBOOK_MAX_BODY_BYTES: '1048576',
    TIDYNOTEBOOK_MAX_HEADER_BYTES: '16384',
    TIDYNOTEBOOK_REQUEST_TIMEOUT_MS: '60000',
    TIDYNOTEBOOK_EDGE_PROOF_SECRETS: edgeSecret,
  });
  const refused: ProtocolResult = {
    status: 400,
    mediaType: 'application/json',
    headers: [],
    cookies: [],
    body: { error: 'invalid_grant' },
    bytes: null,
  };
  const names = new Set(
    operations.flatMap(({ protocol }) => (protocol === null ? [] : [protocol])),
  );
  const protocols = [...names].map((protocol): ProtocolAdapter => ({
    protocol,
    routes: operations
      .filter((operation) => operation.protocol === protocol)
      .map(({ method, path }) => ({
        method: method === 'get' ? 'GET' : 'POST',
        path: toRoutePath(path),
        ...(path.startsWith('/api/auth/oauth2/')
          ? { oauth: true, oauthErrors: true }
          : {}),
      })),
    handle: () => Promise.resolve(refused),
  }));
  const unused = () => Promise.reject(new Error('This handler is not used.'));
  const app = Fastify({ logger: { level: 'info', stream } });
  await app.register(rateLimit, { global: false });
  attachLogContext(app);
  attachRequestLogging(app);
  checkEdge(app, config, createServerLogger(app.log));
  checkHost(app, config);
  registerOperations(
    app,
    Object.fromEntries(
      operations
        .filter(({ protocol }) => protocol === null)
        .map(({ id }) => [id, unused]),
    ),
    unused,
    protocols,
    config.rateLimit,
    config.limits,
    undefined,
    true,
  );
  const statuses: number[] = [];
  try {
    for (const { url, headers } of requests)
      statuses.push(
        (
          await app.inject({
            method: 'POST',
            url,
            headers: {
              host: '127.0.0.1',
              'x-edge-proof': edgeSecret,
              'content-type': 'application/x-www-form-urlencoded',
              ...headers,
            },
            payload: 'grant_type=refresh_token',
          })
        ).statusCode,
      );
  } finally {
    await app.close();
  }
  const codes = lines
    .flatMap((line) => line.split('\n'))
    .filter((line) => line.includes('http.request.completed'))
    .map((line) => /"problemCode":"([^"]*)"/.exec(line)?.[1]);
  return { statuses, codes };
}

await test('a registered OAuth route gives the log the code of its refusal', async () => {
  assert.deepEqual(await loggedCodes([{ url: '/api/auth/oauth2/token' }]), {
    statuses: [400],
    codes: ['invalid_grant'],
  });
});

await test('a gate that refuses an OAuth request keeps its own code in the log', async () => {
  const routes = ['token', 'revoke', 'register', 'consent', 'continue'].map(
    (name) => `/api/auth/oauth2/${name}`,
  );
  const wrongHost = await loggedCodes(
    routes.map((url) => ({ url, headers: { host: 'other.example' } })),
  );
  assert.deepEqual(
    wrongHost.codes,
    routes.map(() => 'host_not_allowed'),
  );
  const noProof = await loggedCodes(
    routes.map((url) => ({ url, headers: { 'x-edge-proof': 'wrong' } })),
  );
  assert.deepEqual(
    noProof.codes,
    routes.map(() => 'edge_proof_required'),
  );
});
