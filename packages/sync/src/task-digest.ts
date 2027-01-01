/**
 * The digest of one queued task command, and the revision that it names.
 *
 * The store sets both when it queues a command. They have a module of their
 * own, so the store does not load the sender of the commands.
 */
import { requestDigest } from '@tidynotebook/core';
import type { QueuedTaskCommand, TaskQueueEntry } from './task-queue.ts';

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

/** The revision that an edit names, or nothing for a command that edits none. */
export function lowestSeen({
  seen = {},
}: Pick<TaskQueueEntry, 'seen'>): number | undefined {
  const revisions = Object.values(seen).filter((one) => one !== undefined);
  return revisions.length === 0 ? undefined : Math.min(...revisions);
}
