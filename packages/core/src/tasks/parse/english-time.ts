import {
  countWords,
  dateWords,
  dayParts,
  englishCount,
  phraseEnd,
} from './english-date.ts';
import { repeatWords } from './english-repeat.ts';

const period = '(?:am|pm|a\\.m\\.?|p\\.m\\.?)';
const clock = `(?:noon|[0-9]{1,2}:[0-9]{2}(?: ?${period})?|[0-9]{1,2}(?:\\.[0-9]{2})? ?${period})`;
const bareClock = `[0-9]{1,2}(?:\\.[0-9]{2})?${phraseEnd}`;
const inDayPart = ` in the (?:${dayParts})`;

export const timeWords = `(?:(?:at |by |@ ?)?(?:${clock}|[0-9]{1,2}(?=${inDayPart}))|(?:at |by |@ ?)${bareClock})(?:${inDayPart})?`;
export const timeRangeWords = `[0-9]{1,2}(?:[:.][0-9]{2})?(?: ?${period})? ?[-–] ?${clock}`;
export const dayPartWords = `(?:in the )?(?:${dayParts})(?: (?:${clock}|(?:at |@ ?)(?:${clock}|${bareClock}))|${phraseEnd})`;
export const relativeTimeWords = `in (?:half an|${countWords}) (?:minutes?|mins?|hours?|hrs?)`;

const beforeDayPart = new RegExp(
  `(?<![\\p{L}\\p{N}_])(?:every|each|this|${repeatWords}|${dateWords})\\s$`,
  'iu',
);

/** Whether a word such as "morning" at this place belongs to a date. */
export function followsDate(text: string, start: number): boolean {
  return beforeDayPart.test(text.slice(0, start));
}

const dayPartTimes = new Map([
  ['morning', '09:00'],
  ['afternoon', '15:00'],
  ['evening', '19:00'],
  ['night', '21:00'],
]);

function dayPartOf(text: string): string | undefined {
  return new RegExp(`(?:${dayParts})`, 'i').exec(text)?.[0].toLowerCase();
}

/**
 * Reads a time. `part` is the part of the day that the line names beside it,
 * such as "tonight", for an hour with no "am" or "pm".
 */
export function englishTime(
  text: string,
  part = dayPartOf(text),
): string | null {
  const word = text
    .toLowerCase()
    .replace(new RegExp(`(?:in the )?(?:${dayParts})`), '')
    .trim()
    .replace(/^(?:at |by |@ ?)/, '');
  if (!word) return dayPartTimes.get(part ?? '') ?? null;
  if (word === 'noon') return '12:00';
  const match = /^(\d{1,2})(?:([:.])(\d{2}))?\s*(a\.?m\.?|p\.?m\.?)?$/.exec(
    word,
  );
  if (!match) return null;
  const [, digits, separator, minute = '00', suffix] = match;
  const hour = Number(digits);
  if (Number(minute) > 59 || (suffix ? hour < 1 || hour > 12 : hour > 23))
    return null;
  const afternoon = suffix
    ? suffix.startsWith('p')
    : part && part !== 'morning'
      ? hour < 12
      : // "at 5" is in the afternoon. "05:00" is a time of 24 hours.
        !part && separator !== ':' && hour >= 1 && hour <= 6;
  const value = suffix || afternoon ? (hour % 12) + (afternoon ? 12 : 0) : hour;
  return String(value).padStart(2, '0') + ':' + minute;
}

export function relativeMinutes(text: string): number {
  const [, count = '', unit = ''] =
    /^in (half an|\S+) (\S+)$/.exec(text.toLowerCase()) ?? [];
  const minutes = unit.startsWith('h') ? 60 : 1;
  return minutes * (count === 'half an' ? 0.5 : englishCount(count));
}
