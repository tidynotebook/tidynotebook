/**
 * The edge gate through the served composition: the proof of the edge on the
 * public listener and the operator API on a listener of its own. The requests
 * go over real sockets, because the listener of a request is a fact of its
 * socket.
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { request as httpRequest } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createApp, listenOperator, loadServerConfig } from '@notesapp/server';
import { createDisposableDatabase } from './support/database.ts';

const database = await createDisposableDatabase();
const directory = await mkdtemp(join(tmpdir(), 'notesapp-edge-gate-test-'));
const secret = `edge-${randomUUID()}-${randomUUID()}`;
const nextSecret = `edge-${randomUUID()}-${randomUUID()}`;
const operatorToken = `operator-${randomUUID()}-${randomUUID()}`;
const config = loadServerConfig({
  NOTESAPP_ORIGIN: 'http://notes.example.test',
  NOTESAPP_DATABASE_URL: database.runtimeUrl,
  NOTESAPP_AUTH_DATABASE_URL: database.authUrl,
  NOTESAPP_STORAGE_ROOT: directory,
  NOTESAPP_AUTH_SECRET: 'edge-gate-test-secret-0123456789abcdef',
  NOTESAPP_LOG_LEVEL: 'silent',
  NOTESAPP_MAX_BODY_BYTES: '1048576',
  NOTESAPP_MAX_HEADER_BYTES: '16384',
  NOTESAPP_REQUEST_TIMEOUT_MS: '60000',
  NOTESAPP_OPERATOR_TOKEN: operatorToken,
  NOTESAPP_EDGE_PROOF_HEADER: 'X-Edge-Proof',
  NOTESAPP_EDGE_PROOF_SECRETS: `${secret},${nextSecret}`,
  NOTESAPP_HOST: '127.0.0.1',
  NOTESAPP_OPERATOR_PORT: '3001',
});
// Port 0 lets the system choose free ports, so parallel test files never
// collide. The configuration refuses it, so the test sets it here.
const app = await createApp({
  ...config,
  operatorListen: { host: '127.0.0.1', port: 0 },
});
await app.listen({ host: '127.0.0.1', port: 0 });
const address = app.server.address();
const publicPort =
  typeof address === 'object' && address !== null ? address.port : 0;
const operatorPort = (await listenOperator(app)) ?? 0;
assert.notEqual(publicPort, 0);
assert.notEqual(operatorPort, 0);

type Answer = { readonly status: number; readonly code: string | undefined };

function call(
  port: number,
  path: string,
  headers: Readonly<Record<string, string>>,
  method = 'GET',
): Promise<Answer> {
  return new Promise((resolve, reject) => {
    const sent = httpRequest(
      { host: '127.0.0.1', port, path, method, headers },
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
          resolve({ status: response.statusCode ?? 0, code });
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

await app.close();
await rm(directory, { recursive: true, force: true });
