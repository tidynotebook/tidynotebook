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

/** An hour with no other sign of a time, such as "at 5" or "by 9.30". */
export const bareTimeWords = `(?:(?:at |@ ?)${bareClock}|(?<![0-9]\\s)by (?:[1-9]|1[0-2])(?:\\.[0-9]{2})?${phraseEnd})`;
export const timeWords = `(?:(?:at |by |@ ?)?(?:${clock}|[0-9]{1,2}(?=${inDayPart}))|${bareTimeWords})(?:${inDayPart})?`;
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

/** The hours that a person writes with no "am" or "pm" in a part of the day. */
const partHours = new Map([
  ['morning', [1, 11]],
  ['afternoon', [1, 12]],
  ['evening', [4, 11]],
  ['night', [5, 11]],
]);

export function dayPartOf(text: string): string | undefined {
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
  if (word === 'noon') return part && part !== 'afternoon' ? null : '12:00';
  const match = /^(\d{1,2})(?:([:.])(\d{2}))?\s*(a\.?m\.?|p\.?m\.?)?$/.exec(
    word,
  );
  if (!match) return null;
  const [, digits = '', separator, minute = '00', suffix] = match;
  if (Number(minute) > 59) return null;
  const hour = suffix
    ? twelveHour(Number(digits), suffix.startsWith('p'), part)
    : part
      ? hourInPart(digits, part)
      : bareHour(Number(digits), separator === ':');
  return hour === null ? null : String(hour).padStart(2, '0') + ':' + minute;
}

function twelveHour(
  hour: number,
  afternoon: boolean,
  part: string | undefined,
): number | null {
  // "tonight at 1am" is on the next day, so the date of the line is wrong.
  if (hour < 1 || hour > 12 || (part === 'night' && !afternoon)) return null;
  return (hour % 12) + (afternoon ? 12 : 0);
}

function hourInPart(digits: string, part: string): number | null {
  const hour = Number(digits);
  if (hour > 12) return hour < 24 ? hour : null;
  const [from = 0, to = 12] = partHours.get(part) ?? [];
  if (hour < from || hour > to) return null;
  if (part === 'morning') return hour;
  // "tonight at 05:00" is a time of 24 hours, on the next day.
  return digits.startsWith('0') ? null : (hour % 12) + 12;
}

/** "at 5" is in the afternoon. "05:00" is a time of 24 hours. */
function bareHour(hour: number, exact: boolean): number | null {
  if (hour > 23) return null;
  return !exact && hour >= 1 && hour <= 6 ? hour + 12 : hour;
}

export function relativeMinutes(text: string): number {
  const [, count = '', unit = ''] =
    /^in (half an|\S+) (\S+)$/.exec(text.toLowerCase()) ?? [];
  const minutes = unit.startsWith('h') ? 60 : 1;
  return minutes * (count === 'half an' ? 0.5 : englishCount(count));
}
