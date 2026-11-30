import {
  generateUUID,
  type InputRange,
  type RepeatRule,
  type Task,
} from '@notesapp/core';
import type { CreateTaskInput, TaskRepeat } from '@notesapp/api-client';

export function keepAfterEdit(
  before: string,
  after: string,
  kept: readonly InputRange[],
) {
  let start = 0,
    end = 0;
  while (
    start < before.length &&
    start < after.length &&
    before[start] === after[start]
  )
    start++;
  while (
    end < before.length - start &&
    end < after.length - start &&
    before[before.length - end - 1] === after[after.length - end - 1]
  )
    end++;
  const shift = after.length - before.length;
  return kept.flatMap((part) =>
    part.end <= start
      ? [part]
      : part.start >= before.length - end
        ? [{ start: part.start + shift, end: part.end + shift }]
        : [],
  );
}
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
