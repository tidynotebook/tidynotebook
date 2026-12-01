import assert from 'node:assert/strict';
import test from 'node:test';
import { taskMemberName } from './task-member-name.ts';

await test('task member names keep display text and shorten email addresses', () => {
  assert.equal(taskMemberName('Sam Okafor'), 'Sam Okafor');
  assert.equal(taskMemberName('Sam @ work'), 'Sam @ work');
  assert.equal(
    taskMemberName('Priya.Raman+tasks@example.com'),
    'Priya.Raman+tasks',
  );
});
