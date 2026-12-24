import {
  addDays,
  formatCalendarDate,
  parseCalendarDate,
  type CalendarDate,
} from '../../dates/calendar.ts';
import { floatingTimeAt } from '../time.ts';
import type { RepeatRule } from '../repeat.ts';
import type { Priority } from '../model.ts';
import {
  dateLead,
  dateWords,
  dayParts,
  englishDate,
  englishWeekday,
  monthWords,
  weekdayWords,
  type DateOrder,
} from './english-date.ts';
import {
  bareTimeWords,
  dayPartOf,
  dayPartWords,
  englishTime,
  followsDate,
  relativeMinutes,
  relativeTimeWords,
  timeRangeWords,
  timeWords,
} from './english-time.ts';
import {
  endedRepeat,
  englishRepeat,
  repeatEndWords,
  repeatWords,
} from './english-repeat.ts';

export interface InputRange {
  readonly start: number;
  readonly end: number;
}
export interface TaskMember {
  readonly accountId: string;
  readonly name: string;
  readonly timeZone?: string;
}
export interface TaskParseContext {
  readonly instant: number;
  readonly timeZone: string;
  readonly dateOrder: DateOrder;
  readonly members: readonly TaskMember[];
  readonly assigneeChoices?: readonly (InputRange & {
    readonly accountId: string;
  })[];
  /** Ranges that stay title text, such as words of a title saved before. */
  readonly literal?: readonly InputRange[];
}

type ParsedValue =
  | { readonly kind: 'repeat'; readonly value: RepeatRule }
  | { readonly kind: 'date' | 'time' | 'assignee'; readonly value: string }
  | {
      readonly kind: 'relativeTime';
      readonly value: { readonly date: string; readonly time: string };
    }
  | { readonly kind: 'priority'; readonly value: Priority };
export type TaskPart = InputRange & ParsedValue;
export type ParseIssue = InputRange &
  (
    | { readonly reason: 'invalid_repeat' | 'conflict' }
    | {
        readonly reason: 'ambiguous_member';
        readonly accounts: readonly string[];
      }
  );

function overlaps(a: InputRange, b: InputRange) {
  return a.start < b.end && b.start < a.end;
}
const whole = (grammar: string) =>
  new RegExp(
    `(?<![\\p{L}\\p{N}_])(?:${grammar})(?![\\p{L}\\p{N}_]|['’]\\p{L})`,
    'giu',
  );
/** Words that stand alone: not in "sun-dried", "10:30/11:00" or "#today". */
const phrase = (grammar: string) =>
  whole(`(?<!#|[\\p{L}\\p{N}][-–/.@])(?:${grammar})(?![-–/.@][\\p{L}\\p{N}])`);
const phrases = {
  quote: whole('"[^"]+"|“[^”]+”'),
  unknownMember: whole('\\+[\\p{L}\\p{M}\\p{N}_-]+'),
  repeat: phrase(repeatWords),
  repeatEnd: phrase(repeatEndWords),
  relativeTime: phrase(relativeTimeWords),
  timeRange: phrase(timeRangeWords),
  time: phrase(timeWords),
  bareTime: new RegExp(`^(?:${bareTimeWords})$`, 'iu'),
  dayPart: phrase(dayPartWords),
  date: phrase(`(?:${dateLead} |@)?${dateWords}`),
  dateAfterRepeat: phrase(`(?:${dateLead} |@|from )?${dateWords}`),
  tonight: phrase('tonight'),
  priority: phrase('p[1-4]'),
};
const leadWords = new RegExp(`^(?:(?:${dateLead}|from) |@)`, 'i');

/** The parser reads no more than this, because its time grows with the line. */
const readLimit = 1000;

function readPart(text: string): string {
  if (text.length <= readLimit) return text;
  return text.slice(0, text.lastIndexOf(' ', readLimit) + 1);
}

/** The matches outside the ranges, with the free part of one that overlaps. */
function matches(
  text: string,
  grammar: RegExp,
  used: readonly InputRange[] = [],
) {
  const found: (InputRange & { readonly text: string })[] = [];
  const next = (source: string, from: number) => {
    grammar.lastIndex = from;
    const match = grammar.exec(source);
    return (
      match && {
        start: match.index,
        end: match.index + match[0].length,
        text: match[0],
      }
    );
  };
  let at = 0;
  for (let match = next(text, at); match; match = next(text, at)) {
    const { start } = match;
    const range = match;
    const block = used
      .filter((other) => overlaps(range, other))
      .sort((a, b) => a.start - b.start)[0];
    if (!block) {
      found.push(match);
      at = match.end;
      continue;
    }
    const before =
      block.start > start ? next(text.slice(0, block.start), start) : null;
    if (before?.start === start) found.push(before);
    at = block.end;
  }
  return found;
}

