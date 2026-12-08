/** Checks of the operations that a browser sends as a beacon. */
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  beaconExtension,
  emitBeaconModule,
  readBeaconOperations,
} from './beacons.ts';

const jsonBody = {
  required: true,
  content: { 'application/json': { schema: { type: 'object' } } },
};

function documentOf(
  method: string,
  operation: Record<string, unknown>,
  path = '/api/ingest',
): Record<string, unknown> {
  return {
    openapi: '3.1.2',
    paths: {
      [path]: {
        [method]: {
          operationId: 'ingestClientBatch',
          requestBody: jsonBody,
          [beaconExtension]: true,
          ...operation,
        },
      },
    },
  };
}

await test('a marked POST with a JSON body gets a typed sender', () => {
  const operations = readBeaconOperations(documentOf('post', {}));
  assert.deepEqual(operations, [
    { id: 'ingestClientBatch', path: '/api/ingest' },
  ]);
  const module = emitBeaconModule(operations);
  assert.match(
    module,
    /export function ingestClientBatchBeacon\(body: IngestClientBatchData\['body'\]\): boolean/,
  );
  assert.match(module, /navigator\.sendBeacon\(/);
  assert.match(module, /\/api\/ingest`/);
  assert.match(module, /type: 'application\/json'/);
});

await test('an operation with no mark gets no sender', () => {
  const document = documentOf('post', { [beaconExtension]: undefined });
  assert.deepEqual(readBeaconOperations(document), []);
  assert.doesNotMatch(emitBeaconModule([]), /import/);
});

await test('a mark that a beacon cannot serve stops generation', () => {
  const cases: [string, Record<string, unknown>, string?][] = [
    ['get', {}],
    ['post', { [beaconExtension]: 'yes' }],
    ['post', { requestBody: undefined }],
    ['post', { requestBody: { ...jsonBody, required: false } }],
    [
      'post',
      { requestBody: { required: true, content: { 'text/plain': {} } } },
    ],
    ['post', {}, '/api/ingest/{kind}'],
    ['post', { parameters: [{ name: 'x-key', in: 'header', required: true }] }],
  ];
  for (const [method, operation, path] of cases)
    assert.throws(
      () => readBeaconOperations(documentOf(method, operation, path)),
      /^Error: Beacon: ingestClientBatch /,
    );
});
