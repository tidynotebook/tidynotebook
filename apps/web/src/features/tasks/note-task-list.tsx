import { Link } from 'react-router';
import type { Task } from '@tidynotebook/core';
import {
  Inline,
  RowPriority,
  Stack,
  focusOutline,
  rowClassName,
} from '@tidynotebook/ui';
import { taskDeadlineList } from './lists.ts';
import { TaskCheck, TaskFacts } from './task-facts.tsx';
import { taskPath } from './task-path.ts';
import type { NoteCompletion } from './use-note-completion.ts';
import type { useTasks } from './use-tasks.ts';

/** Tasks beside a note, which a person can complete and reopen there. */
export function NoteTaskList({
  tasks,
  fromNote,
  view,
  now,
  workspaceId,
  completion,
  changing,
}: {
  readonly tasks: readonly Task[];
  /** The tasks come from the open note, so the rows do not name it. */
  readonly fromNote: boolean;
  readonly view: ReturnType<typeof useTasks>;
  readonly now: number;
  readonly workspaceId: string;
  readonly completion: NoteCompletion;
  readonly changing: (taskId: string) => void;
}) {
  return (
    <ul className="list-none">
      {tasks.map((task) => {
        const done = task.state === 'completed';
        return (
          <li
            key={task.id}
            className={rowClassName({ density: 'task', contentEdge: true })}
          >
            <Inline gap={2} align="start" className="w-full min-w-0">
              <TaskCheck
                task={task}
                completed={done}
                checking={completion.checking(task)}
                disabled={
                  view.role === 'viewer' ||
                  (done && !completion.completionOf(task))
                }
                change={() => {
                  changing(task.id);
                  void completion.change(task);
                }}
              />
              <Stack gap={0.5} className="min-w-0 flex-1">
                <Link
                  to={taskPath(
                    workspaceId,
                    taskDeadlineList(task, now, view.zoneOf(task)) ??
                      'completed',
                    task.id,
                  )}
                  className={`rounded-sm wrap-anywhere ${done ? 'text-muted line-through' : 'text-strong'} ${focusOutline}`}
                >
                  {task.title}
                </Link>
                {!done && (
                  <TaskFacts
                    task={fromNote ? { ...task, source: null } : task}
                    now={now}
                    zone={view.zoneOf(task)}
                    displayZone={view.zone}
                    overdueGroup={false}
                  />
                )}
              </Stack>
              <RowPriority priority={done ? 4 : task.priority} />
            </Inline>
          </li>
        );
      })}
    </ul>
  );
}
