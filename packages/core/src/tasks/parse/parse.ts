import {
  addDays,
  formatCalendarDate,
  parseCalendarDate,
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
  readonly keep: readonly InputRange[];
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
        `(?<![\\p{L}\\p{N}_])(?:${grammar})(?![\\p{L}\\p{N}_])`,
        'giu',
      ),
    ),
    (m) => ({ start: m.index, end: m.index + m[0].length, text: m[0] }),
  );
}
const escapePattern = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const timeWords =
  '(?:at )?(?:noon|[0-9]{1,2}:[0-9]{2}(?: ?(?:am|pm))?|[0-9]{1,2} ?(?:am|pm))';

export function parseTaskInput(text: string, context: TaskParseContext) {
  const parts: TaskPart[] = [],
    issues: ParseIssue[] = [];
  const occupied: InputRange[] = [...context.keep];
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
  const names = [
    ...new Set(context.members.map((m) => m.name.trim()).filter(Boolean)),
  ].sort((a, b) => b.length - a.length);
  if (names.length)
    for (const span of matches(
      text,
      '\\+(?:' + names.map(escapePattern).join('|') + ')',
    )) {
      if (!free(span)) continue;
      const members = context.members.filter(
        (m) => m.name.trim().toLowerCase() === span.text.slice(1).toLowerCase(),
      );
      const [member] = members;
      if (!member) continue;
      if (members.length > 1) {
        occupied.push(span);
        issues.push({
          start: span.start,
          end: span.end,
          reason: 'ambiguous_member',
          accounts: members.map((m) => m.accountId),
        });
        continue;
      }
      const first = !parts.some((part) => part.kind === 'assignee');
      accept(span, { kind: 'assignee', value: member.accountId });
      if (first && member.timeZone) zone = member.timeZone;
    }
  for (const span of matches(text, '\\+[\\p{L}\\p{N}_-]+')) {
    if (free(span)) occupied.push(span);
  }
  const local = floatingTimeAt(context.instant, zone);
  const today = parseCalendarDate(local.date);
  if (!today)
    throw new RangeError('The reference date is outside the task calendar.');
  for (const span of matches(text, repeatWords)) {
    if (!free(span)) continue;
    const rule = englishRepeat(span.text, today, context.dateOrder);
    if (rule) accept(span, { kind: 'repeat', value: rule });
    else {
      occupied.push(span);
      issues.push({
        start: span.start,
        end: span.end,
        reason: 'invalid_repeat',
      });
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
      englishWeekday(span.text) &&
      formatCalendarDate(value) === local.date &&
      time?.kind === 'time' &&
      time.value <= local.time
    )
      value = addDays(value, 7);
    accept(span, { kind: 'date', value: formatCalendarDate(value) });
  }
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
