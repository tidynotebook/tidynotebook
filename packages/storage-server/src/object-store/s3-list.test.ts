import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import test, { type TestContext } from 'node:test';
import { missingImages } from '../attachments/missing-images.ts';
import type { ArchivePlanRow } from '../attachments/port.ts';
import { reportedDeletions } from '../attachments/reclaim.ts';
import {
  IncompleteListError,
  openS3ObjectStore,
  stagingPrefix,
  type ObjectStore,
} from './index.ts';

/** A store of S3 whose service gives one answer to each call. */
async function answering(
  t: TestContext,
  status: number,
  body: string,
  told: (method: string, sent: string) => void = () => undefined,
) {
  const server = createServer((request, response) => {
    let sent = '';
    request.on('data', (chunk) => (sent += String(chunk)));
    request.on('end', () => {
      told(request.method ?? '', sent);
      response.writeHead(status, { 'content-type': 'application/xml' });
      response.end(request.method === 'HEAD' ? undefined : body);
    });
  });
  t.after(() => {
    server.close();
    server.closeAllConnections();
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  return openS3ObjectStore({
    bucket: 'test',
    region: 'us-east-1',
    endpoint: `http://127.0.0.1:${String(address.port)}`,
    accessKeyId: 'test',
    secretAccessKey: 'test',
  });
}

await test('a list page that is cut and names no next page is a failure', async (t) => {
  const page = (isCut: boolean) =>
    `<ListBucketResult><IsTruncated>${String(isCut)}</IsTruncated><Contents><Key>${stagingPrefix}a</Key><Size>3</Size></Contents></ListBucketResult>`;
  const cut = await answering(t, 200, page(true));
  const seen: string[] = [];
  await assert.rejects(async () => {
    for await (const { key } of cut.list(stagingPrefix)) seen.push(key);
  }, IncompleteListError);
  assert.deepEqual(seen, [`${stagingPrefix}a`]);
  const whole = await answering(t, 200, page(false));
  seen.length = 0;
  for await (const { key } of whole.list(stagingPrefix)) seen.push(key);
  assert.equal(seen.length, 1);
});

await test('a deletion below a prefix removes the names of a cut page before it fails', async (t) => {
  const prefix = 'workspaces/00000000-0000-4000-8000-000000000001/';
  const deleted: string[] = [];
  const store = await answering(
    t,
    200,
    `<ListBucketResult><IsTruncated>true</IsTruncated><Contents><Key>${prefix}a</Key></Contents><Contents><Key>${prefix}b</Key></Contents></ListBucketResult>`,
    (method, sent) => {
      if (method === 'POST')
        deleted.push(...[...sent.matchAll(/<Key>(.*?)<\/Key>/g)].map(String));
    },
  );
  await assert.rejects(store.removePrefix(prefix), IncompleteListError);
  assert.equal(deleted.length, 2);
});

await test('a group deletion that the store refuses says so', async (t) => {
  const prefix = 'workspaces/00000000-0000-4000-8000-000000000001/';
  for (const [code, reason] of [
    ['AccessDenied', 'refused'],
    ['InternalError', 'unavailable'],
  ] as const) {
    // One answer serves the list and the deletion, and each reads its own part.
    const store = await answering(
      t,
      200,
      `<Result><Contents><Key>${prefix}a</Key></Contents><Error><Key>${prefix}a</Key><Code>${code}</Code></Error></Result>`,
    );
    const told: string[] = [];
    const deleteObjects = reportedDeletions((failure) =>
      told.push(failure.reason),
    );
    await assert.rejects(
      deleteObjects('workspace', () => store.removePrefix(prefix)),
    );
    assert.deepEqual(told, [reason]);
  }
});

const objectId = '00000000-0000-4000-9000-000000000001';
const picture: ArchivePlanRow = {
  fileId: 'file',
  path: 'attachments/roof.png',
  kind: 'attachment',
  headRevisionId: 'revision',
  size: 3,
  updatedAt: new Date('2026-12-26T00:00:00Z'),
  image: { digest: '0'.repeat(64), objectId },
};
const look = (store: ObjectStore, count: number) =>
  missingImages(
    store,
    objectId,
    Array.from({ length: count }, (_, index) => ({
      ...picture,
      image: { digest: index.toString(16).padStart(64, '0'), objectId },
    })),
    new AbortController().signal,
  );

await test('only a refused access means that the key cannot list', async (t) => {
  const refusing = (code: string) =>
    answering(t, 403, `<Error><Code>${code}</Code></Error>`);
  assert.equal(await look(await refusing('AccessDenied'), 40), 'refused');
  for (const code of [
    'InvalidAccessKeyId',
    'SignatureDoesNotMatch',
    'RequestTimeTooSkewed',
  ])
    await assert.rejects(look(await refusing(code), 40), {
      name: 'ObjectStoreUnavailableError',
    });
  // The answer about one object has no body, so its status decides.
  assert.equal(await look(await refusing('AccessDenied'), 1), 'refused');
});
