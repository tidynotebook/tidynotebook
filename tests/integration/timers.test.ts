import assert from 'node:assert/strict';
import test from 'node:test';
import pg from 'pg';
import { testServerUrl } from './support/database.ts';
import { mockTimers } from './support/timers.ts';

await test('a pool client taken while timers are mocked keeps its connection', async (t) => {
  const idleTimeoutMillis = 100;
  const pool = new pg.Pool({
    connectionString: testServerUrl(),
    max: 1,
    idleTimeoutMillis,
  });
  t.after(() => pool.end());
  (await pool.connect()).release();

  mockTimers(t, ['setTimeout']);
  const client = await pool.connect();
  t.mock.timers.reset();
  try {
    const { rows } = await client.query<{ value: number }>(
      'select 1 as value from pg_sleep($1)',
      [(idleTimeoutMillis * 3) / 1000],
    );
    assert.deepEqual(rows, [{ value: 1 }]);
  } finally {
    client.release();
  }
});

await test('the timer mock still runs and clears mocked timers', (t) => {
  mockTimers(t, ['setTimeout', 'setInterval']);
  const calls: string[] = [];
  const kept = setTimeout(() => calls.push('timeout'), 10);
  const cleared = setTimeout(() => calls.push('cleared'), 10);
  const interval = setInterval(() => calls.push('interval'), 10);
  clearTimeout(cleared);
  t.mock.timers.tick(10);
  clearInterval(interval);
  t.mock.timers.tick(20);
  clearTimeout(kept);
  assert.deepEqual(calls, ['timeout', 'interval']);
});
