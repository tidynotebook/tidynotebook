import assert from 'node:assert/strict';
import test from 'node:test';
import type { Task } from '@tidynotebook/core';
import type { EditFields } from './inline-edit.ts';
import { isOnDevice } from './saved-words.ts';

const call: Task = {
  id: 'task-1',
  title: 'Call',
  description: '',
  workspaceId: 'a',
  position: 'b',
  occurrenceId: 'occurrence',
  revision: 1,
  state: 'open',
  assigneeId: null,
  createdBy: 'me',
  createdByGrant: null,
  due: { date: '2026-12-28', time: '09:00' },
  repeat: null,
  priority: 4,
  reminders: [],
  source: null,
  trashedAt: null,
  trashToken: null,
};

const words = { id: 'task-1', line: 'Call Bob', description: '' };
const waiting = (fields: EditFields, taskId = 'task-1') => ({
  command: {
    operation: 'updateTask' as const,
    taskId,
    body: {
      deviceId: 'device',
      mutationId: 'mutation',
      seenRevision: 1,
      command: { kind: 'edit' as const, fields },
    },
  },
});

await test('an edit is saved when the task has it or when it waits for the server', () => {
  const fields = { title: 'Call Bob', due: null };
  const edit = { ...words, isEdit: true, fields };
  const isSaved = (
    tasks: readonly Task[],
    queue: readonly ReturnType<typeof waiting>[] = [],
  ) => isOnDevice(edit, { tasks: [...tasks], queue });
  assert.equal(isSaved([call]), false);
  assert.equal(isSaved([{ ...call, title: 'Call Bob' }]), false);
  assert.equal(isSaved([{ ...call, title: 'Call Bob', due: null }]), true);
  assert.equal(isSaved([call], [waiting(fields)]), true);
  assert.equal(isSaved([call], [waiting({ title: 'Call Bob' })]), false);
  assert.equal(isSaved([call], [waiting(fields, 'task-2')]), false);
});

await test('an edit that removes the repeat is not saved while the task repeats', () => {
  const edit = { ...words, isEdit: true, fields: { repeat: null } };
  const repeats: Task = {
    ...call,
    repeat: {
      pattern: { frequency: 'daily' },
      interval: 1,
      anchor: '2026-12-28',
    },
  };
  assert.equal(isOnDevice(edit, { tasks: [repeats], queue: [] }), false);
  assert.equal(isOnDevice(edit, { tasks: [call], queue: [] }), true);
});

await test('an edit of an older version, with no fields, always comes back', () => {
  const edit = { ...words, isEdit: true };
  assert.equal(isOnDevice(edit, { tasks: [call], queue: [] }), false);
});

await test('a new task is saved when the workspace has its ID', () => {
  assert.equal(isOnDevice(words, { tasks: [call], queue: [] }), true);
  assert.equal(isOnDevice(words, { tasks: [], queue: [] }), false);
});
