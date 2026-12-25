import {
  addDays,
  formatCalendarDate,
  parseCalendarDate,
  type Task,
  type TaskFields,
} from '@tidynotebook/core';
import type {
  TaskDue,
  TaskRepeat,
  UpdateTaskInput,
} from '@tidynotebook/api-client';
import { writableRepeat } from './input.ts';

export type EditFields = Extract<
  UpdateTaskInput['command'],
  { kind: 'edit' }
>['fields'];

export type TaskRowFields = {
  readonly title: string;
  readonly description: string;
  readonly due: TaskDue | null;
  readonly priority: TaskFields['priority'];
  readonly assigneeId: string | null;
  readonly repeat: TaskRepeat | null;
};

function stable(value: unknown): string {
  return JSON.stringify(value, (_key, item: unknown) =>
    item && typeof item === 'object' && !Array.isArray(item)
      ? Object.fromEntries(
          Object.entries(item).toSorted(([a], [b]) => a.localeCompare(b)),
        )
      : item,
  );
}

function sameDue(left: TaskDue | null, right: TaskDue | null): boolean {
  return (
    (left?.date ?? '') === (right?.date ?? '') &&
    (left?.time ?? '') === (right?.time ?? '')
  );
}

/**
 * The fields of one edit command that change the task, or `undefined` when
 * the row editor changed nothing.
 */
export function taskEditFields(
  task: Task,
  next: TaskRowFields,
): Partial<TaskRowFields> | undefined {
  const title = next.title.replace(/[\r\n]+/g, ' ').trim();
  const assigneeId = next.assigneeId || null;
  const repeat = task.repeat ? writableRepeat(task.repeat) : null;
  const fields: Partial<TaskRowFields> = {
    ...(next.title !== task.title && title && title !== task.title
      ? { title }
      : {}),
    ...(next.description !== task.description
      ? { description: next.description }
      : {}),
    ...(!sameDue(task.due, next.due) ? { due: next.due } : {}),
    ...(next.priority !== task.priority ? { priority: next.priority } : {}),
    ...(assigneeId !== task.assigneeId ? { assigneeId } : {}),
    ...(stable(repeat) !== stable(next.repeat) ? { repeat: next.repeat } : {}),
  };
  return Object.keys(fields).length ? fields : undefined;
}

/** Whether a newer copy of the task changed a field that the draft changes. */
export function editsChangedField(
  edited: Partial<TaskRowFields>,
  from: Task,
  to: Task,
): boolean {
  const changed = taskEditFields(from, {
    ...to,
    repeat: to.repeat ? writableRepeat(to.repeat) : null,
  });
  return !!changed && Object.keys(edited).some((field) => field in changed);
}

type Range = { readonly start: number; readonly end: number };
type Parse<P extends Range & { readonly kind: string }, I extends Range> = {
  readonly title: string;
  readonly parts: readonly P[];
  readonly issues: readonly I[];
};

/** The ranges of a line that an edit left unchanged, at their new place. */
export function keptRanges<R extends Range>(
  ranges: readonly R[],
  before: string,
  after: string,
): R[] {
  const offset = after.length - before.length;
  return ranges.flatMap((range) => {
    if (after.slice(0, range.end) === before.slice(0, range.end))
      return [range];
    const start = range.start + offset;
    return start >= 0 && after.slice(start) === before.slice(range.start)
      ? [{ ...range, start, end: range.end + offset }]
      : [];
  });
}

/** Longer lines compare by their common prefix and suffix only. */
const alignLimit = 250_000;

type Token = { readonly text: string; readonly start: number };

/**
 * The words, the spaces and the punctuation of a line, in order. Punctuation
 * is its own token, so `today` stays the same word in `today!`.
 */
function tokens(line: string): Token[] {
  return Array.from(
    line.matchAll(/\s+|[\p{L}\p{N}_']+|[^\s\p{L}\p{N}_']+/gu),
    (match) => ({
      text: match[0],
      start: match.index,
    }),
  );
}

/**
 * For each character of `before`, its place in `after` when a longest common
 * subsequence of whole words and spaces keeps it, or -1. Whole words keep a
 * saved word from matching letters of a new word, such as `to` in
 * `together`. Lines past the limit keep only their common prefix and suffix.
 */