const nameWord = /^\p{Lu}\p{Ll}/u;
const datedWord = new RegExp(
  `^(?:${weekdayWords}|${monthWords}|by|on|for|from|at|due|starting|beginning)(?!\\p{L})`,
  'iu',
);
const nextDayPart = new RegExp(`^ (?=\\p{L})(?:${dayParts})(?!\\p{L})`, 'iu');

/** Whether the words are capitalized as in a name, such as "USA Today". */
function inName(
  line: string,
  { start, end, text }: InputRange & { text: string },
) {
  if (/(?:^|[.!?:;,()–—-])\s*$/.test(line.slice(0, start))) return false;
  const after = nextDayPart.exec(line.slice(end))?.[0].trim();
  return (
    (after !== undefined && nameWord.test(after)) ||
    text.split(' ').some((word) => nameWord.test(word) && !datedWord.test(word))
  );
}

/** "Read SQL in 10 minutes" names the work. "Call in 10 minutes" does not. */
const workInTime =
  /^\s*(?:read|learn|watch|study|teach|explain|master|run)\s+\S.*$/i;
function namesDuration(
  line: string,
  { start, text }: InputRange & { text: string },
) {
  return /^in /i.test(text) && workInTime.test(line.slice(0, start));
}

const memberName = (text: string) =>
  text.normalize('NFC').toLowerCase().replaceAll('ς', 'σ');

function memberMatches(text: string, members: readonly TaskMember[]) {
  const names = members.map((member) => ({
    member,
    name: memberName(member.name.trim()),
  }));
  const maxLength = names.reduce(
    (longest, { name }) => Math.max(longest, name.normalize('NFD').length),
    0,
  );
  const found: { start: number; end: number; members: TaskMember[] }[] = [];
  for (const plus of text.matchAll(/(?<![\p{L}\p{M}\p{N}_])\+/gu)) {
    const from = plus.index + 1;
    const tail = text.slice(from, from + maxLength + 2);
    let best: (typeof found)[number] | undefined;
    let candidates = names;
    for (const chunk of tail.matchAll(
      /[^\n]+?(?<!\s)(?![\p{L}\p{M}\p{N}_-])/gu,
    )) {
      const length = chunk.index + chunk[0].length;
      if (length > maxLength) break;
      const prefix = memberName(tail.slice(0, length));
      candidates = candidates.filter(({ name }) => name.startsWith(prefix));
      if (candidates.length === 0) break;
      best = {
        start: plus.index,
        end: from + length,
        members: candidates.map(({ member }) => member),
      };
    }
    if (best) found.push(best);
  }
  return found;
}

/** A date beside a repeat rule is the first day of the rule. */
function repeatFrom(
  text: string,
  span: InputRange | undefined,
  today: CalendarDate,
  start: CalendarDate,
  order: DateOrder,
): Extract<TaskPart, { kind: 'repeat' }> | null {
  if (!span) return null;
  const value = englishRepeat(
    text.slice(span.start, span.end),
    today,
    order,
    start,
  );
  return value
    ? { start: span.start, end: span.end, kind: 'repeat', value }
    : null;
}

