import { actionsForRole, type Role } from '../identity/actor.ts';
import {
  rebindAbsoluteReminders,
  type Task,
  type TaskCompletion,
} from './model.ts';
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

export function completionAdvancedDeadline(
  task: Task,
  completion: TaskCompletion,
): boolean {
  return (
    task.due !== null &&
    completion.due !== null &&
    task.due.time === completion.due.time &&
    task.occurrenceId ===
      followingOccurrenceId(completion.occurrenceId, task.due.date)
  );
}

export function reopenTask(
  task: Task,
  latest: TaskCompletion | null,
  completionId: string,
  role: Role,
  deadlineEdited = false,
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
  const schedule =
    !deadlineEdited && completionAdvancedDeadline(task, latest)
      ? {
          occurrenceId: latest.occurrenceId,
          due: latest.due,
          reminders: rebindAbsoluteReminders(
            task.reminders,
            task.occurrenceId,
            latest.occurrenceId,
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
