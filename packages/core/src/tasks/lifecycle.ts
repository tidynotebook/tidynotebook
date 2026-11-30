import { actionsForRole, type Role } from '../identity/actor.ts';
import type { Task, TaskCompletion } from './model.ts';
import { nextOccurrence } from './repeat.ts';
import { followingOccurrenceId } from './occurrence.ts';

export type CompletionChange =
  | { readonly kind: 'unchanged' }
  | {
      readonly kind: 'refused';
      readonly reason: 'permission' | 'trashed' | 'later_completion';
    }
  | {
      readonly kind: 'completed';
      readonly task: Task;
      readonly completion: TaskCompletion;
    }
  | {
      readonly kind: 'reopened';
      readonly task: Task;
      readonly completionId: string;
    };

export async function completeTask(
  task: Task,
  input: {
    readonly occurrenceId: string;
    readonly completionId: string;
    readonly accountId: string;
    readonly role: Role;
    readonly at: string;
    readonly today: string;
  },
): Promise<CompletionChange> {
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
  if (next && task.due)
    return {
      kind: 'completed',
      completion,
      task: {
        ...task,
        revision: task.revision + 1,
        due: { ...task.due, date: next },
        occurrenceId: await followingOccurrenceId(task.occurrenceId, next),
      },
    };
  return {
    kind: 'completed',
    completion,
    task: { ...task, revision: task.revision + 1, state: 'completed' },
  };
}

export function reopenTask(
  task: Task,
  latest: TaskCompletion | null,
  completionId: string,
  role: Role,
): CompletionChange {
  if (!actionsForRole(role).includes('write'))
    return { kind: 'refused', reason: 'permission' };
  if (task.trashedAt) return { kind: 'refused', reason: 'trashed' };
  if (
    !latest ||
    latest.id !== completionId ||
    latest.taskId !== task.id ||
    latest.workspaceId !== task.workspaceId
  )
    return { kind: 'refused', reason: 'later_completion' };
  return {
    kind: 'reopened',
    completionId,
    task: {
      ...task,
      state: 'open',
      revision: task.revision + 1,
      occurrenceId: latest.occurrenceId,
      due: latest.due,
    },
  };
}

export function observedTrashMatches(
  task: Task,
  seen: { readonly taskId: string; readonly trashToken: string },
): boolean {
  return (
    task.trashedAt !== null &&
    task.id === seen.taskId &&
    task.trashToken === seen.trashToken
  );
}