/** The words of one line that are read, with their meaning. */
function createLine(text: string, literal: readonly InputRange[]) {
  const readable = readPart(text);
  const parts: TaskPart[] = [],
    issues: ParseIssue[] = [];
  const occupied: InputRange[] = [...literal];
  const free = (range: InputRange) =>
    !occupied.some((other) => overlaps(range, other));
  const keys = (kind: ParsedValue['kind']) =>
    kind === 'repeat'
      ? ['repeat', 'date']
      : kind === 'relativeTime'
        ? ['date', 'time']
        : [kind];
  const rangeOf = ({ start, end }: InputRange) => ({ start, end });
  return {
    text,
    parts,
    issues,
    free,
    readable,
    find: (grammar: RegExp) =>
      matches(readable, grammar, occupied).filter(
        (span) => !inName(text, span) && !namesDuration(text, span),
      ),
    occupy: (...ranges: readonly InputRange[]) => occupied.push(...ranges),
    /** Adds a part with no check for a second part of its kind. */
    add(range: InputRange, part: ParsedValue) {
      occupied.push(range);
      parts.push({ ...rangeOf(range), ...part });
    },
    accept(range: InputRange, part: ParsedValue) {
      occupied.push(range);
      const conflict = parts.some((p) =>
        keys(p.kind).some((key) => keys(part.kind).includes(key)),
      );
      if (conflict) issues.push({ ...rangeOf(range), reason: 'conflict' });
      else parts.push({ ...rangeOf(range), ...part });
    },
    invalidRepeat: (range: InputRange) =>
      issues.push({ ...rangeOf(range), reason: 'invalid_repeat' }),
  };
}
type Line = ReturnType<typeof createLine>;
type Clock = {
  readonly instant: number;
  readonly zone: string;
  readonly local: { readonly date: string; readonly time: string };
  readonly today: CalendarDate;
  readonly order: DateOrder;
};

/** Reads the assignee. Answers the time zone in which the line is read. */
function readMembers(line: Line, context: TaskParseContext): string {
  let zone = context.timeZone;
  for (const { members, ...span } of memberMatches(
    line.readable,
    context.members,
  )) {
    if (!line.free(span)) continue;
    const choice = context.assigneeChoices?.find(
      (item) => item.start === span.start && item.end === span.end,
    );
    const selected =
      choice && members.find((member) => member.accountId === choice.accountId);
    const member = selected ?? members[0];
    if (!member) continue;
    if (members.length > 1 && !selected) {
      line.occupy(span);
      line.issues.push({
        ...span,
        reason: 'ambiguous_member',
        accounts: members.map((m) => m.accountId),
      });
      continue;
    }
    const first = !line.parts.some((part) => part.kind === 'assignee');
    line.accept(span, { kind: 'assignee', value: member.accountId });
    if (first && member.timeZone) zone = member.timeZone;
  }
  line.occupy(...line.find(phrases.unknownMember));
  return zone;
}

function readRepeats(line: Line, { today, order }: Clock) {
  // A rule that is not valid from today can be valid from a date beside it.
  const pending: InputRange[] = [];
  for (const span of line.find(phrases.repeat)) {
    const rule = englishRepeat(span.text, today, order);
    if (rule) line.accept(span, { kind: 'repeat', value: rule });
    else {
      line.occupy(span);
      pending.push(span);
    }
  }
  const found =
    pending.length > 0 || line.parts.some((part) => part.kind === 'repeat');
  // "every day at 8 until 1 March": the end can stand apart from its rule.
  const ends = line.find(phrases.repeatEnd);
  const ending = found ? ends[0] : undefined;
  if (ending) line.occupy(ending);
  else line.occupy(...ends.filter(({ text }) => !/^for /i.test(text)));
  return { pending, found, ending };
}

function readRelativeTime(line: Line, clock: Clock) {
  for (const span of line.find(phrases.relativeTime)) {
    const instant = clock.instant + relativeMinutes(span.text) * 60_000;
    if (!Number.isFinite(instant) || Math.abs(instant) > 8640000000000000)
      continue;
    const value = floatingTimeAt(instant, clock.zone);
    if (parseCalendarDate(value.date))
      line.accept(span, { kind: 'relativeTime', value });
  }
}

/** Whether the line names a day, so that a bare hour can be its time. */
function namesDay(line: Line, clock: Clock, found: boolean): boolean {
  return (
    found ||
    line
      .find(phrases.date)
      .some((span) => dayOf(span.text.replace(leadWords, ''), clock, undefined))
  );
}

function readTimes(line: Line, clock: Clock, found: boolean) {
  line.occupy(...line.find(phrases.timeRange));
  const dayParts = line
    .find(phrases.dayPart)
    .filter((span) => followsDate(line.text, span.start));
  const hasClock = (dayPart: InputRange) =>
    line
      .find(phrases.time)
      .some((span) => !overlaps(span, dayPart) && englishTime(span.text));
  for (const span of dayParts) {
    const value = englishTime(span.text);
    // "at 8 tomorrow evening" names the hour before the part of the day.
    if (value && (/\d|noon/i.test(span.text) || !hasClock(span)))
      line.accept(span, { kind: 'time', value });
  }
  const night = line.find(phrases.tonight).length ? 'night' : undefined;
  const dated = dayParts.length > 0 || namesDay(line, clock, found);
  for (const span of line.find(phrases.time)) {
    if (!dated && phrases.bareTime.test(span.text)) continue;
    const beside = dayParts.find(line.free);
    const value = englishTime(
      span.text,
      (beside && dayPartOf(beside.text)) ?? night,
    );
    if (!value) continue;
    line.accept(span, { kind: 'time', value });
    if (beside) line.add(beside, { kind: 'time', value });
  }
}

