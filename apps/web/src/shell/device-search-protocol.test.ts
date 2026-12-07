import assert from 'node:assert/strict';
import test from 'node:test';
import { staleness } from './device-search-protocol.ts';

await test('a draft makes the drafts stale and a file every note', () => {
  assert.equal(staleness('draft'), 'drafts');
  assert.equal(staleness('document'), 'drafts');
  assert.equal(staleness('queue'), 'drafts');
  for (const kind of ['file', 'purge', 'reset'] as const)
    assert.equal(staleness(kind), 'all', kind);
  for (const kind of ['task', 'review', 'cursor', 'conflict'] as const)
    assert.equal(staleness(kind), 'none', kind);
});
