import assert from 'node:assert/strict';
import test from 'node:test';
import { commitDeadlineMs, poolSizes, queryDeadlineMs } from './pool.ts';

await test('all serving pools fit the documented 44-connection budget', () => {
  const total = Object.values(poolSizes).reduce((sum, size) => sum + size, 0);
  assert.equal(total, 44);
});

await test('only a COMMIT with no deadline cleanup gets the longer client deadline', () => {
  assert.equal(commitDeadlineMs, 5_000);
  assert.equal(queryDeadlineMs(1_000, 'commit', false), 5_000);
  assert.equal(queryDeadlineMs(1_000, { text: ' COMMIT; ' }, false), 5_000);
  assert.equal(
    queryDeadlineMs(
      2_000,
      {
        text: "select current_setting('notesapp.sync_hints', true) as mark; commit",
      },
      false,
    ),
    5_000,
  );
  assert.equal(queryDeadlineMs(6_000, 'commit', false), 6_000);
  assert.equal(queryDeadlineMs(1_000, 'select 1', false), 1_000);
  assert.equal(queryDeadlineMs(1_000, 'begin', false), 1_000);
  assert.equal(queryDeadlineMs(1_000, 'rollback', false), 1_000);
  assert.equal(queryDeadlineMs(1_000, "select 'commit'", false), 1_000);
  assert.equal(
    queryDeadlineMs(1_000, 'update notes set committed = true', false),
    1_000,
  );
  assert.equal(queryDeadlineMs(0, 'commit', false), 0);
  assert.equal(queryDeadlineMs(250, 'commit', true), 250);
});
