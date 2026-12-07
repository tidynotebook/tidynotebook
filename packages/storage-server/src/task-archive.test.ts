import assert from 'node:assert/strict';
import test from 'node:test';
import pg from 'pg';
import { createTaskArchiveRecovery } from './task-archive.ts';

const backend = { pid: 47, started: '2026-12-07T00:00:00Z' };

await test('archive recovery confirms the backend identity before releasing its slot', async (t) => {
  const pool = new pg.Pool();
  const queries = t.mock.method(pool, 'query', async () => ({ rows: [] }));
  const pending: number[] = [];
  const recovery = createTaskArchiveRecovery(pool, (count) =>
    pending.push(count),
  );
  const released = Promise.withResolvers<void>();
  const renew = t.mock.fn(async () => true);
  try {
    recovery.start(backend, { renew, release: async () => released.resolve() });
    await released.promise;
  } finally {
    await recovery.close();
    await pool.end();
  }
  assert.equal(renew.mock.callCount(), 1);
  assert.equal(queries.mock.callCount(), 2);
  assert.match(
    String(queries.mock.calls[0]?.arguments[0]),
    /pg_terminate_backend/,
  );
  assert.match(
    String(queries.mock.calls[1]?.arguments[0]),
    /select pid from pg_stat_activity/,
  );
  for (const call of queries.mock.calls)
    assert.deepEqual(call.arguments[1], [backend.pid, backend.started]);
  assert.deepEqual(pending, [1, 0]);
});

await test('archive recovery shutdown drops its work without releasing an unconfirmed slot', async (t) => {
  const pool = new pg.Pool();
  const query = t.mock.method(pool, 'query', async () => ({ rows: [] }));
  const renewal = Promise.withResolvers<boolean>();
  const release = t.mock.fn(async () => undefined);
  const recovery = createTaskArchiveRecovery(pool);
  recovery.start(backend, { renew: () => renewal.promise, release });
  const closing = recovery.close();
  renewal.resolve(true);
  await closing;
  await pool.end();
  assert.equal(query.mock.callCount(), 0);
  assert.equal(release.mock.callCount(), 0);
});
