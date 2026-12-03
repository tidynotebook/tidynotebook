/**
 * A time of the day, as data (record 0149).
 *
 * A template writes the time at which a device fills it. Like a calendar
 * date, the time is what the clock of the device reads, and not an instant,
 * so this module never reads a clock either: the caller states the time.
 */

/** One time of the day on a clock of 24 hours. */
export type ClockTime = {
  /** `0` to `23`. */
  readonly hour: number;
  /** `0` to `59`. */
  readonly minute: number;
  /** `0` to `59`. */
  readonly second: number;
};

export function calendarClockAt(instant: Date, timeZone?: string) {
  if (timeZone === undefined) {
    return {
      date: {
        year: instant.getFullYear(),
        month: instant.getMonth() + 1,
        day: instant.getDate(),
      },
      time: {
        hour: instant.getHours(),
        minute: instant.getMinutes(),
        second: instant.getSeconds(),
      },
    };
  }
  const clock = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    calendar: 'iso8601',
    numberingSystem: 'latn',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });
  const part = Object.fromEntries(
    clock
      .formatToParts(instant)
      .map(({ type, value }) => [type, Number(value)]),
  );
  return {
    date: {
      year: Number(part.year),
      month: Number(part.month),
      day: Number(part.day),
    },
    time: {
      hour: Number(part.hour),
      minute: Number(part.minute),
      second: Number(part.second),
    },
  };
}
