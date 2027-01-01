import { resolveTaskTime, floatingTimeAt, type TaskDue } from './time.ts';
import type { RepeatRule } from './repeat.ts';

export type Priority = 1 | 2 | 3 | 4;

export type TaskReminder =
  | { readonly id: string; readonly kind: 'automatic' }
  | { readonly id: string; readonly kind: 'relative'; readonly minutes: number }
  | {
      readonly id: string;
      readonly kind: 'absolute';
      readonly date: string;
      readonly time: string;
      readonly occurrenceId: string;
      readonly spent: boolean;
    };

export interface TaskFields {
  readonly title: string;
  readonly description: string;
  readonly due: TaskDue | null;
  readonly priority: Priority;
  readonly assigneeId: string | null;
  readonly repeat: RepeatRule | null;
}

export interface Task extends TaskFields {
  readonly id: string;
  readonly workspaceId: string;
  readonly revision: number;
  readonly state: 'open' | 'completed';
  readonly occurrenceId: string;
  readonly position: string;
  readonly source: {
    readonly url: string | null;
    readonly key: string | null;
    readonly clientId: string | null;
  } | null;
  readonly createdBy: string;
  readonly createdAt?: string;
  readonly createdByGrant: string | null;
  readonly trashedAt: string | null;
  readonly trashToken: string | null;
  readonly reminders: readonly TaskReminder[];
}

export interface TaskCompletion {
  readonly id: string;
  readonly workspaceId: string;
  readonly taskId: string;
  readonly occurrenceId: string;
  readonly due: TaskDue | null;
  readonly completedAt: string;
  readonly completedBy: string;
  /** The numbers of the checked steps that the next occurrence starts without. */
  readonly checkedSteps?: readonly number[];
}

export function taskDueState(
  task: Pick<Task, 'due' | 'state' | 'trashedAt'>,
  instant: number,
  zone: string,
): 'inbox' | 'today' | 'overdue' | 'upcoming' | null {
  if (task.trashedAt !== null || task.state !== 'open') return null;
  if (!task.due) return 'inbox';
  const today = floatingTimeAt(instant, zone).date;
  if (task.due.date > today) return 'upcoming';
  if (task.due.date < today) return 'overdue';
  if (task.due.time === undefined) return 'today';
  const deadline = resolveTaskTime(task.due.date, task.due.time, zone);
  return deadline !== null && deadline < instant ? 'overdue' : 'today';
}

export function reminderForOccurrence(
  reminder: TaskReminder,
  occurrenceId: string,
) {
  return (
    reminder.kind !== 'absolute' ||
    (!reminder.spent && reminder.occurrenceId === occurrenceId)
  );
}

export function rebindAbsoluteReminders(
  reminders: readonly TaskReminder[],
  previous: string,
  next: string,
): readonly TaskReminder[] {
  const moves = (reminder: TaskReminder) =>
    reminder.kind === 'absolute' &&
    !reminder.spent &&
    reminder.occurrenceId === previous;
  return reminders.some(moves)
    ? reminders.map((reminder) =>
        moves(reminder) ? { ...reminder, occurrenceId: next } : reminder,
      )
    : reminders;
}
