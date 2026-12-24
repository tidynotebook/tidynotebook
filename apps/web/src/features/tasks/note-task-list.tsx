import { Link } from 'react-router';
import { generateUUID, type Task } from '@tidynotebook/core';
import type { LocalStore } from '@tidynotebook/sync';
import { Inline, Stack, focusOutline, rowClassName } from '@tidynotebook/ui';
import { taskDeadlineList } from './lists.ts';
import { createTaskCommands } from './task-commands.ts';
import { TaskCheck, TaskFacts } from './task-facts.tsx';
import { taskPath } from './task-path.ts';
import type { useTasks } from './use-tasks.ts';

/** Tasks beside a note, which a person can complete and reopen there. */
export function NoteTaskList({
  tasks,
  fromNote,
  view,
  now,
  store,
  workspaceId,
  changing,
  failed,
}: {
  readonly tasks: readonly Task[];
  /** The tasks come from the open note, so the rows do not name it. */
  readonly fromNote: boolean;
  readonly view: ReturnType<typeof useTasks>;
  readonly now: number;
  readonly store: LocalStore;
  readonly workspaceId: string;
  readonly changing: (taskId: string) => void;
  readonly failed: () => void;
}) {
  const { account, role } = view;
  if (!account || !role) return null;
  const commands = createTaskCommands({
    deviceId: store.deviceId,
    roles: new Map([[workspaceId, role]]),
    zoneOf: view.zoneOf,
    enqueue: (target, command) =>
      store.tasks.enqueue(account.accountId, target, command),
  });
  const completionOf = (task: Task) =>
    task.state === 'completed'
      ? view.completions
          .filter((item) => item.taskId === task.id)
          .sort((a, b) => b.completedAt.localeCompare(a.completedAt))[0]
      : undefined;

  async function change(task: Task) {
    const completion = completionOf(task);
    changing(task.id);
    try {
      if (completion) await commands.reopen(task, completion.id);
      else
        await commands.complete(
          task,
          generateUUID(),
          commands.ids().mutationId,
        );
    } catch {
      failed();
    }
  }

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
                disabled={role === 'viewer' || (done && !completionOf(task))}
                change={() => void change(task)}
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
            </Inline>
          </li>
        );
      })}
    </ul>
  );
}
