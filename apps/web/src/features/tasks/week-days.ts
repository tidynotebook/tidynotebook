/** The seven days that the strip above the Upcoming list shows. */
import {
  addDays,
  formatCalendarDate,
  isCalendarDate,
  type CalendarDate,
} from '@tidynotebook/core';
import type { TaskGroups } from './task-list-rows.ts';

const daysInStrip = 7;

const format = (options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat('en-GB', { ...options, timeZone: 'UTC' });
const weekdayFormat = format({ weekday: 'short' });
const spanFormat = format({ day: 'numeric', month: 'short' });
const yearFormat = format({
  day: 'numeric',
  month: 'short',
  year: 'numeric',
});

const instantOf = (date: string) => new Date(date + 'T12:00:00Z');

export type StripDay = {
  readonly date: string;
  readonly weekday: string;
  readonly day: number;
};

/** The days of one page of the strip. The first page starts with today. */
export function stripDays(
  today: CalendarDate,
  page: number,
): readonly StripDay[] {
  return Array.from({ length: daysInStrip }, (_, index) =>
    addDays(today, page * daysInStrip + index),
  )
    .filter(isCalendarDate)
    .map((day) => {
      const date = formatCalendarDate(day);
      return {
        date,
        weekday: weekdayFormat.format(instantOf(date)),
        day: day.day,
      };
    });
}

/** The first and the last day, with the year when it is not the year of today. */
export function stripTitle(days: readonly StripDay[], today: CalendarDate) {
  const first = days[0]?.date;
  const last = days.at(-1)?.date;
  if (!first || !last) return '';
  const year = formatCalendarDate(today).slice(0, 4);
  const end = last.startsWith(year) ? spanFormat : yearFormat;
  return `${spanFormat.format(instantOf(first))} to ${end.format(instantOf(last))}`;
}

/** The number of tasks on each day of the list. */
export const tasksPerDay = (groups: TaskGroups): ReadonlyMap<string, number> =>
  new Map(groups.map(([date, rows]) => [date, rows.length]));

/**
 * The number of tasks on today, or `undefined` when it is not known: of the
 * other workspaces, the Upcoming list reads only the upcoming tasks. A task of
 * a person in a time zone where today has not started is still upcoming.
 */
export const countOfToday = ({
  today,
  upcoming,
  allWorkspaces,
}: {
  today: number;
  upcoming: number;
  allWorkspaces: boolean;
}) => (allWorkspaces ? undefined : today + upcoming);
