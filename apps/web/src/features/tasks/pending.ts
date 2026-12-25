import type { TaskQueueEntry } from '@tidynotebook/sync';
import type { Task } from '@tidynotebook/core';
import type { applyPendingTasks } from './pending-commands.ts';

/**
 * A task as the screen shows it. Its revision is the last one that the device
 * read, plus one for each change in `counted`: the mutation IDs of the changes
 * that waited for the server at that time.
 */
export type ShownTask = Task & {
  readonly counted?: readonly string[];
  /** The description before the first waiting change of it. */
  readonly startDescription?: string;
};

export function unappliedTaskChecks(queue: readonly TaskQueueEntry[]) {
  const byTask = new Map<string, Set<string>>();
  for (const { command, refusal, accepted, mutationId } of queue) {
    if (
      (command.operation !== 'completeTask' &&
        command.operation !== 'reopenTask') ||
      (refusal === null &&
        !(accepted && 'kind' in accepted && accepted.kind === 'unchanged'))
    )
      continue;
    const ids = byTask.get(command.taskId) ?? new Set<string>();
    ids.add(mutationId);
    byTask.set(command.taskId, ids);
  }
  return byTask;
}

export async function tasksWithPending(
  ...args: Parameters<typeof applyPendingTasks>
) {
  const [tasks, completions, queue] = args;
  if (!queue.some((entry) => entry.refusal === null))
    return { tasks, completions };
  return (await import('./pending-commands.ts')).applyPendingTasks(...args);
}
