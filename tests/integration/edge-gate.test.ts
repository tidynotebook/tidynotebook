/**
 * The edge gate through the served composition: the proof of the edge and the
 * private network of the operator API.
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createApp, loadServerConfig } from '@notesapp/server';
import { createDisposableDatabase } from './support/database.ts';

const database = await createDisposableDatabase();
const directory = await mkdtemp(join(tmpdir(), 'notesapp-edge-gate-test-'));
const secret = `edge-${randomUUID()}-${randomUUID()}`;
const nextSecret = `edge-${randomUUID()}-${randomUUID()}`;
const operatorToken = `operator-${randomUUID()}-${randomUUID()}`;
const app = await createApp(
  loadServerConfig({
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
    NOTESAPP_INTERNAL_NETWORKS: '10.0.0.0/8',
  }),
);

const host = { host: 'notes.example.test' };
const edge = '203.0.113.7';
const internal = '10.1.2.3';

await test('a request that skipped the edge is refused before the Host check', async () => {
  for (const headers of [host, { host: 'unknown.example.test' }]) {
    const refused = await app.inject({
      method: 'GET',
      url: '/api/account',
      headers,
      remoteAddress: edge,
    });
    assert.equal(refused.statusCode, 400);
    assert.equal(refused.json<{ code: string }>().code, 'edge_proof_required');
  }
  const page = await app.inject({
    method: 'GET',
    url: '/',
    headers: host,
    remoteAddress: edge,
  });
  assert.equal(page.statusCode, 400);
});

await test('a request through the edge reaches the operation', async () => {
  for (const proof of [secret, nextSecret]) {
    const answered = await app.inject({
      method: 'GET',
      url: '/api/account',
      headers: { ...host, 'x-edge-proof': proof },
      remoteAddress: edge,
    });
    assert.equal(answered.statusCode, 401);
    assert.equal(answered.json<{ code: string }>().code, 'unauthenticated');
  }
  const wrong = await app.inject({
    method: 'GET',
    url: '/api/account',
    headers: { ...host, 'x-edge-proof': `${secret}x` },
    remoteAddress: edge,
  });
  assert.equal(wrong.json<{ code: string }>().code, 'edge_proof_required');
});

await test('the platform probe answers without the proof', async () => {
  const ready = await app.inject({
    method: 'GET',
    url: '/api/ready',
    headers: { host: 'healthcheck.railway.app' },
    remoteAddress: edge,
  });
  assert.equal(ready.statusCode, 200);
});

await test('the operator API answers only the private network', async () => {
  const operator = { authorization: `Bearer ${operatorToken}` };
  const inside = await app.inject({
    method: 'GET',
    url: '/api/operator/totals',
    headers: { host: 'app.railway.internal:8080', ...operator },
    remoteAddress: internal,
  });
  assert.equal(inside.statusCode, 200);
  for (const request of [
    { headers: { ...host, ...operator }, remoteAddress: edge },
    {
      headers: { ...host, ...operator, 'x-edge-proof': secret },
      remoteAddress: edge,
    },
    // A tunnel of the edge inside the private network adds the proof.
    {
      headers: { ...host, ...operator, 'x-edge-proof': secret },
      remoteAddress: internal,
    },
  ]) {
    const hidden = await app.inject({
      method: 'GET',
      url: '/api/operator/totals',
      ...request,
    });
    assert.equal(hidden.statusCode, 404);
  }
});

await app.close();
await rm(directory, { recursive: true, force: true });
