import {
  addDays,
  floatingTimeAt,
  formatCalendarDate,
  parseCalendarDate,
  resolveTaskTime,
  taskDueState,
  type TaskDue,
} from '@tidynotebook/core';

const shortDay = new Intl.DateTimeFormat('en-GB', {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC',
});
const fullDay = new Intl.DateTimeFormat('en-GB', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  timeZone: 'UTC',
});

/** The day, with its year when `now` is in another year. */
export function dayLabel(
  date: string,
  full = false,
  now: Date | number = new Date(),
) {
  const at = new Date(date + 'T12:00:00Z');
  const day = (full ? fullDay : shortDay).format(at);
  const year = at.getUTCFullYear();
  return year === new Date(now).getFullYear() ? day : `${day} ${year}`;
}

export function deadlineLabel(
  due: TaskDue,
  now: number,
  zone: string,
  displayZone = zone,
  showTimeZone = false,
) {
  let day: string | undefined;
  if (zone === displayZone) {
    const today = floatingTimeAt(now, displayZone).date;
    const local = parseCalendarDate(today);
    if (due.date === today) day = 'Today';
    else if (local && due.date === formatCalendarDate(addDays(local, 1)))
      day = 'Tomorrow';
  }
  day ??= dayLabel(due.date, false, now);
  if (!due.time) return day;
  const time = day + ', ' + due.time;
  if (!showTimeZone || zone === displayZone) return time;
  const instant = resolveTaskTime(due.date, due.time, zone);
  const offset =
    instant === null
      ? undefined
      : new Intl.DateTimeFormat('en-GB', {
          timeZone: zone,
          timeZoneName: 'shortOffset',
        })
          .formatToParts(instant)
          .find((part) => part.type === 'timeZoneName')?.value;
  return offset ? time + ' ' + offset.replace(/^GMT(?:\+0$)?/, 'UTC') : time;
}

/** Where and when a row shows a deadline. */
export type DeadlinePlace = {
  readonly now: number;
  readonly zone: string;
  readonly displayZone: string;
  /** Whether a heading above the row says that the task is overdue. */
  readonly overdueGroup?: boolean | undefined;
};

/** The words and the colour of the deadline of an open task, or of a draft. */
export function openDeadline(
  due: TaskDue,
  { now, zone, displayZone, overdueGroup = false }: DeadlinePlace,
) {
  const state = taskDueState(
    { due, state: 'open', trashedAt: null },
    now,
    zone,
  );
  const words = deadlineLabel(due, now, zone, displayZone, true);
  if (state === 'overdue')
    return {
      words: overdueGroup ? words : 'Overdue, ' + words,
      tone: 'text-danger!',
    };
  return { words, tone: state === 'today' ? 'text-success!' : 'text-muted!' };
}
