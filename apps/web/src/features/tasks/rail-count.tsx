import { lazy, Suspense } from 'react';
import { Inset, railBadgeClassName } from '@tidynotebook/ui';
import { floatingTimeAt, type Task } from '@tidynotebook/core';
import { useNow } from '../../shell/now.ts';
import { useTasks } from './use-tasks.ts';
import { taskRailCountId } from './rail-count-id.ts';

const AllWorkspacesCount = lazy(async () => ({
  default: (await import('./navigation.tsx')).AllWorkspacesCount,
}));

export function TaskRailCount({ workspaceId }: { workspaceId: string }) {
  const view = useTasks(workspaceId);
  const local = <DueCount tasks={view.tasks} view={view} />;
  return view.account?.preferences.tasks?.allWorkspaces ? (
    <Suspense fallback={local}>
      <AllWorkspacesCount workspaceId={workspaceId} view={view} />
    </Suspense>
  ) : (
    local
  );
}

export function DueCount({
  tasks,
  view,
}: {
  tasks: readonly Task[];
  view: ReturnType<typeof useTasks>;
}) {
  const now = useNow();
  const count = tasks.filter(
    (task) =>
      task.state === 'open' &&
      !task.trashedAt &&
      task.assigneeId === view.account?.accountId &&
      task.due &&
      task.due.date <= floatingTimeAt(now, view.zoneOf(task)).date,
  ).length;
  return count > 0 ? (
    <Inset
      as="span"
      padX={0.5}
      id={taskRailCountId}
      className={railBadgeClassName}
      role="img"
      aria-label={count + (count === 1 ? ' task due' : ' tasks due')}
      aria-hidden="true"
    >
      {count > 99 ? '99+' : count}
    </Inset>
  ) : null;
}