/** The day that a phrase names, for a deadline at the time of the line. */
function dayOf(
  words: string,
  { today, order, local }: Clock,
  time: TaskPart | undefined,
) {
  const day = englishDate(words, today, order);
  const passed =
    day &&
    englishWeekday(words.replace(/^(?:next|this) /i, '')) &&
    formatCalendarDate(day) === local.date &&
    time?.kind === 'time' &&
    time.value <= local.time;
  return passed ? addDays(day, 7) : day;
}

function readDates(
  line: Line,
  clock: Clock,
  { pending, found }: { pending: InputRange[]; found: boolean },
) {
  const { parts } = line;
  const time = parts.find((part) => part.kind === 'time');
  for (const span of line.find(
    found ? phrases.dateAfterRepeat : phrases.date,
  )) {
    const day = dayOf(span.text.replace(leadWords, ''), clock, time);
    if (!day) continue;
    const repeat = parts.findIndex((part) => part.kind === 'repeat');
    const first = !parts.some(
      (part) => part.kind === 'date' || part.kind === 'relativeTime',
    );
    const start = first
      ? repeatFrom(
          line.text,
          repeat >= 0 ? parts[repeat] : pending[0],
          clock.today,
          day,
          clock.order,
        )
      : null;
    if (!start) {
      line.accept(span, { kind: 'date', value: formatCalendarDate(day) });
      continue;
    }
    if (repeat >= 0) parts[repeat] = start;
    else {
      pending.shift();
      parts.push(start);
    }
    line.add(span, { kind: 'date', value: start.value.anchor });
  }
}

function readRepeatEnd(
  line: Line,
  { today, order }: Clock,
  ending: (InputRange & { readonly text: string }) | undefined,
) {
  const index = line.parts.findIndex((part) => part.kind === 'repeat');
  const repeat = line.parts[index];
  if (!ending || repeat?.kind !== 'repeat') return;
  const value = endedRepeat(repeat.value, ending.text, today, order);
  if (!value) {
    line.invalidRepeat(ending);
    return;
  }
  line.parts[index] = { ...repeat, value };
  line.add(ending, { kind: 'repeat', value });
}

/** The words that no part reads. */
function titleOf({ text, parts }: Line): string {
  let title = '',
    last = 0;
  for (const part of parts) {
    title += text.slice(last, part.start);
    last = part.end;
  }
  title = (title + text.slice(last)).replace(/\s+/g, ' ').trim();
  return parts.length
    ? title.replace(/ ?[,;](?= ?[,;]|$)/g, '').replace(/ (?=[,;] )/g, '')
    : title;
}

export function parseTaskInput(text: string, context: TaskParseContext) {
  const line = createLine(text, context.literal ?? []);
  line.occupy(...matches(line.readable, phrases.quote));
  const zone = readMembers(line, context);
  const local = floatingTimeAt(context.instant, zone);
  const today = parseCalendarDate(local.date);
  if (!today)
    throw new RangeError('The reference date is outside the task calendar.');
  const { instant, dateOrder: order } = context;
  const clock: Clock = { instant, zone, local, today, order };
  const repeats = readRepeats(line, clock);
  readRelativeTime(line, clock);
  readTimes(line, clock, repeats.found);
  readDates(line, clock, repeats);
  readRepeatEnd(line, clock, repeats.ending);
  for (const span of repeats.pending) line.invalidRepeat(span);
  for (const span of line.find(phrases.priority)) {
    const value = ([1, 2, 3, 4] as const)[Number(span.text[1]) - 1];
    if (value) line.accept(span, { kind: 'priority', value });
  }
  line.parts.sort((a, b) => a.start - b.start);
  return {
    title: titleOf(line),
    parts: line.parts,
    issues: line.issues.sort((a, b) => a.start - b.start),
  };
}
