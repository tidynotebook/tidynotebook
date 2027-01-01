import { useRef, useState } from 'react';
import type { Task } from '@tidynotebook/core';
import type { StepChange } from '../../lib/task-steps.ts';
import { slowChangeMs } from './use-change-notice.ts';
import { counted } from './lists.ts';
import type { SavedEdit } from './task-edits.ts';
import type { InTurn, TaskChangePorts } from './task-change-steps.ts';
import type { createTaskChanges } from './task-changes.ts';
import type { TaskDatePicker } from './task-date-picker.tsx';

/** The tasks that wait for their new day, and the control that asked for it. */
export type DateRequest = {
  readonly tasks: readonly Task[];
  readonly opener: HTMLElement | null;
  readonly Picker: typeof TaskDatePicker;
};

export type TaskChangeActions = ReturnType<typeof useTaskChanges>;

/** The changes from a row or a heading. Their code loads with the first one. */
export function useTaskChanges(ports: TaskChangePorts) {
  const [asked, setAsked] = useState<DateRequest | null>(null);

  const last = useRef<Promise<unknown>>(Promise.resolve());

  const inTurn: InTurn = (work) => {
    const result = last.current.then(work);
    last.current = result.catch(() => undefined);
    return result;
  };

  const run = (
    change: (
      changes: ReturnType<typeof createTaskChanges>,
    ) => Promise<void> | void,
    count = 1,
  ) => {
    let hide: (() => void) | undefined;
    const slow = setTimeout(() => {
      if (count > 1) hide = ports.showRunning(`Changing ${counted(count)}…`);
    }, slowChangeMs);
    return inTurn(async () => {
      try {
        // The message must be there when the change is saved.
        const [{ createTaskChanges }] = await Promise.all([
          import('./task-changes.ts'),
          import('./change-toast.tsx'),
        ]);
        await change(createTaskChanges(ports, inTurn));
      } catch {
        ports.fail();
      } finally {
        clearTimeout(slow);
        hide?.();
      }
    });
  };

  return {
    asked,
    askDate: (tasks: readonly Task[], opener: Element | null) => {
      import('./task-date-picker.tsx').then(
        ({ TaskDatePicker }) =>
          setAsked({
            tasks,
            opener: opener instanceof HTMLElement ? opener : null,
            Picker: TaskDatePicker,
          }),
        () =>
          ports.fail(
            'The dates could not load. Check the connection and try again.',
          ),
      );
    },
    closeDate: () => setAsked(null),
    moved: (edit: SavedEdit, list: string) =>
      run((changes) => changes.moved(edit, list)),
    reopened: (task: Task, list: string) =>
      run((changes) => changes.reopened(task, list)),
    reschedule: (tasks: readonly Task[], date: string | null) =>
      run((changes) => changes.reschedule(tasks, date), tasks.length),
    prioritize: (tasks: readonly Task[], priority: Task['priority']) =>
      run((changes) => changes.prioritize(tasks, priority), tasks.length),
    /** Changes the description. Answers the reason after a failure. */
    async describe(task: Task, change: (description: string) => StepChange) {
      const result: { saved: StepChange | string } = {
        saved: 'The change could not be saved on this device.',
      };
      await run(async (changes) => {
        result.saved = await changes.describe(task, change);
      });
      return result.saved;
    },
    complete: (
      tasks: readonly Task[],
      closed: (tasks: readonly Task[]) => void,
    ) => run((changes) => changes.complete(tasks, closed), tasks.length),
    moveToToday: (tasks: readonly Task[]) =>
      run((changes) => changes.moveToToday(tasks), tasks.length),
    trash: (
      tasks: readonly Task[],
      opener: Element | null,
      closed: (tasks: readonly Task[]) => void,
    ) => {
      const row = opener?.closest<HTMLElement>('[data-task-row]') ?? null;
      return run((changes) => changes.trash(tasks, row, closed), tasks.length);
    },
  };
}
