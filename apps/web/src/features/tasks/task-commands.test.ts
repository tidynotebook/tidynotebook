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
  const queue: { workspaceId: string; command: QueuedTaskCommand }[] = [];
  const commands = createTaskCommands({
    deviceId: 'device',
    roles: new Map([['workspace', role]]),
    enqueue: async (workspaceId, command) => {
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

await test('a restore names the revision that the trash gave', async () => {
  const { commands, queue } = commandsOf('editor');
  await commands.restore(task, 4);
  const command = queue[0]?.command;
  assert.equal(command?.operation, 'restoreTask');
  assert.equal(
    command?.operation === 'restoreTask' && command.body.seenRevision,
    4,
  );
});
