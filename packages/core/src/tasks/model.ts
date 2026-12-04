import { isOccurrenceId } from './occurrence.ts';
import {
  isTaskDue,
  resolveTaskTime,
  floatingTimeAt,
  type TaskDue,
} from './time.ts';
import { isRepeatRule, type RepeatRule } from './repeat.ts';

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
}

export function validTask(
  task: Task,
  member: (id: string) => boolean,
): boolean {
  if (
    !task.title.trim() ||
    task.title.length > 500 ||
    /[\r\n]/.test(task.title) ||
    task.description.length > 10000
  )
    return false;
  if (
    ![1, 2, 3, 4].includes(task.priority) ||
    (task.assigneeId !== null && !member(task.assigneeId))
  )
    return false;
  if (!isOccurrenceId(task.occurrenceId) || !task.position) return false;
  if (task.due !== null && !isTaskDue(task.due)) return false;
  if (task.repeat !== null && (!task.due || !isRepeatRule(task.repeat)))
    return false;
  if (
    task.reminders.length > 10 ||
    new Set(task.reminders.map((r) => r.id)).size !== task.reminders.length
  )
    return false;
  if (task.reminders.filter((r) => r.kind === 'automatic').length > 1)
    return false;
  return task.reminders.every((reminder) => {
    if (reminder.kind === 'absolute') return isTaskDue(reminder);
    if (!task.due?.time) return false;
    return (
      reminder.kind === 'automatic' ||
      (Number.isInteger(reminder.minutes) &&
        reminder.minutes >= 0 &&
        reminder.minutes <= 40320)
    );
  });
}

export function taskDueState(
  task: Task,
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
