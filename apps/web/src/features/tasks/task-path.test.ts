import assert from 'node:assert/strict';
import test from 'node:test';
import {
  afterTaskClose,
  selectedTaskPath,
  taskOfAddress,
} from './task-path.ts';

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

await test('a selected task has its workspace only when the list has another one', () => {
  const path = (workspaceId: string) =>
    selectedTaskPath('area', 'today', { workspaceId, taskId: 'water' });
  assert.equal(path('area'), '/w/area/tasks/today/water');
  assert.equal(path('home'), '/w/area/tasks/today/water?of=home');
});
