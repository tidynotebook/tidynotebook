import { isOccurrenceId } from './occurrence.ts';
import { isTaskDue } from './time.ts';
import { isRepeatRule } from './repeat.ts';
import type { Task } from './model.ts';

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
