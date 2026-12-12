/** The setup code of the first account against a real database. */
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  configureClient,
  createOwner,
  getSetupStatus,
} from '@tidynotebook/api-client';
import { createApp, loadServerConfig } from '@tidynotebook/server';
import { createDisposableDatabase } from './support/database.ts';
import { LogRecorder } from './support/server.ts';

function statusOf(response: Response | undefined): number {
  if (response === undefined)
    throw new Error('The generated client returned no HTTP response.');
  return response.status;
}

function problemCode(error: unknown): string {
  if (error === null || typeof error !== 'object') return '';
  const code: unknown = Object.fromEntries(Object.entries(error))['code'];
  return typeof code === 'string' ? code : '';
}

const setupCode = 'f00dfacec0ffee0123456789abcdef42';
const rateLimitMax = 10;
const database = await createDisposableDatabase();
const storageRoot = await mkdtemp(
  join(tmpdir(), 'tidynotebook-setup-code-test-'),
);
const config = loadServerConfig({
  TIDYNOTEBOOK_ORIGIN: 'http://127.0.0.1',
  TIDYNOTEBOOK_DATABASE_URL: database.runtimeUrl,
  TIDYNOTEBOOK_AUTH_DATABASE_URL: database.authUrl,
  TIDYNOTEBOOK_STORAGE_ROOT: storageRoot,
  TIDYNOTEBOOK_AUTH_SECRET: 'setup-code-test-secret-value-0123456789',
  TIDYNOTEBOOK_LOG_LEVEL: 'debug',
  TIDYNOTEBOOK_MAX_BODY_BYTES: '8388608',
  TIDYNOTEBOOK_MAX_HEADER_BYTES: '16384',
  TIDYNOTEBOOK_REQUEST_TIMEOUT_MS: '60000',
  TIDYNOTEBOOK_RATE_LIMIT_MAX: String(rateLimitMax),
  TIDYNOTEBOOK_SETUP_CODE: setupCode,
});
const printed: string[] = [];
const log = new LogRecorder();
const app = await createApp(config, {
  logStream: log,
  setupCodeOutput: (line) => {
    printed.push(line);
  },
});
await app.listen({ host: '127.0.0.1', port: 0 });
const address: string | AddressInfo | null = app.server.address();
if (address === null || typeof address === 'string')
  throw new Error('The test server did not bind a TCP port.');
configureClient(`http://127.0.0.1:${String(address.port)}`, undefined);

const origin = { origin: 'http://127.0.0.1' };
const owner = {
  email: 'owner@notes.invalid',
  password: 'owner-password-0123456789',
};

await test('a new installation prints the setup code once and asks for it', async () => {
  assert.equal(printed.length, 1);
  assert.ok(printed[0]?.includes(`setup code ${setupCode}.`));
  const status = await getSetupStatus();
  assert.equal(status.data?.initialized, false);
  assert.equal(status.data?.setupCodeRequired, true);
});

await test('setup refuses a missing and a wrong code with one problem', async () => {
  for (const code of [undefined, 'wrong-setup-code-0000', setupCode.slice(1)]) {
    const result = await createOwner({
      headers: origin,
      body: { ...owner, ...(code === undefined ? {} : { setupCode: code }) },
    });
    assert.equal(statusOf(result.response), 403, String(code));
    assert.equal(problemCode(result.error), 'setup_code_invalid');
  }
  assert.equal((await getSetupStatus()).data?.initialized, false);
});

await test('wrong codes from one client meet the rate limit', async () => {
  const statuses: number[] = [];
  for (let attempt = 0; attempt <= rateLimitMax; attempt += 1) {
    const response = await app.inject({
      method: 'POST',
      url: '/api/setup',
      remoteAddress: '198.51.100.23',
      headers: {
        ...origin,
        host: '127.0.0.1',
        'content-type': 'application/json',
      },
      payload: { ...owner, setupCode: `guess-${String(attempt)}-0123456789` },
    });
    statuses.push(response.statusCode);
  }
  assert.deepEqual(
    statuses.slice(0, rateLimitMax),
    Array(rateLimitMax).fill(403),
  );
  assert.equal(statuses.at(-1), 429);
});

await test('the right code makes the first account', async () => {
  const result = await createOwner({
    headers: origin,
    body: { ...owner, setupCode },
  });
  assert.equal(statusOf(result.response), 201, JSON.stringify(result.error));
  const status = await getSetupStatus();
  assert.equal(status.data?.initialized, true);
  assert.equal(status.data?.setupCodeRequired, false);
});

await test('the code makes no second account', async () => {
  const result = await createOwner({
    headers: origin,
    body: {
      email: 'second@notes.invalid',
      password: 'second-password-0123456789',
      setupCode,
    },
  });
  assert.equal(statusOf(result.response), 403);
  assert.equal(problemCode(result.error), 'forbidden');
});

await test('the structured log never holds the code', () => {
  assert.ok(log.lines.length > 0);
  for (const line of log.lines) assert.ok(!line.includes(setupCode), line);
});

await test('a start after the first account prints no code', async () => {
  const later: string[] = [];
  const restarted = await createApp(config, {
    setupCodeOutput: (line) => {
      later.push(line);
    },
  });
  try {
    await restarted.ready();
    assert.deepEqual(later, []);
  } finally {
    await restarted.close();
  }
});

await app.close();
await rm(storageRoot, { recursive: true, force: true });
await database.destroy();
