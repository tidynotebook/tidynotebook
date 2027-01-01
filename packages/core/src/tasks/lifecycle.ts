import { actionsForRole, type Role } from '../identity/actor.ts';
import {
  rebindAbsoluteReminders,
  type Task,
  type TaskCompletion,
} from './model.ts';
import { followingOccurrenceId } from './occurrence.ts';
import { checkSteps, hasSteps, uncheckSteps } from './steps.ts';

export * from './completion-events.ts';
export { hasSteps, stepLine } from './steps.ts';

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

/**
 * The description with the checks that the completion removed. A step that is
 * checked now belongs to the new occurrence, so then nothing comes back.
 */
function descriptionBefore(
  { description }: Task,
  { checkedSteps }: TaskCompletion,
) {
  return checkedSteps && !uncheckSteps(description).checked.length
    ? checkSteps(description, checkedSteps)
    : description;
}

export function reopenTask(
  task: Task,
  latest: TaskCompletion | null,
  completionId: string,
  role: Role,
  /** What an edit after the completion changed. */
  edited: { readonly due?: boolean; readonly description?: boolean } = {},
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
    !edited.due && completionAdvancedDeadline(task, latest)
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
      description: edited.description
        ? task.description
        : descriptionBefore(task, latest),
      state: 'open',
      revision: task.revision + 1,
    },
  };
}

/**
 * The fields that a completion or a reopen changed. The server compares a late
 * edit with them.
 */
export function completionFields(before: Task, after: Task): readonly string[] {
  const moved = after.reminders.some(
    (reminder, index) => reminder !== before.reminders[index],
  );
  // A check that was made for the other date must not reach this one, also when
  // no step had a check.
  const isDescriptionChanged =
    before.description !== after.description ||
    (before.occurrenceId !== after.occurrenceId &&
      hasSteps(before.description));
  return [
    'state',
    'occurrenceId',
    ...(moved ? ['reminders'] : []),
    ...(JSON.stringify(before.due) === JSON.stringify(after.due)
      ? []
      : ['due']),
    ...(isDescriptionChanged ? ['description'] : []),
  ];
}
