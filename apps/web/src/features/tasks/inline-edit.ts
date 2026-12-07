import type { Task, TaskFields } from '@notesapp/core';
import type { TaskDue, TaskRepeat } from '@notesapp/api-client';
import { writableRepeat } from './input.ts';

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
    ...(title && title !== task.title ? { title } : {}),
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

type Range = { readonly start: number; readonly end: number };
type Parse<P extends Range & { readonly kind: string }, I extends Range> = {
  readonly title: string;
  readonly parts: readonly P[];
  readonly issues: readonly I[];
};

/**
 * The ranges of `base` in `baseLine` that the edit left unchanged, at their
 * place in `line`. The edit is the text between the common prefix and the
 * common suffix.
 */
function unchanged(
  base: readonly Range[],
  line: string,
  baseLine: string,
): Range[] {
  const shortest = Math.min(line.length, baseLine.length);
  let prefix = 0;
  while (prefix < shortest && line[prefix] === baseLine[prefix]) prefix += 1;
  let suffix = 0;
  while (
    suffix < shortest - prefix &&
    line[line.length - 1 - suffix] === baseLine[baseLine.length - 1 - suffix]
  )
    suffix += 1;
  const shift = line.length - baseLine.length;
  return base.flatMap((range) =>
    range.end <= prefix
      ? [{ start: range.start, end: range.end }]
      : range.start >= baseLine.length - suffix
        ? [{ start: range.start + shift, end: range.end + shift }]
        : [],
  );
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
