import type { Task } from './model.ts';

import type { TaskListSort } from './sort-choice.ts';

function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function compareOptional<T>(
  a: T | null,
  b: T | null,
  compare: (a: T, b: T) => number,
  descending: boolean,
): number {
  if (a === null) return b === null ? 0 : 1;
  if (b === null) return -1;
  return descending ? compare(b, a) : compare(a, b);
}

const compareNumbers = (a: number, b: number) => a - b;
let titleOrder: Intl.Collator | undefined;

function compareTitles(a: string, b: string): number {
  titleOrder ??= new Intl.Collator(undefined, {
    sensitivity: 'base',
    numeric: true,
  });
  return titleOrder.compare(a, b);
}

function deadline(task: Task): string | null {
  return task.due ? `${task.due.date}T${task.due.time ?? '24:00'}` : null;
}

function compareAdded(a: string, b: string): number {
  const millis = Date.parse(a) - Date.parse(b);
  if (millis) return millis;
  return (
    Number(a.match(/\.\d+/)?.[0] ?? 0) - Number(b.match(/\.\d+/)?.[0] ?? 0)
  );
}

function compareChoice(a: Task, b: Task, sort: TaskListSort): number {
  switch (sort) {
    case 'default':
      return (
        compareOptional(deadline(a), deadline(b), compareText, false) ||
        a.priority - b.priority
      );
    case 'deadline-asc':
    case 'deadline-desc':
      return compareOptional(
        deadline(a),
        deadline(b),
        compareText,
        sort === 'deadline-desc',
      );
    case 'priority-asc':
    case 'priority-desc':
      return compareOptional(
        a.priority === 4 ? null : a.priority,
        b.priority === 4 ? null : b.priority,
        compareNumbers,
        sort === 'priority-desc',
      );
    case 'added-asc':
    case 'added-desc':
      return compareOptional(
        a.createdAt ?? null,
        b.createdAt ?? null,
        compareAdded,
        sort === 'added-desc',
      );
    case 'title-asc':
      return compareTitles(a.title, b.title);
    case 'title-desc':
      return compareTitles(b.title, a.title);
  }
}

export function compareTasks(a: Task, b: Task, sort: TaskListSort): number {
  return (
    compareChoice(a, b, sort) ||
    compareOptional(
      a.createdAt ?? null,
      b.createdAt ?? null,
      compareAdded,
      false,
    ) ||
    compareText(a.id, b.id) ||
    compareText(a.workspaceId, b.workspaceId)
  );
}
