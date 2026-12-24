import {
  addDays,
  addMonths,
  daysBetween,
  daysInMonth,
  isCalendarDate,
  parseCalendarDate,
  weekdayOf,
  weekdays,
  type CalendarDate,
  type Weekday,
} from '../../dates/calendar.ts';

const weekdayForms = [
  ['monday', 'mon'],
  ['tuesday', 'tues', 'tue'],
  ['wednesday', 'weds', 'wed'],
  ['thursday', 'thurs', 'thur', 'thu'],
  ['friday', 'fri'],
  ['saturday', 'sat'],
  ['sunday', 'sun'],
];
const monthForms = [
  ['january', 'jan'],
  ['february', 'feb'],
  ['march', 'mar'],
  ['april', 'apr'],
  ['may'],
  ['june', 'jun'],
  ['july', 'jul'],
  ['august', 'aug'],
  ['september', 'sept', 'sep'],
  ['october', 'oct'],
  ['november', 'nov'],
  ['december', 'dec'],
];
const numberForms = [
  ['a', 'an', 'one'],
  ['two'],
  ['three'],
  ['four'],
  ['five'],
  ['six'],
  ['seven'],
  ['eight'],
  ['nine'],
  ['ten'],
  ['eleven'],
  ['twelve'],
];
export const weekdayWords = weekdayForms.flat().join('|');
export const countWords = `(?:[0-9]+|${numberForms.flat().join('|')})`;
export const ordinalDay = '[0-9]{1,2}(?:st|nd|rd|th)';

export const monthWords = monthForms.flat().join('|');
const dayNumber = '[0-9]{1,2}(?:st|nd|rd|th)?';
export const namedDateWords = `(?:(?:the )?${dayNumber}(?: of)? (?:${monthWords})|(?:${monthWords}) ${dayNumber})`;

export const dayParts = 'morning|afternoon|evening|night';
export const dateLead =
  '(?:(?:due|starting|beginning)(?: on| by| from)?|by|on|for|@)';
const dateUnits = 'days?|weeks?|fortnights?|months?|years?';

const wordEnd = '(?![\\p{L}\\p{N}_])';
const partEnd = '[,;.!?:)]*(?:$|\\s+(?:$|';

/**
 * Words that can follow a date or a time. A phrase that is also common in a
 * name, such as "at 5", counts only before one of them or at the end of a part
 * of the line. A symbol directly after it, as in "10%", makes it a name.
 */
const followers = `at|by|before|after|on|due|for|from|starting|beginning|until|till|every|each|with|about|in|and(?! [0-9])|this|next|noon|today|tonight|tomorrow|p[1-4]|${weekdayWords}`;
export const phraseEnd = `(?=${partEnd}[^\\p{L}\\p{N}\\s%€$£]|[0-9]|(?:${followers})${wordEnd})))`;

/**
 * The end of a word that is more often a part of a name, such as "sun" or
 * "weekly". Only the end of a part of the line or a second date, time or
 * repeat can follow it.
 */
const times = `[0-9]|(?:noon|today|tonight|tomorrow|tmrw|tmw|tmr|weekend|last day|end of|p[1-4]|${dayParts}|${weekdayWords}|(?:${monthWords}) [0-9]{1,2}|${countWords} (?:${dateUnits}))${wordEnd}`;
export const strictEnd = `(?=${partEnd}[-–—+(@]|(?:(?:at|by|on|from|in|for|due|starting|beginning|until|till) )*(?:(?:the|this|next) )?(?:${times})|(?:every|each|next week|next month)${wordEnd})))`;

const namedDays = 'black|good|cyber|easter|palm|super|ash|blue';
export const dateWords = `(?:${[
  '(?:the )?day after tomorrow',
  `this(?= (?:${dayParts}))`,
  'yesterday|(?:later )?today|tonight|tomorrow|tmrw|tmw|tmr',
  `(?:${weekdayWords}) next week`,
  `next week(?: on)? (?:${weekdayWords})`,
  'next week|next month',
  `(?:this|next|(?:at|on) the) weekend${phraseEnd}`,
  `in (?!(?:an?|one) day)${countWords} (?:${dateUnits})`,
  `${countWords} (?:${dateUnits}) from (?:now|today|tomorrow|${weekdayWords})`,
  '[0-9]{4}-[0-9]{2}-[0-9]{2}',
  `${namedDateWords}(?:,? 20[0-9]{2})?`,
  '[0-9]{1,2}/[0-9]{1,2}/(?:20)?[0-9]{2}',
  `(?!24/7)[0-9]{1,2}/[0-9]{1,2}${phraseEnd}`,
  `[0-9]{1,2}\\.[0-9]{1,2}\\.20[0-9]{2}${phraseEnd}`,
  `(?:at )?(?:the )?end of (?:the |this )?month${phraseEnd}`,
  `(?<=(?:on|by|due|until|till|starting|beginning) )the ${ordinalDay}${strictEnd}`,
  `(?:next |this )?(?<!(?:${namedDays}) )(?!sun${wordEnd}|sat nav)(?:${weekdayWords})`,
  `(?:next |this )?sun(?:${strictEnd}|(?<=on sun)(?= with ))`,
].join('|')})`;
export type DateOrder = 'mdy' | 'dmy' | 'ymd';

