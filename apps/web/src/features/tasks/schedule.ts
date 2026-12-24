/** The days that a person can move a task to in one step. */
import {
  addDays,
  formatCalendarDate,
  weekdayOf,
  type CalendarDate,
  type Task,
  type TaskDue,
} from '@tidynotebook/core';

export type QuickDate = { readonly label: string; readonly date: string };

/** Each day shows once, under the first name that fits it. */
export function quickDates(today: CalendarDate): readonly QuickDate[] {
  const weekday = weekdayOf(today);
  const names: readonly (readonly [string, number])[] = [
    ['Today', 0],
    ['Tomorrow', 1],
    ['This weekend', Math.max(0, 6 - weekday)],
    ['Next week', 8 - weekday],
  ];
  return names
    .filter(
      ([, days], index) =>
        names.findIndex(([, earlier]) => earlier === days) === index,
    )
    .map(([label, days]) => ({
      label,
      date: formatCalendarDate(addDays(today, days)),
    }));
}

/** A repeat and a time both need a date, so only a plain date can go. */
export function canRemoveDate(task: Task): boolean {
  return !!task.due && !task.due.time && !task.repeat;
}

/** The deadline on another day. The time of the task stays. */
export function dueOn(task: Task, date: string | null): TaskDue | null {
  return date === null ? null : { ...task.due, date };
}
