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
  englishDate,
  englishWeekday,
  type DateOrder,
} from './english-date.ts';
import {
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
const phrase = (grammar: string) =>
  new RegExp(
    `(?<![\\p{L}\\p{N}_])(?:${grammar})(?![\\p{L}\\p{N}_]|['’]\\p{L})`,
    'giu',
  );
const phrases = {
  quote: phrase('"[^"]+"|“[^”]+”'),
  unknownMember: phrase('\\+[\\p{L}\\p{M}\\p{N}_-]+'),
  repeat: phrase(repeatWords),
  repeatEnd: phrase(repeatEndWords),
  relativeTime: phrase(relativeTimeWords),
  timeRange: phrase(timeRangeWords),
  time: phrase(timeWords),
  dayPart: phrase(dayPartWords),
  date: phrase(`(?:${dateLead} )?${dateWords}`),
  dateAfterRepeat: phrase(`(?:${dateLead} |from )?${dateWords}`),
  priority: phrase('p[1-4]'),
};
const leadWords = new RegExp(`^(?:${dateLead}|from) `, 'i');

function matches(text: string, grammar: RegExp) {
  return Array.from(text.matchAll(grammar), (m) => ({
    start: m.index,
    end: m.index + m[0].length,
    text: m[0],
  }));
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

/** Whether the line has a clock time apart from this part of the day. */
function hasClock(
  text: string,
  dayPart: InputRange,
  free: (range: InputRange) => boolean,
) {
  return matches(text, phrases.time).some(
    (span) =>
      free(span) && !overlaps(span, dayPart) && englishTime(span.text) !== null,
  );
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

export function parseTaskInput(text: string, context: TaskParseContext) {
  const parts: TaskPart[] = [],
    issues: ParseIssue[] = [];
  const occupied: InputRange[] = [...(context.literal ?? [])];
  const free = (range: InputRange) =>
    !occupied.some((other) => overlaps(range, other));
  function accept(range: InputRange, part: ParsedValue) {
    occupied.push(range);
    const keys = (kind: ParsedValue['kind']) =>
      kind === 'repeat'
        ? ['repeat', 'date']
        : kind === 'relativeTime'
          ? ['date', 'time']
          : [kind];
    if (
      parts.some((p) =>
        keys(p.kind).some((key) => keys(part.kind).includes(key)),
      )
    ) {
      issues.push({ start: range.start, end: range.end, reason: 'conflict' });
      return;
    }
    parts.push({ start: range.start, end: range.end, ...part });
  }
  for (const span of matches(text, phrases.quote)) occupied.push(span);
  let zone = context.timeZone;
  for (const { members, ...span } of memberMatches(text, context.members)) {
    if (!free(span)) continue;
    const choice = context.assigneeChoices?.find(
      (item) => item.start === span.start && item.end === span.end,
    );
    const selected =
      choice && members.find((member) => member.accountId === choice.accountId);
    const member = selected ?? members[0];
    if (!member) continue;
    if (members.length > 1 && !selected) {
      occupied.push(span);
      issues.push({
        ...span,
        reason: 'ambiguous_member',
        accounts: members.map((m) => m.accountId),
      });
      continue;
    }
    const first = !parts.some((part) => part.kind === 'assignee');
    accept(span, { kind: 'assignee', value: member.accountId });
    if (first && member.timeZone) zone = member.timeZone;
  }
  for (const span of matches(text, phrases.unknownMember)) {
    if (free(span)) occupied.push(span);
  }
  const local = floatingTimeAt(context.instant, zone);
  const today = parseCalendarDate(local.date);
  if (!today)
    throw new RangeError('The reference date is outside the task calendar.');
  // A rule that is not valid from today can be valid from a date beside it.
  const pending: InputRange[] = [];
  for (const span of matches(text, phrases.repeat)) {
    if (!free(span)) continue;
    const rule = englishRepeat(span.text, today, context.dateOrder);
    if (rule) accept(span, { kind: 'repeat', value: rule });
    else {
      occupied.push(span);
      pending.push(span);
    }
  }
  // "every day at 8 until 1 March": the end can stand apart from its rule.
  const ends = matches(text, phrases.repeatEnd).filter(free);
  const repeats = pending.length > 0 || parts.some((p) => p.kind === 'repeat');
  const ending = repeats ? ends[0] : undefined;
  if (ending) occupied.push(ending);
  else occupied.push(...ends.filter(({ text }) => !/^for /i.test(text)));
  for (const span of matches(text, phrases.relativeTime)) {
    if (!free(span)) continue;
    const instant = context.instant + relativeMinutes(span.text) * 60_000;
    if (!Number.isFinite(instant) || Math.abs(instant) > 8640000000000000)
      continue;
    const value = floatingTimeAt(instant, zone);
    if (parseCalendarDate(value.date))
      accept(span, { kind: 'relativeTime', value });
  }
  occupied.push(...matches(text, phrases.timeRange));
  const dayParts = matches(text, phrases.dayPart).filter(
    (span) => free(span) && followsDate(text, span.start),
  );
  const night = /(?<![\p{L}\p{N}_])tonight(?![\p{L}\p{N}_])/iu.test(text)
    ? 'night'
    : undefined;
  for (const span of dayParts) {
    const value = englishTime(span.text);
    // "at 8 tomorrow evening" names the hour before the part of the day.
    if (!value || (!/\d|noon/i.test(span.text) && hasClock(text, span, free)))
      continue;
    accept(span, { kind: 'time', value });
  }
  for (const span of matches(text, phrases.time)) {
    if (!free(span)) continue;
    const beside = dayParts.find(free);
    const part = beside && /[a-z]+$/i.exec(beside.text)?.[0].toLowerCase();
    const value = englishTime(span.text, part ?? night);
    if (!value) continue;
    accept(span, { kind: 'time', value });
    if (beside) {
      occupied.push(beside);
      parts.push({
        start: beside.start,
        end: beside.end,
        kind: 'time',
        value,
      });
    }
  }
  const time = parts.find((p) => p.kind === 'time');
  for (const span of matches(
    text,
    repeats ? phrases.dateAfterRepeat : phrases.date,
  )) {
    if (!free(span)) continue;
    const words = span.text.replace(leadWords, '');
    let value = englishDate(words, today, context.dateOrder);
    if (!value) continue;
    if (
      englishWeekday(words.replace(/^(?:next|this) /i, '')) &&
      formatCalendarDate(value) === local.date &&
      time?.kind === 'time' &&
      time.value <= local.time
    )
      value = addDays(value, 7);
    const repeat = parts.findIndex((part) => part.kind === 'repeat');
    const first = !parts.some(
      (p) => p.kind === 'date' || p.kind === 'relativeTime',
    );
    const start = first
      ? repeatFrom(
          text,
          repeat >= 0 ? parts[repeat] : pending[0],
          today,
          value,
          context.dateOrder,
        )
      : null;
    if (start) {
      occupied.push(span);
      if (repeat >= 0) parts[repeat] = start;
      else {
        pending.shift();
        parts.push(start);
      }
      parts.push({
        start: span.start,
        end: span.end,
        kind: 'date',
        value: start.value.anchor,
      });
      continue;
    }
    accept(span, { kind: 'date', value: formatCalendarDate(value) });
  }
  const rule = parts.findIndex((part) => part.kind === 'repeat');
  const repeat = parts[rule];
  if (ending && repeat?.kind === 'repeat') {
    const value = endedRepeat(
      repeat.value,
      ending.text,
      today,
      context.dateOrder,
    );
    if (value) {
      parts[rule] = { ...repeat, value };
      parts.push({
        start: ending.start,
        end: ending.end,
        kind: 'repeat',
        value,
      });
    } else
      issues.push({
        start: ending.start,
        end: ending.end,
        reason: 'invalid_repeat',
      });
  }
  for (const span of pending)
    issues.push({ start: span.start, end: span.end, reason: 'invalid_repeat' });
  for (const span of matches(text, phrases.priority)) {
    if (!free(span)) continue;
    const value = ([1, 2, 3, 4] as const)[Number(span.text[1]) - 1];
    if (value) accept(span, { kind: 'priority', value });
  }
  parts.sort((a, b) => a.start - b.start);
  let title = '',
    last = 0;
  for (const part of parts) {
    title += text.slice(last, part.start);
    last = part.end;
  }
  title = (title + text.slice(last)).replace(/\s+/g, ' ').trim();
  return {
    title: parts.length
      ? title.replace(/ ?[,;](?= ?[,;]|$)/g, '').replace(/ (?=[,;] )/g, '')
      : title,
    parts,
    issues: issues.sort((a, b) => a.start - b.start),
  };
}
