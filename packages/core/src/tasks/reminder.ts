import {
  reminderForOccurrence,
  type Task,
  type TaskReminder,
} from './model.ts';
import { resolveTaskTime } from './time.ts';

export type AutomaticReminderMinutes = 0 | 10 | 30 | 60 | null;

export function reminderInstant(
  task: Task,
  reminder: TaskReminder,
  zone: string | null,
  automaticMinutes: AutomaticReminderMinutes,
): number | null {
  if (
    !zone ||
    !task.assigneeId ||
    task.trashedAt ||
    task.state !== 'open' ||
    !reminderForOccurrence(reminder, task.occurrenceId)
  )
    return null;
  if (reminder.kind === 'absolute')
    return resolveTaskTime(reminder.date, reminder.time, zone);
  const minutes =
    reminder.kind === 'automatic' ? automaticMinutes : reminder.minutes;
  if (minutes === null || !task.due?.time) return null;
  const due = resolveTaskTime(task.due.date, task.due.time, zone);
  return due === null ? null : due - minutes * 60_000;
}
