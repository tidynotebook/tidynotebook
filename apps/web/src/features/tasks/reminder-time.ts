import {
  addDays,
  floatingTimeAt,
  formatCalendarDate,
  isTaskDue,
  parseCalendarDate,
  resolveTaskTime,
  type AutomaticReminderMinutes,
  type Task,
  type TaskReminder,
} from '@tidynotebook/core';
import type { TaskParser } from './parser.ts';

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

/** A time of 24 hours, or the time words of the add line, such as "5pm". */
export function clockTime(
  input: string,
  parser: TaskParser | null,
): string | undefined {
  const time = input.trim();
  if (isTaskDue({ date: '2026-01-01', time })) return time;
  const read = parser?.parseTaskInput(time, {
    instant: 0,
    timeZone: 'UTC',
    dateOrder: 'dmy',
    members: [],
  });
  const [part, ...others] = read?.parts ?? [];
  return part?.kind === 'time' &&
    !others.length &&
    !read?.title &&
    !read?.issues.length
    ? part.value
    : undefined;
}

type Reminded = Pick<Task, 'due' | 'reminders'>;

/** When a reminder comes, also for a task that no person has. */
function instantOf(
  reminder: TaskReminder,
  { due }: Pick<Task, 'due'>,
  zone: string,
  automaticMinutes: AutomaticReminderMinutes,
): number | null {
  if (reminder.kind === 'absolute')
    return resolveTaskTime(reminder.date, reminder.time, zone);
  const minutes =
    reminder.kind === 'automatic' ? automaticMinutes : reminder.minutes;
  if (minutes === null || !due?.time) return null;
  const deadline = resolveTaskTime(due.date, due.time, zone);
  return deadline === null ? null : deadline - minutes * 60_000;
}

const isSame = (one: TaskReminder, other: TaskReminder): boolean =>
  one.kind === 'absolute'
    ? other.kind === 'absolute' &&
      !other.spent &&
      one.date === other.date &&
      one.time === other.time
    : one.kind === 'relative' &&
      other.kind === 'relative' &&
      one.minutes === other.minutes;

/** Why the task cannot take a new reminder, or nothing. */
export function reminderProblem(
  reminder: TaskReminder,
  task: Reminded & Pick<Task, 'repeat'>,
  zone: string,
  now: number,
): string | undefined {
  if (task.reminders.some((other) => isSame(reminder, other)))
    return 'The task has this reminder already.';
  const at = instantOf(reminder, task, zone, null);
  // The next dates of a task that repeats still get a time before the deadline.
  const comesAgain = reminder.kind === 'relative' && task.repeat;
  return at !== null && at <= now && !comesAgain
    ? 'This time is over. Choose a later time.'
    : undefined;
}

const presetMinutes = [60, 10, 0, 1440];
// A task has at most ten reminders, so one of these is free.
const customMinutes = [30, 5, ...Array.from({ length: 11 }, (_, n) => n + 1)];

/** The time before the deadline that a new reminder starts with. */
export function firstBefore(
  task: Parameters<typeof reminderProblem>[1],
  zone: string,
  now: number,
) {
  const isPossible = (minutes: number) =>
    !reminderProblem({ kind: 'relative', id: '', minutes }, task, zone, now);
  const preset = presetMinutes.find(isPossible);
  const custom =
    preset === undefined ? customMinutes.find(isPossible) : undefined;
  return custom === undefined
    ? { offset: String(preset ?? 60), amount: '', unit: 'minutes' }
    : { offset: 'custom', amount: String(custom), unit: 'minutes' };
}

const morning = '09:00';
const fullHours = Array.from(
  { length: 24 },
  (_, hour) => `${String(hour).padStart(2, '0')}:00`,
);

function dayAfter(date: string): string {
  const day = parseCalendarDate(date);
  return day === null ? date : formatCalendarDate(addDays(day, 1));
}

/**
 * The date and time that a new reminder starts with: the time of the deadline
 * or the morning, on the day of the deadline or today. If that is over or the
 * task has it, the next full hour of the day, and then the next morning.
 */
export function firstMoment(
  task: Parameters<typeof reminderProblem>[1],
  zone: string,
  now: number,
): { readonly date: string; readonly time: string } {
  const today = floatingTimeAt(now, zone).date;
  const { due } = task;
  let date = due && due.date > today ? due.date : today;
  let first = (due?.date === date && due.time) || morning;
  for (;;) {
    for (const time of [first, ...fullHours.filter((hour) => hour > first)]) {
      const moment = { date, time };
      const reminder = {
        kind: 'absolute',
        id: '',
        occurrenceId: '',
        spent: false,
        ...moment,
      } as const;
      if (!reminderProblem(reminder, task, zone, now)) return moment;
    }
    date = dayAfter(date);
    first = morning;
  }
}

/** The first reminder is first. The ones with no time are last. */
export const remindersByTime = (
  task: Reminded,
  zone: string,
  automaticMinutes: AutomaticReminderMinutes,
): readonly TaskReminder[] =>
  task.reminders
    .map((reminder) => ({
      reminder,
      at: instantOf(reminder, task, zone, automaticMinutes) ?? Infinity,
    }))
    .toSorted((one, two) =>
      one.at === two.at
        ? one.reminder.id.localeCompare(two.reminder.id)
        : one.at - two.at,
    )
    .map(({ reminder }) => reminder);
