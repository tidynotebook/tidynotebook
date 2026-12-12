/**
 * The edge gate through the served composition: the proof of the edge on the
 * public listener and the operator API on a listener of its own. The requests
 * go over real sockets, because the listener of a request is a fact of its
 * socket.
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { Agent, request as httpRequest } from 'node:http';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  bootstrapOwner,
  createApp,
  listenOperator,
  loadServerConfig,
  withToolDelegation,
} from '@tidynotebook/server';
import { createDisposableDatabase } from './support/database.ts';

const database = await createDisposableDatabase();
const directory = await mkdtemp(join(tmpdir(), 'tidynotebook-edge-gate-test-'));
const secret = `edge-${randomUUID()}-${randomUUID()}`;
const nextSecret = `edge-${randomUUID()}-${randomUUID()}`;
const operatorToken = `operator-${randomUUID()}-${randomUUID()}`;
const config = loadServerConfig({
  TIDYNOTEBOOK_ORIGIN: 'http://notes.example.test',
  TIDYNOTEBOOK_DATABASE_URL: database.runtimeUrl,
  TIDYNOTEBOOK_AUTH_DATABASE_URL: database.authUrl,
  TIDYNOTEBOOK_STORAGE_ROOT: directory,
  TIDYNOTEBOOK_AUTH_SECRET: 'edge-gate-test-secret-0123456789abcdef',
  TIDYNOTEBOOK_LOG_LEVEL: 'silent',
  TIDYNOTEBOOK_MAX_BODY_BYTES: '1048576',
  TIDYNOTEBOOK_MAX_HEADER_BYTES: '16384',
  TIDYNOTEBOOK_REQUEST_TIMEOUT_MS: '60000',
  TIDYNOTEBOOK_OPERATOR_TOKEN: operatorToken,
  TIDYNOTEBOOK_EDGE_PROOF_SECRETS: `${secret},${nextSecret}`,
  TIDYNOTEBOOK_HOST: '127.0.0.1',
  TIDYNOTEBOOK_OPERATOR_PORT: '3001',
});
const owner = await bootstrapOwner({
  config,
  email: 'edge-owner@notes.invalid',
  name: 'Edge owner',
  password: 'edge-owner-safe-password',
});
const logs: string[] = [];
// Port 0 lets the system choose free ports, so parallel test files never
// collide. The configuration refuses it, so the test sets it here. The debug
// level is the most that the server logs.
const app = await createApp(
  {
    ...config,
    logLevel: 'debug',
    operatorListen: { host: '127.0.0.1', port: 0 },
  },
  { logStream: { write: (line) => logs.push(line) } },
);
await app.listen({ host: '127.0.0.1', port: 0 });
const address = app.server.address();
const publicPort =
  typeof address === 'object' && address !== null ? address.port : 0;
const operatorPort = (await listenOperator(app)) ?? 0;
assert.notEqual(publicPort, 0);
assert.notEqual(operatorPort, 0);

type Answer = {
  readonly status: number;
  readonly code: string | undefined;
  readonly body: string;
  readonly type: string;
};

function call(
  port: number,
  path: string,
  headers: Readonly<Record<string, string>>,
  method = 'GET',
  agent?: Agent,
): Promise<Answer> {
  return new Promise((resolve, reject) => {
    const sent = httpRequest(
      {
        host: '127.0.0.1',
        port,
        path,
        method,
        headers,
        ...(agent === undefined ? {} : { agent }),
      },
      (response) => {
        let body = '';
        response.setEncoding('utf8');
        response.on('data', (chunk: string) => {
          body += chunk;
        });
        response.on('end', () => {
          let code: string | undefined;
          try {
            const parsed: unknown = JSON.parse(body);
            if (
              typeof parsed === 'object' &&
              parsed !== null &&
              'code' in parsed &&
              typeof parsed.code === 'string'
            )
              code = parsed.code;
          } catch {
            code = undefined;
          }
          resolve({
            status: response.statusCode ?? 0,
            code,
            body,
            type: String(response.headers['content-type'] ?? ''),
          });
        });
      },
    );
    sent.on('error', reject);
    sent.end();
  });
}

const host = { host: 'notes.example.test' };
const operator = { authorization: `Bearer ${operatorToken}` };

await test('a request that skipped the edge is refused before the Host check', async () => {
  for (const headers of [host, { host: 'unknown.example.test' }]) {
    const refused = await call(publicPort, '/api/account', headers);
    assert.equal(refused.status, 400);
    assert.equal(refused.code, 'edge_proof_required');
  }
  assert.equal((await call(publicPort, '/', host)).status, 400);
});

await test('a request through the edge reaches the operation', async () => {
  for (const proof of [secret, nextSecret]) {
    const answered = await call(publicPort, '/api/account', {
      ...host,
      'x-edge-proof': proof,
    });
    assert.equal(answered.status, 401);
    assert.equal(answered.code, 'unauthenticated');
  }
  const wrong = await call(publicPort, '/api/account', {
    ...host,
    'x-edge-proof': `${secret}x`,
  });
  assert.equal(wrong.code, 'edge_proof_required');
});

await test('the platform probe answers without the proof on each listener', async () => {
  for (const port of [publicPort, operatorPort])
    assert.equal(
      (await call(port, '/api/ready', { host: 'healthcheck.railway.app' }))
        .status,
      200,
    );
});

await test('the operator API answers only on its own listener', async () => {
  const inside = await call(operatorPort, '/api/operator/totals', {
    host: 'app.railway.internal:3001',
    ...operator,
  });
  assert.equal(inside.status, 200);
  for (const headers of [
    { ...host, ...operator },
    { ...host, ...operator, 'x-edge-proof': secret },
    // A Host header that names the private host is no proof.
    { host: 'app.railway.internal:3001', ...operator, 'x-edge-proof': secret },
  ]) {
    const hidden = await call(publicPort, '/api/operator/totals', headers);
    assert.equal(hidden.status, 404);
  }
});

await test('the operator listener serves no other operation', async () => {
  for (const headers of [
    { ...host, ...operator },
    { ...host, 'x-edge-proof': secret },
  ]) {
    assert.equal(
      (await call(operatorPort, '/api/account', headers)).status,
      404,
    );
    assert.equal((await call(operatorPort, '/', headers)).status, 404);
  }
});

await test('a tool call of this server passes the gate but never reaches the operator API', async () => {
  const grant = {
    accountId: owner.accountId,
    authUserId: owner.authUserId,
    standing: 'active' as const,
    grantId: randomUUID(),
    scopes: ['notes:read'],
  };
  // Outside a tool call, the same internal request has no proof.
  const outside = await app.inject({ url: '/api/workspaces', headers: host });
  assert.equal(outside.statusCode, 400);
  await withToolDelegation(grant, ['listWorkspaces'], async () => {
    const listed = await app.inject({ url: '/api/workspaces', headers: host });
    assert.equal(listed.statusCode, 200, listed.body);
    const hidden = await app.inject({
      url: '/api/operator/totals',
      headers: { ...host, ...operator },
    });
    assert.equal(hidden.statusCode, 404);
  });
});

await test('a probe without the proof learns only that the server is ready', async () => {
  const bare = await call(publicPort, '/api/ready', {
    host: 'healthcheck.railway.app',
  });
  assert.equal(bare.status, 200);
  assert.deepEqual(JSON.parse(bare.body), {
    status: 'ok',
    checks: [{ name: 'service', status: 'ok' }],
  });
  for (const [port, headers] of [
    [publicPort, { ...host, 'x-edge-proof': secret }],
    [operatorPort, { host: 'app.railway.internal:3001' }],
  ] as const) {
    const full = await call(port, '/api/ready', headers);
    assert.equal(full.status, 200);
    const report: unknown = JSON.parse(full.body);
    assert.ok(typeof report === 'object' && report !== null);
    const checks: unknown = Reflect.get(report, 'checks');
    assert.ok(Array.isArray(checks) && checks.length > 1, full.body);
  }
});

await test('no form of an operator address reaches the operator API on the public listener', async () => {
  const paths = [
    '/api/operator/totals',
    '/api/operator/totals/',
    '/API/operator/totals',
    '/api/OPERATOR/totals',
    '/api/%6Fperator/totals',
    '/api/operator%2Ftotals',
    '//api/operator/totals',
    '/api//operator/totals',
    '/api/./operator/totals',
    '/api/x/../operator/totals',
    '/api/operator/totals?x=1',
    '/api/operator/totals#x',
  ];
  const forged = {
    'x-forwarded-for': '127.0.0.1',
    'x-forwarded-host': 'app.railway.internal:3001',
    'x-forwarded-proto': 'https',
    'x-real-ip': '127.0.0.1',
    forwarded: 'for=127.0.0.1;host=app.railway.internal',
  };
  for (const path of paths)
    for (const method of ['GET', 'HEAD', 'POST', 'PUT', 'DELETE', 'OPTIONS'])
      for (const headers of [
        { ...host, ...operator },
        { ...host, ...operator, 'x-edge-proof': secret },
        { ...host, ...operator, ...forged, 'x-edge-proof': secret },
      ]) {
        const answer = await call(publicPort, path, headers, method);
        // An address that no operation serves can answer the page of the web
        // application, which is HTML. No form answers an operation.
        assert.ok(
          answer.status === 404 ||
            answer.status === 400 ||
            (answer.status === 200 && answer.type.startsWith('text/html')),
          `${method} ${path}: ${String(answer.status)} ${answer.type}`,
        );
      }
  // Forged proxy headers are no proof either.
  const refused = await call(publicPort, '/api/account', {
    ...host,
    ...forged,
  });
  assert.equal(refused.code, 'edge_proof_required');
});

await test('a kept-alive connection proves each request again', async () => {
  const agent = new Agent({ keepAlive: true, maxSockets: 1 });
  try {
    const proved = await call(
      publicPort,
      '/api/account',
      { ...host, 'x-edge-proof': secret },
      'GET',
      agent,
    );
    assert.equal(proved.code, 'unauthenticated');
    const reused = await call(publicPort, '/api/account', host, 'GET', agent);
    assert.equal(reused.code, 'edge_proof_required');
  } finally {
    agent.destroy();
  }
});

/**
 * Sends raw bytes and answers the first status line, or `closed` when the
 * server closes the connection without an answer.
 */
