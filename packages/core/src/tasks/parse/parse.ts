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
  dateWords,
  englishDate,
  englishTime,
  englishWeekday,
  type DateOrder,
} from './english-date.ts';
import { englishRepeat, repeatWords } from './english-repeat.ts';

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
function matches(text: string, grammar: string) {
  return Array.from(
    text.matchAll(
      new RegExp(
        `(?<![\\p{L}\\p{N}_])(?:${grammar})(?![\\p{L}\\p{N}_]|['’]\\p{L})`,
        'giu',
      ),
    ),
    (m) => ({ start: m.index, end: m.index + m[0].length, text: m[0] }),
  );
}
const timeWords =
  '(?:at )?(?:noon|[0-9]{1,2}:[0-9]{2}(?: ?(?:am|pm))?|[0-9]{1,2} ?(?:am|pm))';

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
  for (const span of matches(text, '\\+[\\p{L}\\p{M}\\p{N}_-]+')) {
    if (free(span)) occupied.push(span);
  }
  const local = floatingTimeAt(context.instant, zone);
  const today = parseCalendarDate(local.date);
  if (!today)
    throw new RangeError('The reference date is outside the task calendar.');
  // A rule that is not valid from today can be valid from a date beside it.
  const pending: InputRange[] = [];
  for (const span of matches(text, repeatWords)) {
    if (!free(span)) continue;
    const rule = englishRepeat(span.text, today, context.dateOrder);
    if (rule) accept(span, { kind: 'repeat', value: rule });
    else {
      occupied.push(span);
      pending.push(span);
    }
  }
  for (const span of matches(text, 'in [0-9]+ hours?')) {
    if (!free(span)) continue;
    const instant = context.instant + Number(span.text.split(' ')[1]) * 3600000;
    if (!Number.isFinite(instant) || Math.abs(instant) > 8640000000000000)
      continue;
    const value = floatingTimeAt(instant, zone);
    if (parseCalendarDate(value.date))
      accept(span, { kind: 'relativeTime', value });
  }
  for (const span of matches(text, timeWords)) {
    if (!free(span)) continue;
    const value = englishTime(span.text);
    if (value) accept(span, { kind: 'time', value });
  }
  const time = parts.find((p) => p.kind === 'time');
  for (const span of matches(text, dateWords)) {
    if (!free(span)) continue;
    let value = englishDate(span.text, today, context.dateOrder);
    if (!value) continue;
    if (
      englishWeekday(span.text.replace(/^(?:next|this) /i, '')) &&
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
  for (const span of pending)
    issues.push({ start: span.start, end: span.end, reason: 'invalid_repeat' });
  for (const span of matches(text, 'p[1-4]')) {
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
  return {
    title: (title + text.slice(last)).replace(/\s+/g, ' ').trim(),
    parts,
    issues: issues.sort((a, b) => a.start - b.start),
  };
}
