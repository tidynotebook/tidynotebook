import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:http';
import test from 'node:test';
import { importKey } from './keys.ts';
import { openS3ObjectStore } from './s3-store.ts';

await test(
  'an aborted S3 completion leaves its marker and can recover a joined object',
  { timeout: 5_000 },
  async (t) => {
    const key = importKey(randomUUID(), randomUUID(), randomUUID());
    const parts = [
      { partNumber: 1, size: 3, tag: '"adcdbd79a8d84175c229b192aadc02f2"' },
    ];
    const joined = Promise.withResolvers<void>();
    const disconnected = Promise.withResolvers<void>();
    let attempts = 0;
    let marker = true;
    let intakeTag = '"7fc597a78db7a5e206de1a686677526c-1"';
    const conditions: (string | undefined)[] = [];
    const server = createServer((request, response) => {
      switch (request.method) {
        case 'GET':
          if (marker) response.end('upload-id\n3');
          else response.writeHead(404).end();
          break;
        case 'POST':
          conditions.push(request.headers['if-none-match']);
          request.resume();
          if (++attempts === 1) {
            response.once('close', disconnected.resolve);
            request.once('end', joined.resolve);
          } else if (attempts === 2) {
            response.writeHead(404, { 'content-type': 'application/xml' });
            response.end('<Error><Code>NoSuchUpload</Code></Error>');
          } else {
            response.writeHead(412, { 'content-type': 'application/xml' });
            response.end('<Error><Code>PreconditionFailed</Code></Error>');
          }
          break;
        case 'HEAD':
          response
            .writeHead(200, { 'content-length': '3', etag: intakeTag })
            .end();
          break;
        case 'DELETE':
          if (request.url?.includes('uploadId=')) {
            response.writeHead(404, { 'content-type': 'application/xml' });
            response.end('<Error><Code>NoSuchUpload</Code></Error>');
          } else {
            marker = false;
            response.writeHead(204).end();
          }
          break;
        default:
          response.writeHead(405).end();
      }
    });
    t.after(() => {
      server.close();
      server.closeAllConnections();
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const address = server.address();
    assert.ok(address && typeof address !== 'string');
    const store = openS3ObjectStore({
      bucket: 'test',
      region: 'us-east-1',
      endpoint: `http://127.0.0.1:${String(address.port)}`,
      accessKeyId: 'test',
      secretAccessKey: 'test',
    });
    t.after(() => store.close());

    const controller = new AbortController();
    const lost = new Error('The import lost its reservation.');
    const first = assert.rejects(
      store.completeUpload(key, parts, controller.signal),
      lost,
    );
    await joined.promise;
    controller.abort(lost);
    await first;
    await disconnected.promise;
    assert.equal(marker, true);
    assert.equal(await store.completeUpload(key, parts), 'completed');
    assert.equal(await store.completeUpload(key, parts), 'completed');
    intakeTag = '"00000000000000000000000000000000-1"';
    assert.equal(await store.completeUpload(key, parts), 'corrupt');
    assert.deepEqual(conditions, ['*', '*', '*', '*']);
    assert.equal(marker, true);
    await store.abortUpload(key);
    assert.equal(marker, false);
    intakeTag = '"7fc597a78db7a5e206de1a686677526c-1"';
    assert.equal(await store.completeUpload(key, parts), 'completed');
    assert.deepEqual(conditions, ['*', '*', '*', '*']);
  },
);

await test(
  'a missing source on retry does not settle the first S3 copy',
  { timeout: 5_000 },
  async (t) => {
    const source = importKey(randomUUID(), randomUUID(), randomUUID());
    const target = importKey(randomUUID(), randomUUID(), randomUUID());
    let attempts = 0;
    const server = createServer((request, response) => {
      if (
        request.method !== 'PUT' ||
        request.headers['x-amz-copy-source'] !== `test/${source}`
      ) {
        response.writeHead(405).end();
        return;
      }
      if (++attempts === 1) return;
      response.writeHead(404, { 'content-type': 'application/xml' });
      response.end('<Error><Code>NoSuchKey</Code></Error>');
    });
    t.after(() => {
      server.close();
      server.closeAllConnections();
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const address = server.address();
    assert.ok(address && typeof address !== 'string');
    const store = openS3ObjectStore(
      {
        bucket: 'test',
        region: 'us-east-1',
        endpoint: `http://127.0.0.1:${String(address.port)}`,
        accessKeyId: 'test',
        secretAccessKey: 'test',
      },
      { connectionMs: 500, idleMs: 150 },
    );
    t.after(() => store.close());

    assert.deepEqual(await store.copy(source, target), {
      copied: false,
      settled: false,
    });
    assert.equal(attempts, 2);
  },
);
