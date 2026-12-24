import assert from 'node:assert/strict';
import test from 'node:test';
import { applyTaskCommand, type Task } from '@tidynotebook/core';
import type { UpdateTaskInput } from '@tidynotebook/api-client';
import {
  dueToday,
  editsToToday,
  saveEdits,
  undoEdits,
  type TaskEdit,
} from './task-edits.ts';

const task: Task = {
  id: 'task',
  title: 'Send the drawings',
  description: '',
  workspaceId: 'workspace',
  position: 'b',
  occurrenceId: '4a39f077-7946-4cf4-a19b-42b76605a729',
  revision: 3,
  state: 'open',
  assigneeId: null,
  createdBy: 'owner',
  createdByGrant: null,
  due: { date: '2026-12-01' },
  repeat: null,
  priority: 4,
  reminders: [],
  source: null,
  trashedAt: null,
  trashToken: null,
};
const instant = Date.parse('2026-12-03T10:00:00Z');
const utc = () => 'UTC';

/** A list that applies each saved change with the rule of the server. */
function deviceOf(tasks: readonly Task[], failFor?: string) {
  const newest = new Map(
    tasks.map((item) => [item.workspaceId + item.id, item]),
  );
  const revisions: number[] = [];
  const commands = {
    readOnly: (item: Task) => item.workspaceId === 'shared',
    async update(
      item: Task,
      command: UpdateTaskInput['command'],
      seenRevision = item.revision,
    ) {
      if (item.id === failFor) throw new Error('The disk is full.');
      assert.equal(command.kind, 'edit');
      if (command.kind !== 'edit') throw new Error('Not an edit.');
      revisions.push(seenRevision);
      const key = item.workspaceId + item.id;
      const outcome = applyTaskCommand(
        newest.get(key) ?? item,
        { ...command, seenRevision },
        {
          role: 'owner',
          at: '',
          automaticId: null,
          member: () => true,
          fieldRevisions: {},
        },
      );
      if (outcome.kind !== 'applied') throw new Error(outcome.kind);
      newest.set(key, outcome.task);
      return 'owner' as const;
    },
  };
  return { commands, newest, revisions };
}

await test('an undo gives back the deadline, the priority and the occurrence', async () => {
  const repeating: Task = {
    ...task,
    due: { date: '2026-12-01', time: '09:00' },
    repeat: {
      pattern: { frequency: 'daily' },
      anchor: '2026-12-01',
      interval: 7,
    },
    reminders: [
      {
        kind: 'absolute',
        id: 'reminder',
        occurrenceId: task.occurrenceId,
        date: '2026-12-01',
        time: '08:00',
        spent: false,
      },
    ],
  };
  const { commands, newest, revisions } = deviceOf([repeating]);
  const edits: TaskEdit[] = [
    {
      task: repeating,
      fields: { due: { date: '2026-12-04', time: '09:00' }, priority: 1 },
    },
  ];
  const { saved, failed } = await saveEdits(commands, edits);
  assert.equal(failed, false);
  const moved = newest.get('workspacetask');
  assert.deepEqual(moved?.due, { date: '2026-12-04', time: '09:00' });
  assert.notEqual(moved?.occurrenceId, task.occurrenceId);
  assert.deepEqual(await undoEdits(commands, saved, newest), {
    undone: 1,
    failed: false,
  });
  assert.deepEqual(newest.get('workspacetask'), { ...repeating, revision: 5 });
  assert.deepEqual(revisions, [3, 4]);
});

await test('an undo puts a removed date back', async () => {
  const { commands, newest } = deviceOf([task]);
  const { saved } = await saveEdits(commands, [
    { task, fields: { due: null } },
  ]);
  assert.equal(newest.get('workspacetask')?.due, null);
  await undoEdits(commands, saved, newest);
  assert.deepEqual(newest.get('workspacetask')?.due, task.due);
});

await test('an undo leaves a task that changed again', async () => {
  const changes: Partial<Task>[] = [
    { due: { date: '2026-12-24' } },
    { state: 'completed' },
    { trashedAt: '2026-12-03T10:00:00Z' },
  ];
  for (const change of changes) {
    const { commands, newest } = deviceOf([task]);
    const { saved } = await saveEdits(commands, [
      { task, fields: { due: { date: '2026-12-04' } } },
    ]);
    const current = newest.get('workspacetask');
    assert.ok(current);
    const again = { ...current, revision: current.revision + 1, ...change };
    newest.set('workspacetask', again);
    assert.deepEqual(await undoEdits(commands, saved, newest), {
      undone: 0,
      failed: false,
    });
    assert.equal(newest.get('workspacetask'), again);
  }
});

await test('a change of another field does not stop an undo', async () => {
  const { commands, newest } = deviceOf([task]);
  const { saved } = await saveEdits(commands, [
    { task, fields: { priority: 1 } },
  ]);
  const current = newest.get('workspacetask');
  assert.ok(current);
  newest.set('workspacetask', {
    ...current,
    revision: 9,
    title: 'Send all drawings',
  });
  assert.equal((await undoEdits(commands, saved, newest)).undone, 1);
  assert.equal(newest.get('workspacetask')?.priority, 4);
  assert.equal(newest.get('workspacetask')?.title, 'Send all drawings');
});

await test('a move to today skips what it cannot move and counts what is due today', async () => {
  const tasks: Task[] = [
    task,
    { ...task, id: 'time-passed', due: { date: '2026-12-01', time: '09:00' } },
    { ...task, id: 'already-today', due: { date: '2026-12-03' } },
    { ...task, id: 'no-deadline', due: null },
    { ...task, id: 'reader', workspaceId: 'shared' },
    { ...task, id: 'not-saved' },
  ];
  const { commands, newest } = deviceOf(tasks, 'not-saved');
  const edits = editsToToday(commands, tasks, instant, utc);
  assert.deepEqual(
    edits.map(({ task: { id } }) => id),
    ['task', 'time-passed', 'not-saved'],
  );
  const { saved, failed } = await saveEdits(commands, edits);
  assert.equal(failed, true);
  assert.equal(saved.length, 2);
  assert.equal(dueToday(saved, instant, utc), 1);
  assert.deepEqual(newest.get('workspacetime-passed')?.due, {
    date: '2026-12-03',
    time: '09:00',
  });
});

await test('a failed undo is not hidden', async () => {
  const { commands, newest } = deviceOf([task], 'task');
  assert.deepEqual(
    await undoEdits(commands, [{ task, fields: { due: null } }], newest),
    { undone: 0, failed: true },
  );
});
