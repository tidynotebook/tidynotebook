import {
  lazy,
  Suspense,
  useState,
  type ComponentProps,
  type ComponentType,
} from 'react';
import { taskKey } from './completion-feedback.ts';
import type { TaskRowSwipe } from './task-row-swipe.tsx';
import type { TaskListModel } from './use-task-list.ts';

type Swipe = ComponentType<ComponentProps<typeof TaskRowSwipe>>;

// The menu and the keys do the same, so the list works without the swipe.
const RowSwipe = lazy(() =>
  import('./task-row-swipe.tsx').then(
    ({ TaskRowSwipe }): { default: Swipe } => ({ default: TaskRowSwipe }),
    (): { default: Swipe } => ({ default: () => null }),
  ),
);

/** The day picker of a row, and the swipe that opens it on a touch screen. */
export function TaskScheduling({ page }: { page: TaskListModel }) {
  const { changes, picks, view, newestTasks } = page;
  const { asked } = changes;
  const [touch] = useState(
    () => window.matchMedia('(any-pointer: coarse)').matches,
  );
  return (
    <>
      {touch && (
        <Suspense fallback={null}>
          <RowSwipe
            open={(key, row) => {
              const task = newestTasks.current.get(key);
              if (task) changes.askDate([task], row);
            }}
          />
        </Suspense>
      )}
      {asked?.tasks[0] && (
        <asked.Picker
          key={taskKey(asked.tasks[0])}
          request={asked}
          zone={view.zoneOf(asked.tasks[0])}
          close={changes.closeDate}
          choose={(date) =>
            void changes.reschedule(
              // Another person can take a picked task out of the list.
              asked.tasks.length > 1
                ? asked.tasks.filter(picks.has)
                : asked.tasks,
              date,
            )
          }
        />
      )}
    </>
  );
}
