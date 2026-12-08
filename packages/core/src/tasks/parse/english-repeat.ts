import {
  formatCalendarDate,
  weekdayOf,
  type CalendarDate,
} from '../../dates/calendar.ts';
import {
  occurrenceOnOrAfter,
  type RepeatPattern,
  type RepeatRule,
} from '../repeat.ts';
import {
  dateWords,
  englishDate,
  englishWeekday,
  monthAndDay,
  namedDateWords,
  weekdayWords,
  type DateOrder,
} from './english-date.ts';

const ordinalWords = 'first|1st|second|2nd|third|3rd|fourth|4th|last';
const weeklyList = `(?:${weekdayWords})(?: and (?:${weekdayWords}))*`;
const monthlyDay = 'month on (?:the )?(?:[0-9]{1,2}(?:st|nd|rd|th)?|last day)';
export const repeatWords = `every (?:(?:${ordinalWords}) (?:${weekdayWords})|${monthlyDay}|year on ${namedDateWords}|${weeklyList}|(?:(?:[0-9]+|other) )?(?:weekdays?|days?|weeks?|months?|years?))(?: until ${dateWords})?`;
const ordinals = new Map<string, 1 | 2 | 3 | 4 | 'last'>([
  ['first', 1],
  ['1st', 1],
  ['second', 2],
  ['2nd', 2],
  ['third', 3],
  ['3rd', 3],
  ['fourth', 4],
  ['4th', 4],
  ['last', 'last'],
]);

function englishPattern(
  phrase: string,
  today: CalendarDate,
  order: DateOrder,
): { pattern: RepeatPattern; interval: number } | null {
  const [first = '', second = ''] = phrase.split(' ');
  const ordinal = ordinals.get(first),
    weekday = englishWeekday(second);
  if (ordinal && weekday)
    return {
      pattern: { frequency: 'monthly', on: { ordinal, weekday } },
      interval: 1,
    };
  if (phrase.startsWith('month on ')) {
    const day = phrase.endsWith('last day')
      ? 'last'
      : parseInt(phrase.replace(/^month on (?:the )?/, ''), 10);
    return { pattern: { frequency: 'monthly', on: { day } }, interval: 1 };
  }
  if (phrase.startsWith('year on ')) {
    const date = monthAndDay(phrase.slice(8), order);
    return date
      ? { pattern: { frequency: 'yearly', ...date }, interval: 1 }
      : null;
  }
  if (englishWeekday(first)) {
    const weekdays = phrase
      .split(' and ')
      .flatMap((word) => englishWeekday(word) ?? []);
    return { pattern: { frequency: 'weekly', weekdays }, interval: 1 };
  }
  const interval = second ? (first === 'other' ? 2 : Number(first)) : 1;
  switch ((second || first).replace(/s$/, '')) {
    case 'day':
      return { pattern: { frequency: 'daily' }, interval };
    case 'weekday':
      return { pattern: { frequency: 'weekdays' }, interval };
    case 'week':
      return {
        pattern: { frequency: 'weekly', weekdays: [weekdayOf(today)] },
        interval,
      };
    case 'month':
      return {
        pattern: { frequency: 'monthly', on: { day: today.day } },
        interval,
      };
    case 'year':
      return {
        pattern: { frequency: 'yearly', month: today.month, day: today.day },
        interval,
      };
    default:
      return null;
  }
}

/** `start` is the first day of the rule; the end date reads from `today`. */
export function englishRepeat(
  text: string,
  today: CalendarDate,
  order: DateOrder,
  start: CalendarDate = today,
): RepeatRule | null {
  const [phrase = '', end] = text.toLowerCase().slice(6).split(' until ');
  const pattern = englishPattern(phrase, start, order);
  if (!pattern) return null;
  const anchorDate = formatCalendarDate(start);
  const candidate = { ...pattern, anchor: anchorDate };
  const anchor = occurrenceOnOrAfter(candidate, anchorDate);
  if (!anchor) return null;
  if (end === undefined) return { ...candidate, anchor };
  const until = englishDate(end, today, order);
  if (!until || formatCalendarDate(until) < anchor) return null;
  return { ...candidate, anchor, until: formatCalendarDate(until) };
}
