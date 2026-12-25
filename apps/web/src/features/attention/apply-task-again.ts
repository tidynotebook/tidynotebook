import { generateUUID, type Role } from '@tidynotebook/core';
import type {
  LocalStore,
  QueuedTaskCommand,
  TaskQueueEntry,
} from '@tidynotebook/sync';
import { currentTasks } from '../tasks/current-tasks.ts';

/**
 * Sends a refused task change again. A change that the server failed to
 * process keeps its identity, because the server can hold it already. Any
 * other one goes last, so it names the revision after every waiting change.
 */
export async function applyTaskAgain(
  store: Pick<LocalStore, 'tasks'>,
  accountId: string,
  workspaceId: string,
  role: Role | undefined,
  { mutationId, command, failed }: TaskQueueEntry,
): Promise<string> {
  const copy: QueuedTaskCommand = structuredClone(command);
  if (failed === undefined) {
    copy.body.mutationId = generateUUID();
    if ('taskId' in copy) {
      const tasks = await currentTasks({
        store,
        accountId,
        workspaceId,
        role: role ?? 'viewer',
        zoneOf: () => 'UTC',
      });
      const current = tasks.find((task) => task.id === copy.taskId);
      if (current) copy.body.seenRevision = current.revision;
    }
  }
  await store.tasks.resolve(accountId, workspaceId, mutationId, copy);
  return copy.body.mutationId;
}
