/** The quick choices to get a reminder one more time after it came. */
import {
  addDays,
  floatingTimeAt,
  formatCalendarDate,
  parseCalendarDate,
  reminderInstant,
  resolveTaskTime,
  type AutomaticReminderMinutes,
  type Task,
} from '@tidynotebook/core';

const hour = 3_600_000;
/** How long after a reminder the quick choices stay. */
const shownFor = 24 * hour;
const mostReminders = 10;
const evening = '18:00';
const morning = '09:00';

/**
 * Tells whether a reminder of the task came in the last day and no other one
 * comes. `replaceId` names an earlier reminder at a fixed time that the new one
 * takes the place of, so that the list of reminders does not grow.
 */
export function remindersToRepeat(
  task: Task,
  now: number,
  zone: string,
  automaticMinutes: AutomaticReminderMinutes,
): { readonly replaceId?: string } | null {
  const instants = task.reminders.flatMap((reminder) => {
    const at = reminderInstant(task, reminder, zone, automaticMinutes);
    return at === null ? [] : [{ reminder, at }];
  });
  const last = instants.toSorted((one, two) => two.at - one.at)[0];
  if (!last || last.at > now || now - last.at > shownFor) return null;
  if (last.reminder.kind === 'absolute') return { replaceId: last.reminder.id };
  return task.reminders.length < mostReminders ? {} : null;
}

/** The times to choose from, in the time zone of the task. */
export function laterTimes(now: number, zone: string) {
  const { date } = floatingTimeAt(now, zone);
  const today = parseCalendarDate(date);
  const tomorrow = today ? formatCalendarDate(addDays(today, 1)) : date;
  const times = [
    { label: 'In 1 hour', ...floatingTimeAt(now + hour, zone) },
    { label: 'This evening', date, time: evening },
    { label: 'Tomorrow morning', date: tomorrow, time: morning },
  ];
  return times.filter(({ date, time }, index) => {
    const at = resolveTaskTime(date, time, zone);
    // The evening is a choice only when it is later than the first one. When
    // the clock goes back, the first one can be a time that already passed.
    return at !== null && at > (index === 0 ? now : now + hour);
  });
}
