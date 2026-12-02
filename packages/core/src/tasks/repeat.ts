import {
  addDays,
  addMonths,
  daysBetween,
  daysInMonth,
  formatCalendarDate,
  isCalendarDate,
  parseCalendarDate,
  weekdayOf,
  type CalendarDate,
  type Weekday,
} from '../dates/calendar.ts';

export type MonthlyDay =
  | { readonly day: number | 'last' }
  | { readonly ordinal: 1 | 2 | 3 | 4 | 'last'; readonly weekday: Weekday };

export type RepeatPattern =
  | { readonly frequency: 'daily' }
  | { readonly frequency: 'weekdays' }
  | { readonly frequency: 'weekly'; readonly weekdays: readonly Weekday[] }
  | { readonly frequency: 'monthly'; readonly on: MonthlyDay }
  | {
      readonly frequency: 'yearly';
      readonly month: number;
      readonly day: number;
    };

export interface RepeatRule {
  readonly pattern: RepeatPattern;
  readonly anchor: string;
  readonly interval: number;
  readonly until?: string;
}

export function monthlyWeekdayOf(
  date: CalendarDate,
): Extract<MonthlyDay, { weekday: Weekday }> {
  const ordinals = [1, 2, 3, 4] as const;
  const last = date.day + 7 > daysInMonth(date.year, date.month);
  const week = Math.floor((date.day - 1) / 7);
  return {
    weekday: weekdayOf(date),
    ordinal: last ? 'last' : (ordinals[week] ?? 'last'),
  };
}

function monthlyDate(month: CalendarDate, on: MonthlyDay): CalendarDate {
  const last = daysInMonth(month.year, month.month);
  if ('day' in on)
    return { ...month, day: on.day === 'last' ? last : Math.min(last, on.day) };
  if (on.ordinal === 'last') {
    const end = { ...month, day: last };
    return addDays(end, -((weekdayOf(end) - on.weekday + 7) % 7));
  }
  const first = { ...month, day: 1 };
  return addDays(
    first,
    ((on.weekday - weekdayOf(first) + 7) % 7) + 7 * (on.ordinal - 1),
  );
}

function nextDate(
  rule: RepeatRule,
  anchor: CalendarDate,
  from: CalendarDate,
): CalendarDate | null {
  const { pattern, interval } = rule;
  const distance = daysBetween(anchor, from);
  switch (pattern.frequency) {
    case 'daily':
      return addDays(anchor, Math.ceil(distance / interval) * interval);
    case 'weekly':
    case 'weekdays': {
      const allowed =
        pattern.frequency === 'weekdays' ? [1, 2, 3, 4, 5] : pattern.weekdays;
      const monday = addDays(anchor, 1 - weekdayOf(anchor));
      const week = Math.floor(daysBetween(monday, from) / 7);
      const first = addDays(monday, 7 * interval * Math.floor(week / interval));
      for (const start of [first, addDays(first, interval * 7)]) {
        for (let offset = 0; offset < 7; offset++) {
          const day = addDays(start, offset);
          if (allowed.includes(weekdayOf(day)) && daysBetween(from, day) >= 0)
            return day;
        }
      }
      return null;
    }
    case 'monthly': {
      const months = 12 * (from.year - anchor.year) + from.month - anchor.month;
      const month = addMonths(anchor, Math.floor(months / interval) * interval);
      const candidate = monthlyDate(month, pattern.on);
      return daysBetween(from, candidate) >= 0
        ? candidate
        : monthlyDate(addMonths(month, interval), pattern.on);
    }
    case 'yearly': {
      const year =
        anchor.year +
        Math.floor((from.year - anchor.year) / interval) * interval;
      const annualDate = (year: number) => ({
        year,
        month: pattern.month,
        day: Math.min(pattern.day, daysInMonth(year, pattern.month)),
      });
      const candidate = annualDate(year);
      return daysBetween(from, candidate) >= 0
        ? candidate
        : annualDate(year + interval);
    }
  }
}

function integerBetween(value: number, low: number, high: number): boolean {
  return Number.isInteger(value) && value >= low && value <= high;
}

export function isRepeatRule(rule: RepeatRule): boolean {
  if (!parseCalendarDate(rule.anchor) || !integerBetween(rule.interval, 1, 365))
    return false;
  if (
    rule.until !== undefined &&
    (!parseCalendarDate(rule.until) || rule.until < rule.anchor)
  )
    return false;
  const p = rule.pattern;
  switch (p.frequency) {
    case 'daily':
    case 'weekdays':
      return true;
    case 'weekly':
      return (
        p.weekdays.length > 0 &&
        new Set(p.weekdays).size === p.weekdays.length &&
        p.weekdays.every((day) => integerBetween(day, 1, 7))
      );
    case 'monthly':
      return 'day' in p.on
        ? p.on.day === 'last' || integerBetween(p.on.day, 1, 31)
        : integerBetween(p.on.weekday, 1, 7) &&
            (p.on.ordinal === 'last' || integerBetween(p.on.ordinal, 1, 4));
    case 'yearly':
      return (
        integerBetween(p.month, 1, 12) &&
        integerBetween(p.day, 1, daysInMonth(2000, p.month))
      );
  }
}

export function occurrenceOnOrAfter(
  rule: RepeatRule,
  start: string,
): string | null {
  const anchor = parseCalendarDate(rule.anchor);
  const from = parseCalendarDate(start);
  if (!anchor || !from || !isRepeatRule(rule)) return null;
  const date = nextDate(rule, anchor, start < rule.anchor ? anchor : from);
  if (!date || !isCalendarDate(date)) return null;
  const result = formatCalendarDate(date);
  return rule.until !== undefined &&
    (!parseCalendarDate(rule.until) || rule.until < result)
    ? null
    : result;
}

export function nextOccurrence(
  rule: RepeatRule,
  current: string,
  today: string,
): string | null {
  const due = parseCalendarDate(current);
  if (!due || !parseCalendarDate(today)) return null;
  const nextDay = addDays(due, 1);
  if (!isCalendarDate(nextDay)) return null;
  const tomorrow = formatCalendarDate(nextDay);
  return occurrenceOnOrAfter(rule, tomorrow > today ? tomorrow : today);
}
