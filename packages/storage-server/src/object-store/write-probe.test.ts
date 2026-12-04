/** Checks the readiness probe of an S3 store (record 0192). */
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import test from 'node:test';
import { openS3ObjectStore } from './s3-store.ts';
import {
  createWriteProbe,
  failedWriteCheckMs,
  writeCheckMs,
} from './write-probe.ts';

/** A service whose answers and calls a test sets and reads. */
function fakeService(): {
  head: boolean;
  write: boolean;
  time: number;
  heads: number;
  writes: number;
  readonly probe: () => Promise<boolean>;
} {
  const state = {
    head: true,
    write: true,
    time: 0,
    heads: 0,
    writes: 0,
    probe: async (): Promise<boolean> => false,
  };
  state.probe = createWriteProbe({
    head: () => {
      state.heads += 1;
      return Promise.resolve(state.head);
    },
    writeReadRemove: () => {
      state.writes += 1;
      return state.write
        ? Promise.resolve()
        : Promise.reject(new Error('AccessDenied'));
    },
    now: () => state.time,
  });
  return state;
}

await test('a key pair that sees the bucket and cannot write fails the probe', async () => {
  // Codex review of PR 288. The probe asked the bucket only, so a key pair
  // that could not write reported a store that took every upload, and every
  // upload and import then failed.
  const service = fakeService();
  service.write = false;
  assert.equal(await service.probe(), false);
  assert.equal(service.writes, 1);
});

await test('the first probe writes, and a passed write holds for a while', async () => {
  const service = fakeService();
  assert.equal(await service.probe(), true);
  assert.equal(service.writes, 1);
  // The probes of the next minutes ask the bucket only.
  for (let step = 1; step < 10; step += 1) {
    service.time = step * 60 * 1000 - 1;
    assert.equal(await service.probe(), true);
  }
  assert.equal(service.writes, 1);
  assert.equal(service.heads, 10);
  service.time = writeCheckMs;
  assert.equal(await service.probe(), true);
  assert.equal(service.writes, 2);
});

await test('a bucket that does not answer fails the probe at once', async () => {
  const service = fakeService();
  assert.equal(await service.probe(), true);
  service.head = false;
  assert.equal(await service.probe(), false);
  assert.equal(service.writes, 1);
});

await test('a failed write is tried again sooner than a passed one', async () => {
  const service = fakeService();
  service.write = false;
  assert.equal(await service.probe(), false);
  service.write = true;
  service.time = failedWriteCheckMs - 1;
  assert.equal(await service.probe(), false);
  assert.equal(service.writes, 1);
  service.time = failedWriteCheckMs;
  assert.equal(await service.probe(), true);
  assert.equal(service.writes, 2);
});

await test(
  'overlapping probes write once per replica to separate keys',
  { timeout: 5000 },
  async (t) => {
    const objects = new Map<string, string>();
    const writtenKeys: string[] = [];
    const twoWrites = Promise.withResolvers<void>();
    const finishWrites = Promise.withResolvers<void>();
    const server = createServer((request, response) => {
      const key = new URL(request.url ?? '/', 'http://localhost').pathname;
      switch (request.method) {
        case 'HEAD':
          response.end();
          break;
        case 'PUT': {
          let body = '';
          request.setEncoding('utf8');
          request.on('data', (chunk: string) => {
            body += chunk;
          });
          request.on('end', () => {
            objects.set(key, body);
            writtenKeys.push(key);
            if (new Set(writtenKeys).size === 2) twoWrites.resolve();
            void finishWrites.promise.then(() => response.end());
          });
          break;
        }
        case 'GET':
          response.end(objects.get(key) ?? '');
          break;
        case 'DELETE':
          objects.delete(key);
          response.writeHead(204).end();
          break;
        default:
          response.writeHead(405).end();
      }
    });
    t.after(() => {
      finishWrites.resolve();
      server.close();
      server.closeAllConnections();
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const address = server.address();
    assert.ok(address && typeof address !== 'string');
    const settings = {
      bucket: 'probe-test',
      region: 'us-east-1',
      endpoint: `http://127.0.0.1:${address.port}`,
      accessKeyId: 'test',
      secretAccessKey: 'test',
    };
    const first = openS3ObjectStore(settings);
    const second = openS3ObjectStore(settings);
    t.after(() => {
      first.close();
      second.close();
    });

    const results = Promise.all([first.probe(), first.probe(), second.probe()]);
    await twoWrites.promise;
    finishWrites.resolve();

    assert.deepEqual(await results, [true, true, true]);
    assert.equal(writtenKeys.length, 2);
    assert.equal(new Set(writtenKeys).size, 2);
    assert.equal(objects.size, 0);
  },
);
