import { useState } from 'react';
import type { Task } from '@tidynotebook/core';
import type { createTaskChanges, TaskChangePorts } from './task-changes.ts';

/** The task that waits for its new day, and the control that asked for it. */
export type DateRequest = {
  readonly task: Task;
  readonly opener: HTMLElement | null;
};

export type TaskChangeActions = ReturnType<typeof useTaskChanges>;

/** The changes from a row or a heading. Their code loads with the first one. */
export function useTaskChanges(ports: TaskChangePorts) {
  const [asked, setAsked] = useState<DateRequest | null>(null);

  async function run(
    change: (changes: ReturnType<typeof createTaskChanges>) => Promise<void>,
  ) {
    try {
      const { createTaskChanges } = await import('./task-changes.ts');
      await change(createTaskChanges(ports));
    } catch {
      ports.fail();
    }
  }

  return {
    asked,
    askDate: (task: Task, opener: Element | null) => {
      setAsked({
        task,
        opener: opener instanceof HTMLElement ? opener : null,
      });
    },
    closeDate: () => setAsked(null),
    reschedule: (task: Task, date: string | null) =>
      run((changes) => changes.reschedule(task, date)),
    prioritize: (task: Task, priority: Task['priority']) =>
      run((changes) => changes.prioritize(task, priority)),
    moveToToday: (tasks: readonly Task[]) =>
      run((changes) => changes.moveToToday(tasks)),
    trash: (task: Task, opener: Element | null, closed: () => void) => {
      const row = opener?.closest<HTMLElement>('[data-task-row]') ?? null;
      return run((changes) => changes.trash(task, row, closed));
    },
  };
}
