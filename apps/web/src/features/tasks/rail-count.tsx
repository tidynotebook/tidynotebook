import { lazy, Suspense } from 'react';
import { RailBadge } from '@notesapp/ui';
import { floatingTimeAt, type Task } from '@notesapp/core';
import { useNow } from '../../shell/now.ts';
import { useTasks } from './use-tasks.ts';

const AllWorkspacesCount = lazy(async () => ({
  default: (await import('./navigation.tsx')).AllWorkspacesCount,
}));

export function TaskRailCount({
  id,
  workspaceId,
}: {
  id: string;
  workspaceId: string;
}) {
  const view = useTasks(workspaceId);
  const local = <DueCount id={id} tasks={view.tasks} view={view} />;
  return view.account?.preferences.tasks?.allWorkspaces ? (
    <Suspense fallback={local}>
      <AllWorkspacesCount id={id} workspaceId={workspaceId} view={view} />
    </Suspense>
  ) : (
    local
  );
}

export function DueCount({
  id,
  tasks,
  view,
}: {
  id: string;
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
    <RailBadge
      id={id}
      label={count + (count === 1 ? ' task due' : ' tasks due')}
    >
      {count > 99 ? '99+' : count}
    </RailBadge>
  ) : null;
}
