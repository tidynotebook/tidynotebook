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

function commandsOf(role: Role) {
  const queue: {
    workspaceId: string;
    command: QueuedTaskCommand;
    follows: string | undefined;
  }[] = [];
  const commands = createTaskCommands({
    deviceId: 'device',
    roles: new Map([['workspace', role]]),
    enqueue: async (workspaceId, command, follows) => {
      queue.push({ workspaceId, command, follows });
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

await test('a restore follows the move to Trash that it takes back', async () => {
  const { commands, queue } = commandsOf('editor');
  await commands.trash(task, 'moved-to-trash');
  await commands.restore(task, 'moved-to-trash');
  assert.deepEqual(
    queue.map(({ command, follows }) => [command.operation, follows]),
    [
      ['trashTask', undefined],
      ['restoreTask', 'moved-to-trash'],
    ],
  );
  assert.equal(queue[0]?.command.body.mutationId, 'moved-to-trash');
});
