import { useRef, useState } from 'react';
import type { Task } from '@tidynotebook/core';
import type { StepChange } from '../../lib/task-steps.ts';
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
    change: (changes: ReturnType<typeof createTaskChanges>) => Promise<void>,
  ) =>
    inTurn(async () => {
      try {
        // The message must be there when the change is saved.
        const [{ createTaskChanges }] = await Promise.all([
          import('./task-changes.ts'),
          import('./change-toast.tsx'),
        ]);
        await change(createTaskChanges(ports, inTurn));
      } catch {
        ports.fail();
      }
    });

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
    reschedule: (tasks: readonly Task[], date: string | null) =>
      run((changes) => changes.reschedule(tasks, date)),
    prioritize: (tasks: readonly Task[], priority: Task['priority']) =>
      run((changes) => changes.prioritize(tasks, priority)),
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
    ) => run((changes) => changes.complete(tasks, closed)),
    moveToToday: (tasks: readonly Task[]) =>
      run((changes) => changes.moveToToday(tasks)),
    trash: (
      tasks: readonly Task[],
      opener: Element | null,
      closed: (tasks: readonly Task[]) => void,
    ) => {
      const row = opener?.closest<HTMLElement>('[data-task-row]') ?? null;
      return run((changes) => changes.trash(tasks, row, closed));
    },
  };
}
