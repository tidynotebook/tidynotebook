import assert from 'node:assert/strict';
import test from 'node:test';
import { afterTaskClose, taskOfAddress } from './task-path.ts';

await test('a closed task goes back to the list that opened it', () => {
  assert.equal(afterTaskClose('area', 'today', true), -1);
});

await test('a task of a direct link gives its place to the list', () => {
  assert.equal(afterTaskClose('area', 'today', false), '/w/area/tasks/today');
});

await test('a task of the query is selected as a task of the path is', () => {
  assert.equal(taskOfAddress(undefined, 'water'), 'water');
  assert.equal(taskOfAddress('plan', 'water'), 'plan');
  assert.equal(taskOfAddress(undefined, null), undefined);
});
