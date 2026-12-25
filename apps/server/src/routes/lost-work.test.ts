import assert from 'node:assert/strict';
import { test } from 'node:test';

import { hasStorableTimes } from './lost-work.ts';

const task = (createdAt: string | undefined, completedAt: string) =>
  ({
    createdAt,
    completions: [{ completedAt }],
  }) as unknown as Parameters<typeof hasStorableTimes>[0];

const time = '2026-12-25T10:00:00.000Z';

test('a returned to-do takes only times that the database can store', () => {
  assert.equal(hasStorableTimes(task(time, time)), true);
  assert.equal(hasStorableTimes(task(undefined, time)), true);
  for (const bad of ['2026-12-25T10:00:60Z', '0000-01-01T00:00:00Z']) {
    assert.equal(hasStorableTimes(task(bad, time)), false, bad);
    assert.equal(hasStorableTimes(task(time, bad)), false, bad);
  }
});
