import assert from 'node:assert/strict';
import test from 'node:test';
import { afterTaskClose } from './task-path.ts';

await test('a closed task goes back to the list that opened it', () => {
  assert.equal(afterTaskClose('area', 'today', true), -1);
});

await test('a task of a direct link gives its place to the list', () => {
  assert.equal(afterTaskClose('area', 'today', false), '/w/area/tasks/today');
});
