import { useState } from 'react';
import type { Task } from '@tidynotebook/core';
import {
  actionTargets,
  emptySelection,
  keepVisible,
  selectAll,
  selectRange,
  toggleRow,
} from '../../lib/tree-selection.ts';
import { taskKey } from './completion-feedback.ts';
import type { TaskGroups } from './task-list-rows.ts';

/**
 * The tasks that a person picked to change them together. The rules are the
 * ones of the sidebar tree. Only an open task that this person can change is
 * in the set, and a task that leaves the list leaves the set.
 */
export function useTaskPicks(
  groups: TaskGroups,
  readOnly: (task: Task) => boolean,
) {
  const [kept, setKept] = useState(emptySelection);
  const tasks = new Map(
    groups.flatMap(([, rows]) =>
      rows.flatMap(({ task, completion }) =>
        completion || task.state !== 'open' || readOnly(task)
          ? []
          : [[taskKey(task), task] as const],
      ),
    ),
  );
  const order = [...tasks.keys()];
  const selection = keepVisible(kept, order);
  if (selection !== kept) setKept(selection);
  const inOrder = (key: string | null | undefined) =>
    key && tasks.has(key) ? key : null;
  const tasksOf = (keys: Iterable<string>) =>
    [...keys].flatMap((key) => tasks.get(key) ?? []);

  return {
    count: selection.keys.size,
    has: (task: Task) => selection.keys.has(taskKey(task)),
    /** The picked tasks, in the order of the list. */
    tasks: () => tasksOf(order.filter((key) => selection.keys.has(key))),
    /** The tasks that an action from the row of `task` changes. */
    targets(task: Task): readonly Task[] {
      return selection.keys.has(taskKey(task))
        ? tasksOf(actionTargets(selection, order, taskKey(task)))
        : [task];
    },
    /** `current` is the task whose details show. The first pick adds it. */
    toggle: (task: Task, current?: string | null) =>
      setKept(toggleRow(selection, taskKey(task), inOrder(current))),
    /** Picks from the first pick, or from `from`, to the row with `key`. */
    range(key: string, from: string | null | undefined) {
      if (tasks.has(key))
        setKept(selectRange(selection, order, key, inOrder(from)));
    },
    all: () => setKept(selectAll(order)),
    clear: () => setKept(emptySelection),
  };
}

export type TaskPicks = ReturnType<typeof useTaskPicks>;
