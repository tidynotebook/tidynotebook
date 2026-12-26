import assert from 'node:assert/strict';
import test from 'node:test';
import { createTask, type Task } from '@tidynotebook/core';
import {
  copyOfOther,
  openableTask,
  taskDuringCompletion,
  type LinkedTask,
} from './open-task.ts';

const created = createTask(
  {
    id: 'task',
    title: 'Pack the compass',
    occurrenceId: '4a39f077-7946-4cf4-a19b-42b76605a729',
    position: 'a',
    due: null,
  },
  {
    accountId: 'account',
    workspaceId: 'workspace',
    role: 'owner',
    member: () => true,
    automaticId: null,
    grantId: null,
    clientId: null,
  },
);
assert.equal(created.kind, 'created');
const { task } = created;

const linked = (answer: Task | null): LinkedTask => ({
  navigation: 'entry',
  accountId: 'account',
  task: answer,
  retryable: false,
});

await test('a notification waits for the server before it shows a task', () => {
  const answer = { ...task, title: 'Pack the map' };
  assert.equal(openableTask(task, null, false), task);
  assert.equal(openableTask(task, null, true), undefined);
  assert.equal(openableTask(task, linked(null), true), undefined);
  assert.equal(openableTask(task, linked(answer), true), answer);
});

await test('a change on this device wins over an older answer of the server', () => {
  const changed = { ...task, revision: task.revision + 1 };
  assert.equal(openableTask(changed, linked(task), true), changed);
});

await test('the newer copy of the list and of the store shows', () => {
  const newer = { ...task, revision: task.revision + 1 };
  const shown = (listed: Task, stored: Task) =>
    copyOfOther(
      listed,
      { task: stored, completions: new Map(), isNew: false },
      null,
    ).cached;
  assert.equal(shown(newer, task), newer);
  assert.equal(shown(task, newer), newer);
});

await test('the panel keeps the task as it was while its row leaves', () => {
  const next = { ...task, revision: 2, occurrenceId: 'next' };
  const shown = (phase: string) =>
    taskDuringCompletion(next, { task, phase }).selected;
  assert.equal(shown('checked'), task);
  assert.equal(shown('restoring'), task);
  assert.equal(shown('hidden'), next);
  assert.equal(
    taskDuringCompletion(
      { ...next, trashedAt: '2026-12-03T10:00:00Z' },
      { task, phase: 'checked' },
    ).selected,
    undefined,
  );
});
