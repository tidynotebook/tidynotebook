import { useMemo } from 'react';
import type { Task, TaskCompletion, TaskListSort } from '@tidynotebook/core';
import type { CompletionFeedback } from './completion-feedback.ts';
import { countForList, type TaskListId } from './lists.ts';
import {
  knownTaskRecords,
  openTaskRows,
  taskListRows,
} from './task-list-rows.ts';

const noOlder: readonly { task: Task; completion: TaskCompletion }[] = [];

/**
 * The rows of a list. A list draws at each key press and each move of the
 * focus, so the sorted rows are kept until something that they depend on
 * changes.
 */
export function useTaskRows({
  list,
  tasks,
  completions,
  older = noOlder,
  attempts,
  account,
  now,
  zone,
  zoneOf,
  sort,
  spaces,
}: {
  list: TaskListId;
  tasks: readonly Task[];
  completions: readonly TaskCompletion[];
  older?: typeof noOlder | undefined;
  /** Changes in place, so the rows of a completion are never kept. */
  attempts: CompletionFeedback['attempts'];
  account: string;
  now: number;
  zone: string;
  zoneOf: (task: Task) => string;
  sort: TaskListSort;
  /** The workspaces of the person, for a list with the tasks of all. */
  spaces: ReadonlyMap<string, unknown> | undefined;
}) {
  const known = useMemo(
    () => knownTaskRecords(tasks, completions, older),
    [tasks, completions, older],
  );
  const order = useMemo(
    () => ({ list, known, account, now, zone, zoneOf, sort }),
    [list, known, account, now, zone, zoneOf, sort],
  );
  const open = useMemo(() => openTaskRows(order), [order]);
  return { known, ...taskListRows(order, open, attempts, spaces) };
}

/** The number that the sidebar shows for a list, or `null` for none. */
export function useTaskCount({
  list,
  loading,
  tasks,
  account,
  now,
  zoneOf,
}: {
  list: TaskListId;
  loading: boolean;
  tasks: readonly Task[];
  account: string;
  now: number;
  zoneOf: (task: Task) => string;
}) {
  return useMemo(
    () =>
      list === 'completed' || loading
        ? null
        : countForList(list, tasks, account, now, zoneOf),
    [list, loading, tasks, account, now, zoneOf],
  );
}
