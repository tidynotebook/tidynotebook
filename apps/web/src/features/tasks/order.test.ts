import assert from 'node:assert/strict';
import test from 'node:test';
import { reorderTasks } from './order.ts';
const task = (id: string, position: string) => ({
  id,
  position,
  priority: 4 as const,
  due: null,
  workspaceId: 'workspace',
});
await test('moving a task changes only its position in the same priority and day', () => {
  const a = task('a', 'a'),
    b = task('b', 'b'),
    c = task('c', 'c');
  const plan = reorderTasks([a, b, c], c, b);
  assert.equal(plan.length, 1);
  assert.equal(plan[0]?.task.id, 'c');
  assert.ok(
    plan[0] && a.position < plan[0].position && plan[0].position < b.position,
  );
  assert.deepEqual(
    reorderTasks([a, b, c], a, { ...c, workspaceId: 'another' }),
    [],
  );
});
await test('a move fits between equal imported positions', () => {
  const a = task('a', 'a'),
    b = task('b', 'a'),
    c = task('c', 'z');
  const plan = reorderTasks([a, b, c], c, b);
  assert.deepEqual(
    plan.map((row) => row.task.id),
    ['a', 'c', 'b'],
  );
  assert.deepEqual(
    plan.map((row) => row.position).sort(),
    plan.map((row) => row.position),
  );
});
