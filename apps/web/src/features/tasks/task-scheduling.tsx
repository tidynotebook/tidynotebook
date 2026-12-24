import { lazy, Suspense, useState } from 'react';
import { taskKey } from './completion-feedback.ts';
import type { TaskListModel } from './use-task-list.ts';

const TaskDatePicker = lazy(async () => ({
  default: (await import('./task-date-picker.tsx')).TaskDatePicker,
}));
const TaskRowSwipe = lazy(async () => ({
  default: (await import('./task-row-swipe.tsx')).TaskRowSwipe,
}));

/** The day picker of a row, and the swipe that opens it on a touch screen. */
export function TaskScheduling({ page }: { page: TaskListModel }) {
  const { changes, view, newestTasks } = page;
  const { asked } = changes;
  const [touch] = useState(
    () => window.matchMedia('(any-pointer: coarse)').matches,
  );
  return (
    <>
      {touch && (
        <Suspense fallback={null}>
          <TaskRowSwipe
            open={(key, row) => {
              const task = newestTasks.current.get(key);
              if (task) changes.askDate(task, row);
            }}
          />
        </Suspense>
      )}
      {asked && (
        <Suspense fallback={null}>
          <TaskDatePicker
            key={taskKey(asked.task)}
            request={asked}
            zone={view.zoneOf(asked.task)}
            close={changes.closeDate}
            choose={(date) => void changes.reschedule(asked.task, date)}
          />
        </Suspense>
      )}
    </>
  );
}
