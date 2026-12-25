import assert from 'node:assert/strict';
import test from 'node:test';
import { dropMoves } from './use-task-drag.ts';

const on = (date: string) => ({ due: { date } });

await test('a day takes a drop only when it moves one of the tasks', () => {
  assert.equal(dropMoves(null, '2026-12-28'), false);
  assert.equal(dropMoves([on('2026-12-28')], '2026-12-28'), false);
  assert.equal(dropMoves([on('2026-12-28')], '2026-12-29'), true);
  assert.equal(
    dropMoves([on('2026-12-28'), on('2026-12-29')], '2026-12-28'),
    true,
  );
});
