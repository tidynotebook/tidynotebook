import {
  addDays,
  addMonths,
  formatCalendarDate,
  isCalendarDate,
  parseCalendarDate,
  weekdayOf,
  weekdays,
  type CalendarDate,
  type Weekday,
} from '../../dates/calendar.ts';

const weekdayNames = [
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday',
  'sunday',
];
const monthNames = [
  'january',
  'february',
  'march',
  'april',
  'may',
  'june',
  'july',
  'august',
  'september',
  'october',
  'november',
  'december',
];
export const weekdayWords = weekdayNames
  .flatMap((name) => [name, name.slice(0, 3)])
  .join('|');
const monthWords = monthNames
  .flatMap((name) => [name, name.slice(0, 3)])
  .join('|');
export const namedDateWords = `(?:[0-9]{1,2} (?:${monthWords})|(?:${monthWords}) [0-9]{1,2})`;
export const dateWords = `(?:yesterday|today|tonight|tomorrow|next week|next month|in [0-9]+ days?|[0-9]{4}-[0-9]{2}-[0-9]{2}|${namedDateWords}|[0-9]{1,2}/[0-9]{1,2}|(?:next |this )?(?:${weekdayWords}))`;
export type DateOrder = 'mdy' | 'dmy' | 'ymd';

export function englishWeekday(word: string): Weekday | null {
  const normalized = word.toLowerCase();
  const index = weekdayNames.findIndex(
    (name) => name === normalized || name.slice(0, 3) === normalized,
  );
  return weekdays[index] ?? null;
}

export function monthAndDay(
  text: string,
  order: DateOrder,
): { month: number; day: number } | null {
  const number = /^(\d{1,2})\/(\d{1,2})$/.exec(text);
  if (number)
    return order === 'dmy'
      ? { month: Number(number[2]), day: Number(number[1]) }
      : { month: Number(number[1]), day: Number(number[2]) };
  const words = text.toLowerCase().split(' ');
  const first = words[0] ?? '',
    second = words[1] ?? '';
  const dayFirst = /^\d+$/.test(first),
    monthWord = dayFirst ? second : first;
  const month =
    monthNames.findIndex(
      (name) => name === monthWord || name.slice(0, 3) === monthWord,
    ) + 1;
  return month ? { month, day: Number(dayFirst ? first : second) } : null;
}

export function englishDate(
  text: string,
  today: CalendarDate,
  order: DateOrder,
): CalendarDate | null {
  const word = text.toLowerCase();
  if (word === 'today' || word === 'tonight') return today;
  if (word === 'yesterday') {
    const date = addDays(today, -1);
    return isCalendarDate(date) ? date : null;
  }
  if (word === 'tomorrow') return addDays(today, 1);
  if (word === 'next week') return addDays(today, 8 - weekdayOf(today));
  if (word === 'next month') return { ...addMonths(today, 1), day: 1 };
  if (word.startsWith('in ')) {
    const days = Number(word.split(' ')[1]);
    if (!Number.isSafeInteger(days)) return null;
    const result = addDays(today, days);
    return isCalendarDate(result) ? result : null;
  }
  const weekday = englishWeekday(word.replace(/^(?:next|this) /, ''));
  if (weekday) {
    const offset = (weekday - weekdayOf(today) + 7) % 7;
    return addDays(
      today,
      offset === 0 && word.startsWith('next ') ? 7 : offset,
    );
  }
  if (/^\d{4}-/.test(word)) return parseCalendarDate(word);
  const md = monthAndDay(word, order);
  if (!md || !isCalendarDate({ ...md, year: 2000 })) return null;
  for (let year = today.year; year <= Math.min(9999, today.year + 8); year++) {
    const candidate = { ...md, year };
    if (
      isCalendarDate(candidate) &&
      formatCalendarDate(candidate) >= formatCalendarDate(today)
    )
      return candidate;
  }
  return null;
}

export function englishTime(text: string): string | null {
  const word = text.toLowerCase().replace(/^at /, '');
  if (word === 'noon') return '12:00';
  const match = /^(\d{1,2})(?::(\d{2}))?\s*(am|pm)?$/.exec(word);
  if (!match) return null;
  const [, hour, minute = '00', period] = match;
  let value = Number(hour);
  if (Number(minute) > 59 || (period ? value < 1 || value > 12 : value > 23))
    return null;
  if (period) value = (value % 12) + (period === 'pm' ? 12 : 0);
  return String(value).padStart(2, '0') + ':' + minute;
}
