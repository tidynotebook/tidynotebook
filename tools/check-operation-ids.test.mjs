import assert from 'node:assert/strict';
import test from 'node:test';
import { operationIdFailures } from './check-operation-ids.mjs';

const previous = {
  paths: { '/notes': { get: { operationId: 'listNotes' } } },
};

await test('accepts a new operation beside an unchanged operation ID', () => {
  const current = {
    paths: {
      '/notes': {
        get: { operationId: 'listNotes' },
        post: { operationId: 'createNote' },
      },
    },
  };
  assert.deepEqual(operationIdFailures(previous, current), []);
});

await test('rejects a changed ID and reuse at a different address', () => {
  const current = {
    paths: {
      '/notes': { get: { operationId: 'readNotes' } },
      '/old-notes': { get: { operationId: 'listNotes' } },
    },
  };
  assert.deepEqual(operationIdFailures(previous, current), [
    'GET /notes changed operation ID listNotes to readNotes.',
    'GET /old-notes uses operation ID listNotes from GET /notes.',
  ]);
});