function raw(port: number, bytes: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const socket = connect(port, '127.0.0.1');
    let received = '';
    socket.setEncoding('utf8');
    socket.on('data', (chunk: string) => {
      received += chunk;
      const end = received.indexOf('\r\n');
      if (end === -1) return;
      resolve(received.slice(0, end));
      socket.destroy();
    });
    socket.on('error', () => {
      resolve('closed');
    });
    socket.on('close', () => {
      resolve('closed');
    });
    socket.on('connect', () => {
      socket.write(bytes);
    });
    socket.setTimeout(5000, () => {
      socket.destroy();
      reject(new Error('The raw request got no answer.'));
    });
  });
}

/**
 * Sends raw bytes, reads the answer, and resolves when the server ends the
 * connection. The client never closes it first.
 */
function serverCloses(port: number, bytes: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const socket = connect(port, '127.0.0.1');
    let received = '';
    socket.setEncoding('utf8');
    socket.on('data', (chunk: string) => {
      received += chunk;
    });
    socket.on('error', () => {
      resolve(received);
    });
    socket.on('close', () => {
      resolve(received);
    });
    socket.on('connect', () => {
      socket.write(bytes);
    });
    socket.setTimeout(5000, () => {
      socket.destroy();
      reject(new Error('The server kept the connection open.'));
    });
  });
}

