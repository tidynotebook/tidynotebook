/** The session of a job lock, with a client that keeps each call. */
import assert from 'node:assert/strict';
import test, { mock } from 'node:test';
import pg from 'pg';
import { coordinationLocks } from './locks.ts';

function locksOf() {
  const calls: string[] = [];
  const jobs = new pg.Pool();
  mock.method(jobs, 'connect', async () => ({
    query: async (text: string) => {
      calls.push(/pg_\w+/.exec(text)?.[0] ?? text);
      return { rows: [{ taken: true }] };
    },
    release: (close: boolean) => calls.push(close ? 'close' : 'keep'),
  }));
  const locks = coordinationLocks(
    { jobs, imports: jobs, registrations: jobs },
    () => assert.fail('no statement of the pool'),
  );
  return { calls, locks };
}

await test('a failed run closes its session, which frees the lock, and keeps its error', async () => {
  const { calls, locks } = locksOf();
  const failure = new Error('failed');
  await assert.rejects(
    locks.runExclusive('sync', () => Promise.reject(failure)),
    failure,
  );
  assert.deepEqual(calls, ['pg_try_advisory_lock', 'close']);
});

await test('a good run unlocks and keeps its session', async () => {
  const { calls, locks } = locksOf();
  assert.equal(await locks.runExclusive('sync', async () => undefined), true);
  assert.deepEqual(calls, [
    'pg_try_advisory_lock',
    'pg_advisory_unlock',
    'keep',
  ]);
});
