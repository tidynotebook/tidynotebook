import { generateUUID, type Role } from '@tidynotebook/core';
import type {
  LocalStore,
  QueuedTaskCommand,
  TaskQueueEntry,
} from '@tidynotebook/sync';
import { currentTasks } from '../tasks/current-tasks.ts';

/**
 * The command that "Apply again" sends. A command that the server failed to
 * process keeps its identity, because the server can hold it already. Any
 * other one goes last, so it names the revision after every waiting change.
 */
export async function commandAgain(
  store: Pick<LocalStore, 'tasks'>,
  accountId: string,
  workspaceId: string,
  role: Role,
  entry: TaskQueueEntry,
): Promise<QueuedTaskCommand> {
  const copy = structuredClone(entry.command);
  if (entry.failed !== undefined) return copy;
  copy.body.mutationId = generateUUID();
  if ('taskId' in copy) {
    const tasks = await currentTasks({
      store,
      accountId,
      workspaceId,
      role,
      zoneOf: () => 'UTC',
    });
    const current = tasks.find((task) => task.id === copy.taskId);
    if (current) copy.body.seenRevision = current.revision;
  }
  return copy;
}