await test('an upgrade or a tunnel never passes without the proof', async () => {
  for (const port of [publicPort, operatorPort]) {
    const upgrade = await raw(
      port,
      'GET /api/account HTTP/1.1\r\nHost: notes.example.test\r\nConnection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n\r\n',
    );
    assert.doesNotMatch(upgrade, / (101|200) /, upgrade);
    const tunnel = await raw(
      port,
      'CONNECT notes.example.test:443 HTTP/1.1\r\nHost: notes.example.test:443\r\n\r\n',
    );
    assert.doesNotMatch(tunnel, / 200 /, tunnel);
  }
  // A refused upgrade must not keep its socket, because no server timeout
  // reaches it.
  const refused = await serverCloses(
    publicPort,
    'GET /api/account HTTP/1.1\r\nHost: notes.example.test\r\nConnection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n\r\n',
  );
  assert.match(refused, /^HTTP\/1\.1 400 /);
});

await test('the proof reaches no log, also for a request that cannot be parsed', async () => {
  const broken = await raw(
    publicPort,
    `GET /api/account HTTP/1.1\r\nHost: notes.example.test\r\nX-Edge-Proof: ${secret}\r\nbroken header line\r\n\r\n`,
  );
  assert.match(broken, / 400 /);
  await call(publicPort, '/api/account', { ...host, 'x-edge-proof': secret });
  assert.ok(logs.length > 0);
  assert.ok(logs.every((line) => !line.includes(secret)));
});

await test('a refusal of the gate writes one record with no proof', async () => {
  const wrongProof = `wrong-${randomUUID()}-${randomUUID()}`;
  const before = logs.length;
  const refused = await call(publicPort, '/api/account', {
    ...host,
    'x-edge-proof': wrongProof,
  });
  assert.equal(refused.code, 'edge_proof_required');
  const records = logs
    .slice(before)
    .map((line): Record<string, unknown> => JSON.parse(line))
    .filter((record) => record.event === 'edge.proof_refused');
  assert.equal(records.length, 1);
  assert.equal(records[0]?.listener, 'public');
  assert.equal(records[0]?.route, '/api/account');
  assert.equal(records[0]?.level, 40);
  assert.ok(logs.every((line) => !line.includes(wrongProof)));
});

await app.close();
await database.destroy();
await rm(directory, { recursive: true, force: true });
