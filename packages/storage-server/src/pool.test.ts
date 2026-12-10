import assert from 'node:assert/strict';
import test from 'node:test';
import { commitDeadlineMs, poolSizes, queryDeadlineMs } from './pool.ts';

await test('all serving pools fit the documented 44-connection budget', () => {
  const total = Object.values(poolSizes).reduce((sum, size) => sum + size, 0);
  assert.equal(total, 44);
});

await test('only a COMMIT gets the longer client deadline', () => {
  assert.equal(commitDeadlineMs, 5_000);
  assert.equal(queryDeadlineMs(1_000, 'commit'), 5_000);
  assert.equal(queryDeadlineMs(1_000, { text: ' COMMIT; ' }), 5_000);
  assert.equal(
    queryDeadlineMs(2_000, {
      text: "select current_setting('notesapp.sync_hints', true) as mark; commit",
    }),
    5_000,
  );
  assert.equal(queryDeadlineMs(6_000, 'commit'), 6_000);
  assert.equal(queryDeadlineMs(1_000, 'select 1'), 1_000);
  assert.equal(queryDeadlineMs(1_000, 'begin'), 1_000);
  assert.equal(queryDeadlineMs(1_000, 'rollback'), 1_000);
  assert.equal(queryDeadlineMs(1_000, "select 'commit'"), 1_000);
  assert.equal(
    queryDeadlineMs(1_000, 'update notes set committed = true'),
    1_000,
  );
  assert.equal(queryDeadlineMs(0, 'commit'), 0);
});
