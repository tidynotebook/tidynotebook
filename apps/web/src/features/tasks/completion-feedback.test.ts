import assert from 'node:assert/strict';
import test from 'node:test';
import type { Task } from '@tidynotebook/core';
import type { TaskQueueEntry } from '@tidynotebook/sync';
import {
  completionPauseMs,
  createCompletionFeedback,
  taskKey,
  tasksDuringCompletion,
} from './completion-feedback.ts';
import { rowsForList } from './lists.ts';
import { applyPendingTasks } from './pending-commands.ts';

const original: Task = {
  id: 'task',
  title: 'Send the drawings',
  description: 'Include the floor plan',
  workspaceId: 'workspace',
  position: 'b',
  occurrenceId: '4a39f077-7946-4cf4-a19b-42b76605a729',
  revision: 1,
  state: 'open',
  assigneeId: 'assignee',
  createdBy: 'owner',
  createdByGrant: null,
  due: { date: '2026-12-04', time: '09:00' },
  repeat: null,
  priority: 1,
  reminders: [{ id: 'reminder', kind: 'relative', minutes: 30 }],
  source: null,
  trashedAt: null,
  trashToken: null,
};

function completion(task: Task) {
  return {
    task,
    completionId: `done-${task.id}`,
    mutationId: `complete-${task.id}`,
    save: () => Promise.resolve(true),
    reopen: () => Promise.resolve(true),
    onExit() {},
  };
}

function byTask(...tasks: Task[]) {
  return new Map(tasks.map((task) => [taskKey(task), task]));
}

await test('saving begins at once and each checked row has its own pause and exit', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const feedback = createCompletionFeedback(
    () => {},
    () => false,
  );
  const saved = Promise.withResolvers<boolean>();
  let started = false;
  let exits = 0;
  const first = feedback.start({
    ...completion(original),
    save() {
      started = true;
      return saved.promise;
    },
    onExit: () => exits++,
  });
  assert.ok(started);
  assert.equal(feedback.attempts.get(taskKey(original))?.phase, 'checked');
  const pendingNotice = feedback.notice;
  assert.equal(pendingNotice, undefined);
  const stored: Task = { ...original, state: 'completed', revision: 2 };
  assert.deepEqual(tasksDuringCompletion(byTask(stored), feedback.attempts), [
    original,
  ]);
  t.mock.timers.tick(100);
  const other = { ...original, id: 'other', title: 'Check the drawing scale' };
  await feedback.start(completion(other));
  saved.resolve(true);
  await first;
  assert.equal(feedback.notice?.task, other);
  t.mock.timers.tick(completionPauseMs - 101);
  assert.equal(exits, 0);
  t.mock.timers.tick(1);
  assert.equal(exits, 1);
  assert.equal(feedback.attempts.get(taskKey(original))?.phase, 'leaving');
  assert.equal(feedback.attempts.get(taskKey(other))?.phase, 'checked');
  t.mock.timers.tick(200);
  assert.equal(feedback.attempts.get(taskKey(original))?.phase, 'hidden');
  assert.deepEqual(
    tasksDuringCompletion(byTask(original), feedback.attempts),
    [],
  );
  feedback.observe(byTask(stored), () => undefined);
  assert.ok(!feedback.attempts.has(taskKey(original)));
  feedback.clear();
});

await test('reduced motion keeps the pause and Undo restores a row without an entrance animation', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const feedback = createCompletionFeedback(
    () => {},
    () => true,
  );
  await feedback.start(completion(original));
  const attempt = feedback.notice;
  assert.ok(attempt);
  t.mock.timers.tick(completionPauseMs - 1);
  assert.equal(attempt.phase, 'checked');
  t.mock.timers.tick(1);
  assert.equal(attempt.phase, 'hidden');
  assert.ok(await feedback.undo(attempt, 'undo'));
  assert.equal(feedback.notice, undefined);
  assert.equal(attempt.phase, 'restoring');
  assert.equal(attempt.animateReturn, false);
  feedback.clear();
});

await test('a task reopened in another tab stays visible after the pause', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const feedback = createCompletionFeedback(
    () => {},
    () => false,
  );
  await feedback.start(completion(original));
  const reopened = { ...original, revision: 3 };
  t.mock.timers.tick(completionPauseMs);
  t.mock.timers.tick(200);
  feedback.observe(byTask(reopened), () => undefined);
  assert.deepEqual(tasksDuringCompletion(byTask(reopened), feedback.attempts), [
    reopened,
  ]);
  assert.equal(feedback.notice, undefined);
});

await test('leaving Tasks clears the timers and keeps a completion save in progress', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const saved = Promise.withResolvers<boolean>();
  const refresh = t.mock.fn();
  const onExit = t.mock.fn();
  const feedback = createCompletionFeedback(refresh, () => false);
  const marking = feedback.start({
    ...completion(original),
    save: () => saved.promise,
    onExit,
  });
  feedback.clear();
  t.mock.timers.tick(completionPauseMs);
  saved.resolve(true);
  assert.ok(await marking);
  assert.equal(onExit.mock.callCount(), 0);
  assert.equal(refresh.mock.callCount(), 1);
  assert.equal(feedback.attempts.size, 0);
  assert.equal(feedback.notice, undefined);
});

