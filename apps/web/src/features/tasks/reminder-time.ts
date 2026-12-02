import { isTaskDue } from '@notesapp/core';

export function absoluteReminderTime(date: string, input: string) {
  const when = { date, time: input.trim() };
  return isTaskDue(when) ? when : undefined;
}
