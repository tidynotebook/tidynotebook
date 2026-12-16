import assert from 'node:assert/strict';
import test from 'node:test';
import {
  poolSizes,
  processConnectionLimit,
  queryDeadlineMs,
  servingPool,
  writeDeadlineMs,
} from './pool.ts';

await test('all serving pools fit the documented 33-connection budget', () => {
  const total = Object.values(poolSizes).reduce((sum, size) => sum + size, 0);
  assert.equal(total, 33);
  assert.equal(processConnectionLimit, total);
});

await test('a serving pool keeps at most two idle connections, inside its size', () => {
  for (const size of Object.values(poolSizes)) {
    const { max, min, idleTimeoutMillis } = servingPool(size);
    assert.equal(max, size);
    assert.equal(min, Math.min(2, size));
    assert.equal(idleTimeoutMillis, 30_000);
  }
});

await test('a COMMIT or a write with no deadline cleanup gets the write deadline', () => {
  assert.equal(writeDeadlineMs, 5_000);
  const write = (text: string): number =>
    queryDeadlineMs(1_000, { text }, false);
  // COMMIT, alone or at the end of the sync hint batch.
  assert.equal(write('commit'), 5_000);
  assert.equal(write(' COMMIT; '), 5_000);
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
  // Coordination write functions, called outside a transaction.
  assert.equal(write('select notesapp_release_stream($1)'), 5_000);
  assert.equal(
    write('select public.notesapp_attempt_archive_multipart($1, $2)'),
    5_000,
  );
  // Identity write functions.
  assert.equal(
    write('select public.notesapp_claim_hosted_plan_writer($1, $2, $3)'),
    5_000,
  );
  assert.equal(write('select * from notesapp_revoke_session($1)'), 5_000);
  // Statements that the auth library and the stores send.
  assert.equal(write('insert into "session" ("id") values ($1)'), 5_000);
  assert.equal(write('update "user" set "name" = $1 where "id" = $2'), 5_000);
  assert.equal(write('delete from "verification" where "id" = $1'), 5_000);
  assert.equal(
    write('with gone as (delete from attempts where at < $1) select 1'),
    5_000,
  );
  assert.equal(queryDeadlineMs(6_000, 'commit', false), 6_000);
});

await test('a read keeps the statement deadline', () => {
  const read = (text: string): number =>
    queryDeadlineMs(1_000, { text }, false);
  assert.equal(read('select 1'), 1_000);
  assert.equal(read('begin'), 1_000);
  assert.equal(read('rollback'), 1_000);
  assert.equal(read("select 'commit'"), 1_000);
  assert.equal(read('select id from notes for update'), 1_000);
  assert.equal(read('select updated_at, deleted from notes'), 1_000);
  assert.equal(read('select notesapp_session_account($1)'), 1_000);
  assert.equal(read('select * from notesapp_search($1, $2)'), 1_000);
  assert.equal(queryDeadlineMs(0, 'commit', false), 0);
});

await test('a query with a deadline cleanup keeps its short deadline', () => {
  assert.equal(queryDeadlineMs(250, 'commit', true), 250);
  assert.equal(queryDeadlineMs(250, 'insert into t values (1)', true), 250);
});
