import {
  addDays,
  formatCalendarDate,
  weekdayOf,
  type CalendarDate,
} from '../../dates/calendar.ts';
import {
  isRepeatRule,
  occurrenceOnOrAfter,
  type RepeatPattern,
  type RepeatRule,
} from '../repeat.ts';
import {
  addDateUnits,
  countWords,
  dateWords,
  dayParts,
  englishCount,
  englishDate,
  englishWeekday,
  monthAndDay,
  namedDateWords,
  ordinalDay,
  phraseEnd,
  strictEnd,
  weekdayWords,
  type DateOrder,
} from './english-date.ts';

const ordinalWords = 'first|1st|second|2nd|third|3rd|fourth|4th|last';
const weekdayList = `(?:${weekdayWords})(?:(?:,? and |, ?| ?& ?| )(?:${weekdayWords})(?![\\p{L}\\p{N}_]))*`;
const ofMonth = ' of (?:the|each|every) month';
const monthlyDay = 'on (?:the )?(?:[0-9]{1,2}(?:st|nd|rd|th)?|last day)';
const adverbs = new Map([
  ['daily', 'day'],
  ['everyday', 'day'],
  ['weekly', 'week'],
  ['fortnightly', 'fortnight'],
  ['monthly', 'month'],
  ['quarterly', 'quarter'],
  ['yearly', 'year'],
  ['annually', 'year'],
]);
// "Send the weekly report", "Daily standup" and "twice weekly" are no rule.
const beforeName =
  'the|an?|my|our|your|this|last|next|first|from|to|and|or|than|vs|per|of|is|more|less|twice|thrice|times';
const adverbWords = `(?<!^\\s*|(?:${beforeName}) )(?:monthly ${monthlyDay}${phraseEnd}|(?:${[...adverbs.keys()].join('|')})(?:${strictEnd}|(?= with )))`;
/** Capital words of a name, such as "Us Weekly" and "Watch This Morning". */
export const nameWords = `(?<=[^\\s.!?:;,()–—-]\\s+)(?:This (?:Morning|Afternoon|Evening|Night)|(?:Daily|Everyday|Weekly|Fortnightly|Monthly|Quarterly|Yearly|Annually)(?! [Oo]n ))(?![\\p{L}\\p{N}_])`;
const monthlyWords = `(?:(?:due )?on )?(?:the )?(?:${ordinalDay}|first|last day|(?:${ordinalWords}) (?:${weekdayWords})) of (?:every|each) (?:(?:${countWords}|other) )?months?`;
const units = [
  `(?:${ordinalWords}) (?:${weekdayWords})(?:${ofMonth})?`,
  `last day${ofMonth}`,
  `month ${monthlyDay}`,
  `year on ${namedDateWords}`,
  `(?:(?:${countWords}|other) )?weeks? on ${weekdayList}`,
  `(?:other )?${weekdayList}`,
  `${ordinalDay}(?:${ofMonth}|${phraseEnd})`,
  `(?:(?:${countWords}|other) )?(?:weekdays?|weekends?|days?|weeks?|fortnights?|months?|quarters?|years?)`,
].join('|');
// "Each day counts" is a name.
const everyWords = `(?<!of )(?:every (?:${units})|each (?:${units})(?:${phraseEnd}|(?= (?:${dayParts})(?![\\p{L}\\p{N}_]))))`;
const everyDayPart = `(?<!of )(?:every|each)(?= (?:${dayParts}))`;
export const repeatEndWords = `(?:(?:until|till) ${dateWords}|for ${countWords} (?:days?|weeks?|months?|years?))`;
export const repeatWords = `(?:(?:${monthlyWords}|${everyWords})(?: (?:until|till) ${dateWords})?|${everyDayPart}|${adverbWords})`;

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

type Pattern = { pattern: RepeatPattern; interval: number };

function weekly(text: string, interval: number): Pattern | null {
  const weekdays = [
    ...new Set(
      text.split(/[\s,&]+/).flatMap((word) => englishWeekday(word) ?? []),
    ),
  ];
  return weekdays.length
    ? { pattern: { frequency: 'weekly', weekdays }, interval }
    : null;
}

function unitPattern(
  unit: string,
  count: number,
  today: CalendarDate,
): Pattern | null {
  const week: RepeatPattern = {
    frequency: 'weekly',
    weekdays: [weekdayOf(today)],
  };
  const month: RepeatPattern = {
    frequency: 'monthly',
    on: { day: today.day },
  };
  switch (unit) {
    case 'day':
      return { pattern: { frequency: 'daily' }, interval: count };
    case 'weekday':
      return { pattern: { frequency: 'weekdays' }, interval: count };
    case 'weekend':
      return {
        pattern: { frequency: 'weekly', weekdays: [6] },
        interval: count,
      };
    case 'week':
      return { pattern: week, interval: count };
    case 'fortnight':
      return { pattern: week, interval: 2 * count };
    case 'month':
      return { pattern: month, interval: count };
    case 'quarter':
      return { pattern: month, interval: 3 * count };
    case 'year':
      return {
        pattern: { frequency: 'yearly', month: today.month, day: today.day },
        interval: count,
      };
    default:
      return null;
  }
}