function formNumber(forms: readonly (readonly string[])[], word: string) {
  return forms.findIndex((names) => names.includes(word)) + 1;
}

export function englishWeekday(word: string): Weekday | null {
  return weekdays[formNumber(weekdayForms, word.toLowerCase()) - 1] ?? null;
}

export function englishCount(word: string): number {
  return /^\d+$/.test(word) ? Number(word) : formNumber(numberForms, word);
}

type NamedDay = { month: number; day: number; year?: number };

export function monthAndDay(text: string, order: DateOrder): NamedDay | null {
  const number = /^(\d{1,2})([/.])(\d{1,2})(?:[/.](\d{2,4}))?$/.exec(text);
  if (number) {
    const [, first, separator, second, year] = number;
    const dayFirst = separator === '.' || order === 'dmy';
    return {
      month: Number(dayFirst ? second : first),
      day: Number(dayFirst ? first : second),
      ...(year ? { year: (year.length === 2 ? 2000 : 0) + Number(year) } : {}),
    };
  }
  const [first = '', second = '', year] = text
    .toLowerCase()
    .replace(/^the | of(?= )|,/g, '')
    .split(' ');
  const dayFirst = /^\d/.test(first);
  const month = formNumber(monthForms, dayFirst ? second : first);
  return month
    ? {
        month,
        day: parseInt(dayFirst ? first : second, 10),
        ...(year ? { year: Number(year) } : {}),
      }
    : null;
}

export function addDateUnits(
  start: CalendarDate,
  count: number,
  unit: string,
): CalendarDate | null {
  if (!Number.isSafeInteger(count) || count > 4_000_000) return null;
  const date = unit.startsWith('day')
    ? addDays(start, count)
    : unit.startsWith('week')
      ? addDays(start, 7 * count)
      : unit.startsWith('fortnight')
        ? addDays(start, 14 * count)
        : addMonths(start, unit.startsWith('year') ? 12 * count : count);
  return isCalendarDate(date) ? date : null;
}

/** The next day of the month with this number, from today. */
function dayOfMonth(today: CalendarDate, day: number): CalendarDate | null {
  for (let months = 0; months <= 12; months++) {
    const date = { ...addMonths({ ...today, day: 1 }, months), day };
    if (isCalendarDate(date) && (months > 0 || day >= today.day)) return date;
  }
  return null;
}

/** The words that name one day, or one day of a week or a month. */
function namedPhrase(word: string, today: CalendarDate): CalendarDate | null {
  const weekStart = addDays(today, 1 - weekdayOf(today));
  switch (word) {
    case 'this':
    case 'today':
    case 'later today':
    case 'tonight':
      return today;
    case 'yesterday':
      return addDays(today, -1);
    case 'tomorrow':
    case 'tmrw':
    case 'tmw':
    case 'tmr':
      return addDays(today, 1);
    case 'day after tomorrow':
    case 'the day after tomorrow':
      return addDays(today, 2);
    case 'next week':
      return addDays(weekStart, 7);
    case 'next month':
      return { ...addMonths(today, 1), day: 1 };
  }
  if (word.endsWith('weekend')) {
    const saturday = addDays(weekStart, word.startsWith('next') ? 12 : 5);
    return daysBetween(today, saturday) < 0 ? today : saturday;
  }
  if (word.endsWith('month') && word.includes('end of'))
    return { ...today, day: daysInMonth(today.year, today.month) };
  if (word.includes('next week')) {
    const weekday = englishWeekday(word.replace(/ ?next week(?: on)? ?/, ''));
    return weekday && addDays(weekStart, 6 + weekday);
  }
  return null;
}

/** The next day with this name, or the day itself when it names its year. */
function writtenDate(
  text: string,
  today: CalendarDate,
  order: DateOrder,
): CalendarDate | null {
  const named = monthAndDay(text, order);
  if (!named || !isCalendarDate({ ...named, year: 2000 })) return null;
  if (named.year !== undefined) return { ...named, year: named.year };
  for (let year = today.year; year <= today.year + 8; year++) {
    const candidate = { ...named, year };
    if (isCalendarDate(candidate) && daysBetween(today, candidate) >= 0)
      return candidate;
  }
  return null;
}

function readDate(
  word: string,
  today: CalendarDate,
  order: DateOrder,
): CalendarDate | null {
  const named = namedPhrase(word, today);
  if (named) return named;
  const relative = /^(?:in )?(\S+) ([a-z]+)(?: from (\S+))?$/.exec(word);
  if (relative && (word.startsWith('in ') || relative[3])) {
    const [, count = '', unit = '', from = 'now'] = relative;
    const start = from === 'now' ? today : readDate(from, today, order);
    return start && addDateUnits(start, englishCount(count), unit);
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
  const ordinal = /^the (\d+)[a-z]+$/.exec(word);
  return ordinal
    ? dayOfMonth(today, Number(ordinal[1]))
    : writtenDate(word, today, order);
}

export function englishDate(
  text: string,
  today: CalendarDate,
  order: DateOrder,
): CalendarDate | null {
  const date = readDate(text.toLowerCase(), today, order);
  return date && isCalendarDate(date) ? date : null;
}
