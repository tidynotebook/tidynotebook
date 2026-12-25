import { useLayoutEffect, useRef } from 'react';
import { Button, Notice } from '@tidynotebook/ui';
import type { FailedTask } from './add-task.ts';
import { strandTask, wordsOfTasks } from './unsaved-tasks.ts';

/** The tasks that the device could not save. They never go into the field, where the person types. */
export function FailedTasks({
  tasks,
  retry,
}: {
  tasks: readonly FailedTask[];
  /** Forgets the tasks, which save again. */
  retry: () => void;
}) {
  const kept = useRef(tasks);
  useLayoutEffect(() => {
    kept.current = tasks;
  });
  // The line can close, or the list can change.
  useLayoutEffect(() => () => kept.current.forEach(strandTask), []);
  if (!tasks.length) return null;
  return (
    <Notice
      tone="problem"
      message={`Not saved on this device: ${wordsOfTasks(tasks)}.`}
    >
      <Button
        variant="secondary"
        size="compact"
        onClick={() => {
          retry();
          for (const { again } of tasks) again();
        }}
      >
        Try again
      </Button>
    </Notice>
  );
}
