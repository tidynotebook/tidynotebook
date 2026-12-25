import assert from 'node:assert/strict';
import { test } from 'node:test';

import { classifyError } from '../plugins/problem.ts';
import { createReturnGate, hasStorableTimes } from './lost-work.ts';

const task = (createdAt: string, completedAt: string) => ({
  createdAt,
  completions: [{ completedAt }],
});

const time = '2026-12-25T10:00:00.000Z';

void test('a returned to-do takes only times that the database can store', () => {
  assert.equal(hasStorableTimes(task(time, time)), true);
  assert.equal(hasStorableTimes({ completions: [] }), true);
  for (const bad of ['2026-12-25T10:00:60Z', '0000-01-01T00:00:00Z']) {
    assert.equal(hasStorableTimes(task(bad, time)), false, bad);
    assert.equal(hasStorableTimes(task(time, bad)), false, bad);
  }
});

void test('a third return waits for a later try, and a failed one gives its place back', async () => {
  const inTurn = createReturnGate(2);
  const ends = [
    Promise.withResolvers<string>(),
    Promise.withResolvers<string>(),
  ];
  const runs = ends.map(({ promise }) => inTurn(() => promise));
  await assert.rejects(
    inTurn(() => Promise.resolve('third')),
    (error: unknown) => {
      const { status, code } = classifyError(error);
      assert.deepEqual([status, code], [503, 'storage_unavailable']);
      return true;
    },
  );
  ends[0]?.resolve('first');
  assert.equal(await runs[0], 'first');
  assert.equal(await inTurn(() => Promise.resolve('third')), 'third');
  ends[1]?.reject(new Error('stopped'));
  await assert.rejects(runs[1] ?? Promise.resolve(), /stopped/);
  assert.deepEqual(
    await Promise.all([1, 2].map((n) => inTurn(() => Promise.resolve(n)))),
    [1, 2],
  );
});
