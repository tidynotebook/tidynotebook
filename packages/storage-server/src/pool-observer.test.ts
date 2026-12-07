import assert from 'node:assert/strict';
import test from 'node:test';
import { openPool } from './pool.ts';
import {
  poolStats,
  queryFaultKind,
  queryVerb,
  setPoolObserver,
} from './pool-observer.ts';

await test('a query reports its first keyword and never its text', () => {
  assert.equal(queryVerb('  SELECT note_text FROM notes'), 'select');
  assert.equal(
    queryVerb({ text: 'with x as (select 1) select * from x' }),
    'with',
  );
  assert.equal(queryVerb('vacuum notes'), 'other');
  assert.equal(queryVerb(42), 'other');
});

await test('a fault kind names the SQLSTATE class of an alert', () => {
  assert.equal(
    queryFaultKind({ code: '57014' }, false, false),
    'statement_timeout',
  );
  assert.equal(queryFaultKind({ code: '55P03' }, false, false), 'lock_timeout');
  assert.equal(queryFaultKind({ code: '40P01' }, false, false), 'deadlock');
  assert.equal(
    queryFaultKind({ code: '40001' }, false, false),
    'serialization',
  );
  assert.equal(queryFaultKind(new Error('x'), true, false), 'connection');
  assert.equal(
    queryFaultKind({ code: '57014' }, false, true),
    'client_deadline',
  );
  assert.equal(queryFaultKind(new Error('x'), false, false), 'other');
});

await test('an open pool reports its counts and a failed checkout', async () => {
  const checkouts: { pool: string; outcome: string }[] = [];
  setPoolObserver({
    checkout: (pool, _waitMs, outcome) => checkouts.push({ pool, outcome }),
    queryStart: () => () => {},
  });
  const pool = openPool({
    connectionString: 'postgresql://nobody@127.0.0.1:1/none',
    poolName: 'identity',
    max: 3,
    connectionTimeoutMillis: 500,
  });
  try {
    assert.deepEqual(
      poolStats().find((stats) => stats.name === 'identity'),
      { name: 'identity', max: 3, total: 0, idle: 0, waiting: 0 },
    );
    await assert.rejects(pool.query('select 1'));
    assert.deepEqual(checkouts, [{ pool: 'identity', outcome: 'failed' }]);
  } finally {
    setPoolObserver(null);
    await pool.end();
  }
  assert.equal(
    poolStats().some((stats) => stats.name === 'identity'),
    false,
  );
});
