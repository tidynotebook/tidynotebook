import { lazy, Suspense } from 'react';
import { Inset } from '@notesapp/ui';
import { floatingTimeAt, type Task } from '@notesapp/core';
import { useNow } from '../../shell/now.ts';
import { useTasks } from './use-tasks.ts';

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
      padX={1}
      className="pointer-events-none absolute right-0 top-0 -translate-y-0.5 translate-x-0.5 rounded-full leading-none bg-danger-fill text-caption text-on-danger"
      aria-label={count + ' tasks due'}
    >
      {count}
    </Inset>
  ) : null;
}