await test('a second click queues Undo after the pending offline completion and restores the exact occurrence', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const task: Task = {
    ...original,
    repeat: {
      pattern: { frequency: 'daily' },
      interval: 1,
      anchor: '2026-12-04',
    },
  };
  const earlier = { ...original, id: 'earlier', position: 'a' };
  const later = { ...original, id: 'later', position: 'c' };
  const tasks = [earlier, task, later];
  const queue: TaskQueueEntry[] = [];
  function enqueue(command: TaskQueueEntry['command']) {
    queue.push({
      sequence: queue.length + 1,
      digest: '',
      refusal: null,
      conflicts: [],
      mutationId: command.body.mutationId,
      command,
    });
  }
  const saved = Promise.withResolvers<boolean>();
  const body = {
    completionId: 'done-task',
    seenRevision: 1,
    deviceId: 'device',
  };
  const feedback = createCompletionFeedback(
    () => {},
    () => false,
  );
  const marking = feedback.start({
    ...completion(task),
    async save() {
      await saved.promise;
      enqueue({
        operation: 'completeTask',
        taskId: task.id,
        body: {
          ...body,
          mutationId: 'complete-task',
          occurrenceId: task.occurrenceId,
        },
      });
      return true;
    },
    reopen(mutationId) {
      enqueue({
        operation: 'reopenTask',
        taskId: task.id,
        body: { ...body, mutationId },
      });
      return Promise.resolve(true);
    },
  });
  const attempt = feedback.attempts.get(taskKey(task));
  assert.ok(attempt);
  const restoring = feedback.undo(attempt, 'undo');
  assert.equal(attempt.phase, 'restoring');
  assert.equal(await feedback.undo(attempt, 'duplicate'), false);
  assert.equal(queue.length, 0);
  saved.resolve(true);
  await marking;
  assert.ok(await restoring);
  assert.deepEqual(
    queue.map(({ command }) => command.operation),
    ['completeTask', 'reopenTask'],
  );
  const instant = Date.parse('2026-12-04T10:00:00Z');
  const zoneOf = () => 'UTC';
  const project = () =>
    applyPendingTasks(
      tasks,
      [],
      queue,
      'owner',
      'workspace',
      'owner',
      zoneOf,
      instant,
    );
  const projection = project();
  assert.deepEqual(projection.completions, []);
  assert.deepEqual(projection.tasks, [
    earlier,
    { ...task, revision: 3, counted: ['complete-task', 'undo'] },
    later,
  ]);
  const position = (items: readonly Task[]) =>
    rowsForList('today', items, [], 'owner', instant, zoneOf).map(
      ({ task }) => task.id,
    );
  assert.deepEqual(position(projection.tasks), position(tasks));
  feedback.observe(byTask(...projection.tasks), () => undefined);
  assert.equal(feedback.attempts.size, 0);

  queue.pop();
  const next = project().tasks.find(({ id }) => id === task.id);
  assert.equal(next?.due?.date, '2026-12-05');
  assert.ok(next);
  const nextBody = {
    ...body,
    completionId: 'done-next',
    seenRevision: next.revision,
  };
  enqueue({
    operation: 'completeTask',
    taskId: task.id,
    body: { ...nextBody, mutationId: 'next', occurrenceId: next.occurrenceId },
  });
  enqueue({
    operation: 'reopenTask',
    taskId: task.id,
    body: { ...nextBody, mutationId: 'undo-next' },
  });
  const restoredNext = project();
  assert.deepEqual(
    restoredNext.completions.map(({ id }) => id),
    [body.completionId],
  );
  assert.deepEqual(
    restoredNext.tasks.find(({ id }) => id === task.id),
    {
      ...next,
      revision: next.revision + 2,
      counted: ['complete-task', 'next', 'undo-next'],
    },
  );

  queue.splice(1);
  const due = { date: '2026-12-08', time: '10:00' };
  const editedOccurrenceId = 'de69c6f5-31a7-4b6c-979b-c41e2ccb65bf';
  enqueue({
    operation: 'updateTask',
    taskId: task.id,
    body: {
      deviceId: body.deviceId,
      mutationId: editedOccurrenceId,
      seenRevision: next.revision,
      command: { kind: 'edit', fields: { due, title: 'Saved offline' } },
    },
  });
  enqueue({
    operation: 'reopenTask',
    taskId: task.id,
    body: { ...body, mutationId: 'reopen-after-edit' },
  });
  const restoredEdit = project();
  assert.deepEqual(restoredEdit.completions, []);
  const edited = restoredEdit.tasks.find(({ id }) => id === task.id);
  assert.deepEqual(edited?.due, due);
  assert.equal(edited?.occurrenceId, editedOccurrenceId);
  assert.equal(edited?.title, 'Saved offline');

  queue.splice(1);
  const legacyEdits = [{ repeat: null }, { due }, { due: next.due }];
  for (const [offset, fields] of legacyEdits.entries()) {
    enqueue({
      operation: 'updateTask',
      taskId: task.id,
      body: {
        deviceId: body.deviceId,
        mutationId: `legacy-edit-${offset}`,
        seenRevision: next.revision + offset,
        command: { kind: 'edit', fields },
      },
    });
  }
  enqueue({
    operation: 'reopenTask',
    taskId: task.id,
    body: { ...body, mutationId: 'reopen-after-legacy-edit' },
  });
  const reopenedLegacy = project().tasks.find(({ id }) => id === task.id);
  assert.deepEqual(reopenedLegacy?.due, next.due);
  assert.equal(reopenedLegacy?.occurrenceId, next.occurrenceId);
});
