import assert from 'node:assert/strict';
import test from 'node:test';
import type { Task, TaskCompletion } from '@tidynotebook/core';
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

type Answer = NonNullable<TaskQueueEntry['accepted']>;

const next: Task = {
  ...task,
  description: cleared,
  revision: 2,
  due: { date: '2026-12-05' },
  occurrenceId: '0c2f4b0e-55b6-4c44-8f0e-6a3f3a3f1d10',
};
const completion: TaskCompletion = {
  id: 'done',
  taskId: task.id,
  workspaceId: task.workspaceId,
  occurrenceId: task.occurrenceId,
  due: task.due,
  completedBy: 'owner',
  completedAt: '2026-12-04T09:00:00.000Z',
  checkedSteps: [0],
};

function shownFrom(
  saved: Task,
  completions: readonly TaskCompletion[],
  queue: readonly (readonly [QueuedTaskCommand, Answer?])[],
) {
  const { tasks } = applyPendingTasks(
    [saved],
    completions,
    queue.map(([command, accepted], index) => ({
      sequence: index + 1,
      digest: '',
      refusal: null,
      conflicts: [],
      mutationId: command.body.mutationId,
      command,
      ...(accepted && { accepted }),
    })),
    'owner',
    'workspace',
    'owner',
    () => 'UTC',
    Date.parse('2026-12-04T10:00:00Z'),
  );
  return tasks[0]?.description;
}

await test('a reopen of a saved completion checks no step before the answer', () => {
  const longer = '- [ ] Zero\n- [ ] Kitchen\n- [ ] Hall';
  assert.equal(
    shownFrom(
      { ...next, description: longer, revision: 3 },
      [completion],
      [[reopen]],
    ),
    longer,
  );
  assert.equal(shownFrom(next, [completion], [[reopen]]), cleared);
});

await test('a reopen puts the checks back after the answer to a completion', () => {
  const answered: Answer = {
    kind: 'completed',
    task: next,
    completion,
  };
  assert.equal(
    shownFrom(task, [], [[complete, answered], [reopen]]),
    task.description,
  );
  const longer = '- [ ] Zero\n- [ ] Kitchen\n- [ ] Hall';
  const edited: Task = { ...next, description: longer, revision: 3 };
  assert.equal(
    shownFrom(edited, [completion], [[complete, answered], [reopen]]),
    longer,
  );
  assert.equal(
    shownFrom(
      task,
      [],
      [
        [complete, answered],
        [describe(longer), { kind: 'applied', task: edited, conflicts: [] }],
        [reopen],
      ],
    ),
    longer,
  );
});
