import { generateUUID, type RepeatRule, type Task } from '@notesapp/core';
import type { CreateTaskInput, TaskRepeat } from '@notesapp/api-client';

export function writableRepeat(rule: RepeatRule): TaskRepeat {
  const p = rule.pattern;
  return {
    ...rule,
    pattern: p.frequency === 'weekly' ? { ...p, weekdays: [...p.weekdays] } : p,
  };
}

export function copyTaskInput(
  task: Task,
  mutation: Pick<CreateTaskInput, 'deviceId' | 'mutationId'>,
): CreateTaskInput {
  const occurrenceId = generateUUID();
  return {
    ...mutation,
    id: generateUUID(),
    occurrenceId,
    position: generateUUID(),
    title: task.title,
    description: task.description,
    due: task.due,
    priority: task.priority,
    assigneeId: task.assigneeId,
    repeat: task.repeat ? writableRepeat(task.repeat) : null,
    reminders: task.reminders
      .filter((reminder) => reminder.kind !== 'absolute' || !reminder.spent)
      .map((reminder) =>
        reminder.kind === 'absolute'
          ? { ...reminder, id: generateUUID(), occurrenceId }
          : { ...reminder, id: generateUUID() },
      ),
  };
}
