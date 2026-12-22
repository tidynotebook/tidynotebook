import assert from 'node:assert/strict';
import test from 'node:test';
import type { Role, Task } from '@tidynotebook/core';
import type { QueuedTaskCommand } from '@tidynotebook/sync';
import { createTaskCommands } from './task-commands.ts';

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

function commandsOf(role: Role, failFor?: string) {
  const queue: { workspaceId: string; command: QueuedTaskCommand }[] = [];
  const commands = createTaskCommands({
    deviceId: 'device',
    roles: new Map([['workspace', role]]),
    zoneOf: () => 'UTC',
    enqueue: async (workspaceId, command) => {
      if ('taskId' in command && command.taskId === failFor)
        throw new Error('The disk is full.');
      queue.push({ workspaceId, command });
    },
  });
  return { commands, queue };
}

await test('a viewer and an unknown workspace write nothing', async () => {
  const { commands, queue } = commandsOf('viewer');
  await assert.rejects(commands.trash(task));
  const editor = commandsOf('editor');
  await assert.rejects(
    editor.commands.trash({ ...task, workspaceId: 'left-workspace' }),
  );
  assert.deepEqual([...queue, ...editor.queue], []);
  assert.equal(commands.readOnly(task), true);
  assert.equal(editor.commands.readOnly(task), false);
});

await test('move to today counts only the saved tasks that are due today', async (t) => {
  t.mock.timers.enable({
    apis: ['Date'],
    now: Date.parse('2026-12-03T10:00:00Z'),
  });
  const { commands, queue } = commandsOf('owner', 'not-saved');
  const result = await commands.moveToToday([
    task,
    { ...task, id: 'time-passed', due: { date: '2026-12-01', time: '09:00' } },
    { ...task, id: 'already-today', due: { date: '2026-12-03' } },
    { ...task, id: 'no-deadline', due: null },
    { ...task, id: 'not-saved' },
  ]);
  assert.deepEqual(result, { moved: 1, failed: true });
  assert.deepEqual(
    queue.map(({ command }) =>
      command.operation === 'updateTask' && command.body.command.kind === 'edit'
        ? [command.taskId, command.body.command.fields.due]
        : null,
    ),
    [
      ['task', { date: '2026-12-03' }],
      ['time-passed', { date: '2026-12-03', time: '09:00' }],
    ],
  );
});
