import { parseCalendarDate } from '../dates/calendar.ts';

export type TaskDue = { readonly date: string; readonly time?: string };

// The formatter costs far more to build than to use, and a task list reads the
// clock for each task. The bound holds the memory of a server, which reads the
// zone names of many accounts.
const clocks = new Map<string, Intl.DateTimeFormat>();
const maxClocks = 64;

function zoneClock(zone: string): Intl.DateTimeFormat {
  const known = clocks.get(zone);
  if (known !== undefined) return known;
  const clock = new Intl.DateTimeFormat('en-GB', {
    timeZone: zone,
    calendar: 'iso8601',
    numberingSystem: 'latn',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
  if (clocks.size >= maxClocks) clocks.clear();
  clocks.set(zone, clock);
  return clock;
}

function readClock(clock: Intl.DateTimeFormat, instant: number) {
  const parts = Object.fromEntries(
    clock.formatToParts(instant).map((part) => [part.type, part.value]),
  );
  return {
    date: [parts.year?.padStart(4, '0'), parts.month, parts.day].join('-'),
    time: [parts.hour, parts.minute].join(':'),
  };
}

export function floatingTimeAt(instant: number, zone: string) {
  return readClock(zoneClock(zone), instant);
}

export function isTaskDue(due: TaskDue): boolean {
  return (
    parseCalendarDate(due.date) !== null &&
    (due.time === undefined || /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(due.time))
  );
}

const minute = 60_000;
const day = 24 * 60 * minute;

export function resolveTaskTime(
  date: string,
  time: string,
  zone: string,
): number | null {
  if (!isTaskDue({ date, time })) return null;
  const clock = zoneClock(zone);
  const target = Date.parse(`${date}T${time}:00Z`);
  const localMinute = (instant: number) => {
    const local = readClock(clock, instant);
    return Date.parse(`${local.date}T${local.time}:00Z`);
  };
  // Sample each side of a possible offset change. A fold has two matches.
  const before = target - 2 * day,
    after = target + 2 * day;
  const offsets = new Set([
    localMinute(before) - before,
    localMinute(after) - after,
  ]);
  const candidates = Array.from(offsets, (offset) => target - offset).sort(
    (a, b) => a - b,
  );
  for (const instant of candidates)
    if (localMinute(instant) === target) return instant;

  // A gap maps to its first valid minute, even when the clock skips a whole day.
  const first = candidates[0],
    last = candidates.at(-1);
  if (first === undefined || last === undefined) return null;
  let low: number = first,
    high: number = last;
  while (high - low > minute) {
    const middle = Math.floor((low + high) / (2 * minute)) * minute;
    if (localMinute(middle) < target) low = middle;
    else high = middle;
  }
  return high;
}
