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
  if (next && task.due)
    return {
      kind: 'completed',
      completion,
      task: {
        ...task,
        revision: task.revision + 1,
        due: { ...task.due, date: next },
        occurrenceId: followingOccurrenceId(task.occurrenceId, next),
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
  // The generated occurrence identifies the deadline set by this completion.
  // A deadline edit can keep that ID after the repeat rule was removed.
  const restoreSchedule =
    task.due !== null &&
    latest.due !== null &&
    task.due.time === latest.due.time &&
    task.occurrenceId !== task.deadlineEditedOccurrenceId &&
    task.occurrenceId ===
      followingOccurrenceId(latest.occurrenceId, task.due.date);
  const schedule = restoreSchedule
    ? {
        occurrenceId: latest.occurrenceId,
        due: latest.due,
        reminders: task.reminders.map((reminder) =>
          reminder.kind === 'absolute' &&
          !reminder.spent &&
          reminder.occurrenceId === task.occurrenceId
            ? { ...reminder, occurrenceId: latest.occurrenceId }
            : reminder,
        ),
      }
    : {};
  return {
    kind: 'reopened',
    completionId,
    task: {
      ...task,
      ...schedule,
      state: 'open',
      revision: task.revision + 1,
    },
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
