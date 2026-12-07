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

function unclaimed<T extends Range>(
  items: readonly T[],
  line: string,
  base: readonly T[],
  baseLine: string,
  tag: (item: T) => string,
): T[] {
  const left = new Map<string, number>();
  for (const item of base) {
    const key = tag(item) + baseLine.slice(item.start, item.end).toLowerCase();
    left.set(key, (left.get(key) ?? 0) + 1);
  }
  return items.filter((item) => {
    const key = tag(item) + line.slice(item.start, item.end).toLowerCase();
    const count = left.get(key) ?? 0;
    if (count === 0) return true;
    left.set(key, count - 1);
    return false;
  });
}

/**
 * Keeps the parts that the person typed while editing. Words that were
 * already in the saved title, such as "tomorrow" in "Plan tomorrow's
 * talk", stay title text and change no field.
 */
export function typedParts<
  P extends Range & { readonly kind: string },
  I extends Range & { readonly reason: string },
>(parsed: Parse<P, I>, line: string, saved: Parse<P, I>, savedLine: string) {
  const parts = unclaimed(
    parsed.parts,
    line,
    saved.parts,
    savedLine,
    (part) => part.kind + ':',
  );
  const issues = unclaimed(
    parsed.issues,
    line,
    saved.issues,
    savedLine,
    (issue) => issue.reason + ':',
  );
  let title = '',
    last = 0;
  for (const part of parts) {
    title += line.slice(last, part.start);
    last = part.end;
  }
  title = (title + line.slice(last)).replace(/\s+/g, ' ').trim();
  return { ...parsed, parts, issues, title };
}
