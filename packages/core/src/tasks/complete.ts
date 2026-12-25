import { actionsForRole, type Role } from '../identity/actor.ts';
import type { Task, TaskCompletion } from './model.ts';
import { nextOccurrence } from './repeat.ts';
import { followingOccurrenceId } from './occurrence.ts';
import type { CompletionChange } from './lifecycle.ts';
import { uncheckSteps } from './steps.ts';

export function completeTask(
  task: Task,
  input: {
    readonly occurrenceId: string;
    readonly completionId: string;
    readonly accountId: string;
    readonly role: Role;
    readonly at: string;
    readonly today: string;
  },
): CompletionChange {
  if (!actionsForRole(input.role).includes('write'))
    return { kind: 'refused', reason: 'permission' };
  if (task.trashedAt) return { kind: 'refused', reason: 'trashed' };
  if (task.state === 'completed' || input.occurrenceId !== task.occurrenceId)
    return { kind: 'unchanged' };
  const completion: TaskCompletion = {
    id: input.completionId,
    workspaceId: task.workspaceId,
    taskId: task.id,
    occurrenceId: task.occurrenceId,
    completedBy: input.accountId,
    completedAt: input.at,
    due: task.due,
  };
  const next =
    task.repeat &&
    task.due &&
    nextOccurrence(task.repeat, task.due.date, input.today);
  if (next && task.due) {
    const { description, checked } = uncheckSteps(task.description);
    return {
      kind: 'completed',
      completion: checked.length
        ? { ...completion, checkedSteps: checked }
        : completion,
      task: {
        ...task,
        description,
        revision: task.revision + 1,
        due: { ...task.due, date: next },
        occurrenceId: followingOccurrenceId(task.occurrenceId, next),
      },
    };
  }
  return {
    kind: 'completed',
    completion,
    task: { ...task, revision: task.revision + 1, state: 'completed' },
  };
}

export type ObservedTaskTrash = {
  readonly taskId: string;
  readonly trashToken: string;
};

export function emptyTaskTrash(
  workspaceId: string,
  role: Role,
  tasks: readonly Task[],
  observed: readonly ObservedTaskTrash[],
) {
  if (!actionsForRole(role).includes('purge'))
    return { kind: 'refused', reason: 'permission' } as const;
  const current = new Map(
    tasks
      .filter(
        (task) => task.workspaceId === workspaceId && task.trashedAt !== null,
      )
      .map((task) => [task.id, task.trashToken]),
  );
  const taskIds: string[] = [];
  for (const { taskId, trashToken } of observed) {
    if (current.get(taskId) !== trashToken) continue;
    taskIds.push(taskId);
    current.delete(taskId);
  }
  return { kind: 'purged', taskIds } as const;
}
