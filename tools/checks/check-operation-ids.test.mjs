import assert from 'node:assert/strict';
import test from 'node:test';
import { operationIdFailures } from './check-operation-ids.mjs';

const previous = {
  paths: { '/notes': { get: { operationId: 'listNotes' } } },
};

await test('an addition keeps the old operation ID', () => {
  const current = {
    paths: {
      '/notes': {
        get: { operationId: 'listNotes' },
        post: { operationId: 'createNote' },
      },
    },
  };
  assert.deepEqual(operationIdFailures(previous, current, [], []), []);
});

await test('an operation ID cannot change or move to a different address', () => {
  const current = {
    paths: {
      '/notes': { get: { operationId: 'readNotes' } },
      '/old-notes': { get: { operationId: 'listNotes' } },
    },
  };
  assert.deepEqual(operationIdFailures(previous, current, [], []), [
    'GET /notes changed operation ID listNotes to readNotes.',
    'GET /old-notes uses operation ID listNotes from GET /notes.',
  ]);
});

await test('a removed operation ID stays reserved in later contracts', () => {
  const current = { paths: { '/status': { get: { operationId: 'status' } } } };
  assert.deepEqual(
    operationIdFailures(previous, current, [], ['listNotes']),
    [],
  );
  assert.match(
    operationIdFailures(previous, current, [], []).join('\n'),
    /Add the removed operation ID listNotes/,
  );
  assert.match(
    operationIdFailures(current, current, ['listNotes'], []).join('\n'),
    /Keep retired operation ID listNotes/,
  );
  const reused = {
    paths: {
      '/status': current.paths['/status'],
      '/files': { get: { operationId: 'listNotes' } },
    },
  };
  assert.match(
    operationIdFailures(current, reused, ['listNotes'], ['listNotes']).join(
      '\n',
    ),
    /uses retired operation ID listNotes/,
  );
});
