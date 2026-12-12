import {
  addDays,
  floatingTimeAt,
  formatCalendarDate,
  parseCalendarDate,
  resolveTaskTime,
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

export function dayLabel(date: string, full = false) {
  return (full ? fullDay : shortDay).format(new Date(date + 'T12:00:00Z'));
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
  day ??= dayLabel(due.date);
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
