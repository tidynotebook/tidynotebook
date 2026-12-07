import assert from 'node:assert/strict';
import test from 'node:test';
import { staleness } from './device-search-protocol.ts';

await test('a change of one note makes that note stale', () => {
  for (const kind of ['draft', 'document', 'queue', 'file', 'purge'] as const)
    assert.equal(staleness({ kind, fileId: 'a' }), 'note', kind);
});

await test('a change with no note or a reset makes every note stale', () => {
  assert.equal(staleness({ kind: 'file', fileId: null }), 'all');
  assert.equal(staleness({ kind: 'reset', fileId: 'a' }), 'all');
});

await test('a change of no text makes nothing stale', () => {
  for (const kind of ['task', 'review', 'cursor', 'conflict'] as const)
    assert.equal(staleness({ kind, fileId: 'a' }), 'none', kind);
  assert.equal(staleness({ kind: 'queue', fileId: null }), 'none');
});
