import { floatingTimeAt, isTaskDue, resolveTaskTime } from '@tidynotebook/core';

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
  if (deadline === null) return null;
  const instant = deadline - minutes * 60_000;
  const local = floatingTimeAt(instant, zone);
  // When the clock goes back, one local time occurs twice: the offset tells
  // the two apart.
  const repeated = [instant - 3_600_000, instant + 3_600_000].some((other) => {
    const near = floatingTimeAt(other, zone);
    return near.date === local.date && near.time === local.time;
  });
  if (!repeated) return local;
  const offset = new Intl.DateTimeFormat('en', {
    timeZone: zone,
    timeZoneName: 'shortOffset',
  })
    .formatToParts(instant)
    .find((part) => part.type === 'timeZoneName')?.value;
  return offset ? { ...local, offset } : local;
}