function englishPattern(
  phrase: string,
  today: CalendarDate,
  order: DateOrder,
): Pattern | null {
  const [first = '', second = ''] = phrase.split(/[\s,&]+/);
  const ordinal = ordinals.get(first),
    weekday = englishWeekday(second);
  if (ordinal && weekday)
    return {
      pattern: { frequency: 'monthly', on: { ordinal, weekday } },
      interval: 1,
    };
  if (phrase.startsWith('last day'))
    return {
      pattern: { frequency: 'monthly', on: { day: 'last' } },
      interval: 1,
    };
  if (phrase.startsWith('month on ') || /^\d+(?:st|nd|rd|th)/.test(phrase)) {
    const day = phrase.endsWith('last day')
      ? 'last'
      : parseInt(phrase.replace(/^month on (?:the )?/, ''), 10);
    return { pattern: { frequency: 'monthly', on: { day } }, interval: 1 };
  }
  if (phrase.startsWith('year on ')) {
    const date = monthAndDay(phrase.slice(8), order);
    return date
      ? {
          pattern: { frequency: 'yearly', month: date.month, day: date.day },
          interval: 1,
        }
      : null;
  }
  if (englishWeekday(first)) return weekly(phrase, 1);
  const [, count, rest = ''] = phrase.startsWith('week on ')
    ? []
    : (/^(\S+) (.+)$/.exec(phrase) ?? []);
  const unit = count ? rest : phrase;
  const interval = !count ? 1 : count === 'other' ? 2 : englishCount(count);
  return englishWeekday(unit.split(/[\s,&]/)[0] ?? '') || / on /.test(unit)
    ? weekly(unit, interval)
    : unitPattern(unit.replace(/s$/, ''), interval, today);
}

/** Reads "the 1st of each month" and "the last Friday of every 2 months". */
function dayOfEachMonth(
  words: string,
  today: CalendarDate,
  order: DateOrder,
): Pattern | null {
  const [, day, count] =
    /^(?:due )?(?:on )?(?:the )?(?!every |each )(.+) of (?:every|each) (?:(\S+) )?months?$/.exec(
      words,
    ) ?? [];
  const pattern =
    day && englishPattern(day === 'first' ? '1st' : day, today, order);
  return pattern
    ? {
        ...pattern,
        interval: !count ? 1 : count === 'other' ? 2 : englishCount(count),
      }
    : null;
}

/** `start` is the first day of the rule; the end date reads from `today`. */
export function englishRepeat(
  text: string,
  today: CalendarDate,
  order: DateOrder,
  start: CalendarDate = today,
): RepeatRule | null {
  const [words = '', end] = text.toLowerCase().split(/ (?:until|till) /);
  const pattern =
    dayOfEachMonth(words, start, order) ??
    englishPattern(
      adverbs.get(words) ??
        (words
          .replace(/^(?:every|each) ?/, '')
          .replace(/^monthly on /, 'month on ') ||
          'day'),
      start,
      order,
    );
  if (!pattern) return null;
  const anchorDate = formatCalendarDate(start);
  const candidate = { ...pattern, anchor: anchorDate };
  // "every 2 weeks on Monday" starts on the first Monday, also when the
  // Monday of this week has passed.
  const anchor = isRepeatRule(candidate)
    ? occurrenceOnOrAfter({ ...candidate, interval: 1 }, anchorDate)
    : null;
  if (!anchor) return null;
  if (end === undefined) return { ...candidate, anchor };
  return endedRepeat({ ...candidate, anchor }, `until ${end}`, today, order);
}

/** The rule with its last day from "until 1 March" or "for 2 weeks". */
export function endedRepeat(
  rule: RepeatRule,
  text: string,
  today: CalendarDate,
  order: DateOrder,
): RepeatRule | null {
  const [lead, ...rest] = text.toLowerCase().split(' ');
  let last: CalendarDate | null;
  if (lead === 'for') {
    const [year = 0, month = 0, day = 0] = rule.anchor.split('-').map(Number);
    const [count = '', unit = ''] = rest;
    const after = addDateUnits({ year, month, day }, englishCount(count), unit);
    last = after && addDays(after, -1);
  } else last = englishDate(rest.join(' '), today, order);
  if (!last || formatCalendarDate(last) < rule.anchor) return null;
  return { ...rule, until: formatCalendarDate(last) };
}
