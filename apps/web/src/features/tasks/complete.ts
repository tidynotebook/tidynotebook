import type { Task } from '@tidynotebook/core';
import type { QueuedTaskCommand } from '@tidynotebook/sync';
import type { TaskCompletionContext } from '../../lib/task-completion-selection.ts';
import type { groupTaskRows } from './lists.ts';

export async function completeTaskFromList(
  task: Task,
  completionId: string,
  ids: { mutationId: string; deviceId: string },
  enqueue: (
    workspaceId: string,
    command: QueuedTaskCommand,
  ) => Promise<unknown>,
  selection: {
    selected: Task | null | undefined;
    groups: ReturnType<typeof groupTaskRows>;
    context: TaskCompletionContext;
  },
) {
  const body = { ...ids, seenRevision: task.revision, completionId };
  const { context, groups, selected } = selection;
  if (selected?.id === task.id && selected.workspaceId === task.workspaceId) {
    if ((await context.flush?.()) === false) return false;
    context.intent = {
      task,
      before: groups.flatMap(([, items]) => items.map(({ task }) => task)),
      completionIds: [...(context.intent?.completionIds ?? []), completionId],
    };
  }
  await enqueue(task.workspaceId, {
    operation: 'completeTask',
    taskId: task.id,
    body: { ...body, occurrenceId: task.occurrenceId },
  });
  return true;
}
