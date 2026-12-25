import { generateUUID, type Role, type Task } from '@tidynotebook/core';
import type {
  LocalStore,
  QueuedTaskCommand,
  TaskQueueEntry,
} from '@tidynotebook/sync';
import { currentTasks } from '../tasks/current-tasks.ts';
import { mergeLines } from './merge-lines.ts';

/**
 * Puts the changed lines of the description in the newest one. Answers the
 * line that the change does not fit any more, and then changes nothing.
 */
function rebase(command: QueuedTaskCommand, { description }: Task) {
  if (command.operation !== 'updateTask' || command.before === undefined)
    return undefined;
  const change = command.body.command;
  if (change.kind !== 'edit' || change.fields.description === undefined)
    return undefined;
  const merged = mergeLines(
    command.before,
    change.fields.description,
    description,
  );
  if ('lost' in merged) return merged.lost;
  change.fields.description = merged.text;
  command.before = description;
  return undefined;
}

/**
 * Sends a refused task change again. A change that the server failed to
 * process keeps its identity, because the server can hold it already. Any
 * other one goes last, so it names the revision after every waiting change.
 * Answers what the person must know when the change does not fit any more.
 */
export async function applyTaskAgain(
  store: Pick<LocalStore, 'tasks'>,
  accountId: string,
  workspaceId: string,
  role: Role | undefined,
  { mutationId, command, failed }: TaskQueueEntry,
): Promise<{ readonly mutationId: string; readonly message?: string }> {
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
      if (current) {
        const lost = rebase(copy, current);
        if (lost !== undefined)
          return {
            mutationId,
            message: `This line changed or is gone, so nothing was applied: "${lost.trim()}". Open the task to change it.`,
          };
        copy.body.seenRevision = current.revision;
      }
    }
  }
  await store.tasks.resolve(accountId, workspaceId, mutationId, copy);
  return { mutationId: copy.body.mutationId };
}
