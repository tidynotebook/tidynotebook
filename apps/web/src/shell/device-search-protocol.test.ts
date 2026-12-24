import assert from 'node:assert/strict';
import test from 'node:test';
import type { NoteUse } from '@tidynotebook/sync';
import { datesDiffer, staleness } from './device-search-protocol.ts';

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

await test('dates that come after a query change its answer, and opens do not', () => {
  const use = (
    changedAt: number | null,
    opens = 0,
    zone: string | null = null,
  ): NoteUse => ({
    signals: new Map([['a', { changedAt, openedAt: null, opens }]]),
    zone,
  });
  assert.equal(datesDiffer({ signals: new Map(), zone: null }, use(1)), true);
  assert.equal(datesDiffer(use(null), use(1)), true);
  assert.equal(datesDiffer(use(1), use(1, 0, 'UTC')), true);
  assert.equal(datesDiffer(use(1), use(1, 5)), false);
});
