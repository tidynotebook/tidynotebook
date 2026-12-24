/**
 * The digest of one queued task command.
 *
 * The store names it when it queues a command. It has a module of its own, so
 * the store does not load the sender of the commands.
 */
import { requestDigest } from '@tidynotebook/core';
import type { QueuedTaskCommand } from './task-queue.ts';

export function taskCommandDigest(
  workspaceId: string,
  command: QueuedTaskCommand,
) {
  const path =
    command.operation === 'emptyTaskTrash'
      ? { workspaceId }
      : {
          workspaceId,
          taskId:
            command.operation === 'createTask'
              ? command.body.id
              : command.taskId,
        };
  return requestDigest(command.operation, path, command.body);
}
