import { useEffect, useMemo, useState } from 'react';
import { useWorkspace } from '../../app/workspace.ts';
import type { Task } from '@tidynotebook/core';
import type { TaskListId } from './lists.ts';
import type { RemoteList, WorkspacesPage } from './all-workspaces.ts';
import type { useTasks } from './use-tasks.ts';

const remoteLists: Partial<Record<TaskListId, RemoteList>> = {
  today: 'today',
  upcoming: 'upcoming',
  'assigned-to-others': 'assignedToOthers',
  'assigned-to-me': 'assignedToMe',
};
export function useTaskScope(
  workspaceId: string,
  list: TaskListId,
  local: ReturnType<typeof useTasks>,
) {
  const { state } = useWorkspace(),
    accountId = local.account?.accountId,
    store = local.store,
    zoneOf = local.zoneOf;
  const request = local.account?.preferences.tasks?.allWorkspaces
    ? remoteLists[list]
    : undefined;
  const spaces = useMemo(
    () => (state.status === 'ready' ? state.workspaces : []),
    [state],
  );
  const key = JSON.stringify([accountId, workspaceId, request]);
  const [page, setPage] = useState<({ key: string } & WorkspacesPage) | null>(
    null,
  );
  useEffect(() => {
    if (!request || !store || !accountId || !spaces.length) return;
    const controller = new AbortController();
    void import('./all-workspaces.ts').then((m) =>
      m.watchAllWorkspaces({
        store,
        accountId,
        workspaceId,
        spaces,
        list: request,
        zoneOf,
        signal: controller.signal,
        show: (page) => setPage({ key, ...page }),
      }),
    );
    return () => controller.abort();
  }, [store, accountId, workspaceId, request, key, spaces, zoneOf]);
  const current = request && page?.key === key ? page : undefined;
  // The list stays while it reads again after a change of the workspaces.
  const tasks = useMemo(
    () =>
      current
        ? [
            ...local.tasks,
            ...current.tasks.filter((task) =>
              spaces.some((space) => space.workspaceId === task.workspaceId),
            ),
          ]
        : local.tasks,
    [local.tasks, current, spaces],
  );
  const completions = useMemo(
    () =>
      current
        ? [...local.completions, ...current.completions]
        : local.completions,
    [local.completions, current],
  );
  return {
    tasks,
    completions,
    kept: current?.kept,
    names: new Map(spaces.map((s) => [s.workspaceId, s.name])),
    roles: new Map(spaces.map((s) => [s.workspaceId, s.role])),
    refusals: [
      ...(local.refused ? [{ workspaceId, count: local.refused }] : []),
      ...(current?.refusals ?? []),
    ],
    unapplied: (task: Task) =>
      (task.workspaceId === workspaceId
        ? local.unapplied
        : current?.unapplied.get(task.workspaceId)
      )?.get(task.id),
    all: !!request,
  };
}
