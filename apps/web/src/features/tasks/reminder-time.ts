import { floatingTimeAt, isTaskDue, resolveTaskTime } from '@notesapp/core';

export function absoluteReminderTime(date: string, input: string) {
  const when = { date, time: input.trim() };
  return isTaskDue(when) ? when : undefined;
}

/** The local date and time of a reminder that fires `minutes` before the deadline. */
export function timeBeforeDeadline(
  due: { readonly date: string; readonly time?: string | undefined },
  minutes: number,
  zone: string,
) {
  if (!due.time) return null;
  const deadline = resolveTaskTime(due.date, due.time, zone);
  return deadline === null
    ? null
    : floatingTimeAt(deadline - minutes * 60_000, zone);
}
