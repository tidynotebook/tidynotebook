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
    const parts = [{ partNumber: 1, size: 3, tag: 'etag' }];
    const joined = Promise.withResolvers<void>();
    const disconnected = Promise.withResolvers<void>();
    let attempts = 0;
    let marker = true;
    const server = createServer((request, response) => {
      switch (request.method) {
        case 'GET':
          if (marker) response.end('upload-id\n3');
          else response.writeHead(404).end();
          break;
        case 'POST':
          request.resume();
          if (++attempts === 1) {
            response.once('close', disconnected.resolve);
            request.once('end', joined.resolve);
          } else {
            response.writeHead(404, { 'content-type': 'application/xml' });
            response.end('<Error><Code>NoSuchUpload</Code></Error>');
          }
          break;
        case 'HEAD':
          response.writeHead(200, { 'content-length': '3' }).end();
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
    assert.equal(marker, true);
    await store.abortUpload(key);
    assert.equal(marker, false);
  },
);