function alignment(before: string, after: string): Int32Array {
  const x = tokens(before),
    y = tokens(after);
  const n = x.length,
    m = y.length;
  const place = new Int32Array(before.length).fill(-1);
  const keep = (a: number, b: number) => {
    const from = x[a],
      to = y[b];
    if (!from || !to) return;
    for (let index = 0; index < from.text.length; index += 1)
      place[from.start + index] = to.start + index;
  };
  const same = (a: number, b: number) => x[a]?.text === y[b]?.text;
  if (n * m > alignLimit) {
    let prefix = 0;
    while (prefix < Math.min(n, m) && same(prefix, prefix)) {
      keep(prefix, prefix);
      prefix += 1;
    }
    for (
      let suffix = 1;
      suffix <= Math.min(n, m) - prefix && same(n - suffix, m - suffix);
      suffix += 1
    )
      keep(n - suffix, m - suffix);
    return place;
  }
  const lengths = new Int32Array((n + 1) * (m + 1));
  for (let a = n - 1; a >= 0; a -= 1)
    for (let b = m - 1; b >= 0; b -= 1)
      lengths[a * (m + 1) + b] = same(a, b)
        ? (lengths[(a + 1) * (m + 1) + b + 1] ?? 0) + 1
        : Math.max(
            lengths[(a + 1) * (m + 1) + b] ?? 0,
            lengths[a * (m + 1) + b + 1] ?? 0,
          );
  let a = 0,
    b = 0;
  while (a < n && b < m) {
    if (same(a, b)) {
      keep(a, b);
      a += 1;
      b += 1;
    } else if (
      (lengths[(a + 1) * (m + 1) + b] ?? 0) >=
      (lengths[a * (m + 1) + b + 1] ?? 0)
    )
      a += 1;
    else b += 1;
  }
  return place;
}

/**
 * The ranges of `base` in `baseLine` that the edit left unchanged, at their
 * place in `line`. A range is unchanged when every character keeps its place
 * next to its neighbours, even when the person changed other parts of the
 * line.
 */
function unchanged(
  base: readonly Range[],
  line: string,
  baseLine: string,
): Range[] {
  const place = alignment(baseLine, line);
  return base.flatMap((range) => {
    const start = place[range.start] ?? -1;
    if (start < 0) return [];
    for (let index = range.start + 1; index < range.end; index += 1)
      if (place[index] !== start + index - range.start) return [];
    return [{ start, end: start + range.end - range.start }];
  });
}

/**
 * Parses the parts that the person typed while editing. Words that were
 * already in the saved title, such as "today" in "Take a walk today", stay
 * title text: they change no field and do not block a new part, so the
 * second parse reads them as literal ranges. A word that the person extends,
 * such as "friday" to "next friday", is read again.
 */
export function typedParts<
  P extends Range & { readonly kind: string },
  I extends Range & { readonly reason: string },
>(
  parse: (text: string, literal: readonly Range[]) => Parse<P, I>,
  line: string,
  savedLine: string,
): Parse<P, I> {
  const first = parse(line, []);
  const saved = parse(savedLine, []);
  const literal = unchanged(
    [...saved.parts, ...saved.issues],
    line,
    savedLine,
  ).filter(
    (range) =>
      !first.parts.some(
        (part) =>
          part.start <= range.start &&
          part.end >= range.end &&
          part.end - part.start > range.end - range.start,
      ),
  );
  return literal.length ? parse(line, literal) : first;
}

const weekdayPhrase =
  /^(?:(?:due|starting|beginning|by|on|for|from|@)\s+)*(?:this\s+)?(?:mon|tue|wed|thu|fri|sat|sun)[a-z]*$/i;

/**
 * The date of a typed weekday with the deadline time that the task keeps. On
 * that weekday, after the time, the deadline moves on a week, as it does
 * for a weekday typed with a time.
 */
export function rollPastWeekday(
  text: string,
  date: string,
  time: string,
  now: { readonly date: string; readonly time: string },
): string {
  if (!weekdayPhrase.test(text.trim()) || date !== now.date || time > now.time)
    return date;
  const day = parseCalendarDate(date);
  return day ? formatCalendarDate(addDays(day, 7)) : date;
}

/** The fields of an open edit to keep, or `undefined` with no change. */
export function keptFields(
  original: Pick<Task, 'title'>,
  line: string,
  edited: EditFields | undefined,
): EditFields | undefined {
  // The line as typed, because no later step reads its date words again.
  const title = line.trim();
  return title && title !== original.title.trim()
    ? { ...edited, title }
    : edited;
}

/** The words of an open new task to keep, or `undefined` with no words. */
export function keptWords(line: string, description: string) {
  const title = line.trim();
  return title || description.trim()
    ? { title: title || 'New task', description }
    : undefined;
}
