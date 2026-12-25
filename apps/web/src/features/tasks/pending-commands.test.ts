import assert from 'node:assert/strict';
import test from 'node:test';
import type { Task } from '@tidynotebook/core';
import type { QueuedTaskCommand, TaskQueueEntry } from '@tidynotebook/sync';
import { applyPendingTasks } from './pending-commands.ts';

const task: Task = {
  id: 'task',
  title: 'Water the plants',
  description: '- [x] Kitchen\n- [ ] Hall',
  workspaceId: 'workspace',
  position: 'a',
  occurrenceId: '4a39f077-7946-4cf4-a19b-42b76605a729',
  revision: 1,
  state: 'open',
  assigneeId: null,
  createdBy: 'owner',
  createdByGrant: null,
  due: { date: '2026-12-04' },
  repeat: {
    pattern: { frequency: 'daily' },
    interval: 1,
    anchor: '2026-12-04',
  },
  priority: 1,
  reminders: [],
  source: null,
  trashedAt: null,
  trashToken: null,
};
const cleared = '- [ ] Kitchen\n- [ ] Hall';
const base = { deviceId: 'device', seenRevision: 1 };

const complete: QueuedTaskCommand = {
  operation: 'completeTask',
  taskId: task.id,
  body: {
    ...base,
    mutationId: 'complete',
    completionId: 'done',
    occurrenceId: task.occurrenceId,
  },
};
const reopen: QueuedTaskCommand = {
  operation: 'reopenTask',
  taskId: task.id,
  body: { ...base, mutationId: 'reopen', completionId: 'done' },
};
const describe = (description: string): QueuedTaskCommand => ({
  operation: 'updateTask',
  taskId: task.id,
  body: {
    ...base,
    mutationId: 'describe',
    command: { kind: 'edit', fields: { description } },
  },
});
const move: QueuedTaskCommand = {
  operation: 'updateTask',
  taskId: task.id,
  body: {
    ...base,
    mutationId: 'de69c6f5-31a7-4b6c-979b-c41e2ccb65bf',
    command: { kind: 'edit', fields: { due: { date: '2026-12-08' } } },
  },
};

function shownAfter(...commands: readonly QueuedTaskCommand[]) {
  const queue: TaskQueueEntry[] = commands.map((command, index) => ({
    sequence: index + 1,
    digest: '',
    refusal: null,
    conflicts: [],
    mutationId: command.body.mutationId,
    command,
  }));
  const { tasks } = applyPendingTasks(
    [task],
    [],
    queue,
    'owner',
    'workspace',
    'owner',
    () => 'UTC',
    Date.parse('2026-12-04T10:00:00Z'),
  );
  return tasks[0]?.description;
}

await test('waiting changes show the steps as the server will save them', () => {
  assert.equal(shownAfter(complete), cleared);
  assert.equal(shownAfter(complete, complete), cleared);
  assert.equal(shownAfter(complete, reopen), task.description);
  assert.equal(shownAfter(complete, move, reopen), task.description);
  const words = '- [ ] Kitchen and bath\n- [ ] Hall';
  assert.equal(shownAfter(complete, describe(words), reopen), words);
  assert.equal(shownAfter(complete, describe(words), move, reopen), words);
  assert.equal(
    shownAfter(describe('- [x] All'), complete, reopen),
    '- [x] All',
  );
});
