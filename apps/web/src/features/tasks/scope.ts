import { useEffect, useMemo, useState } from 'react';
import { listTasks, type ListTasksData } from '@tidynotebook/api-client';
import { useWorkspace } from '../../app.tsx';
import type { Task } from '@tidynotebook/core';
import type { TaskListId } from './lists.ts';
import { tasksWithPending, unappliedTaskChecks } from './pending.ts';
import type { useTasks } from './use-tasks.ts';

type RemoteList = NonNullable<NonNullable<ListTasksData['query']>['list']>;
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
  const key = JSON.stringify([
    accountId,
    workspaceId,
    request,
    spaces.map((s) => s.workspaceId),
  ]);
  const [page, setPage] = useState<{
    key: string;
    tasks: readonly Task[];
    refusals: readonly { workspaceId: string; count: number }[];
    unapplied: ReadonlyMap<string, ReturnType<typeof unappliedTaskChecks>>;
  } | null>(null);
  useEffect(() => {
    if (!request || !store || !accountId || !spaces.length) return;
    const remoteList = request,
      cache = store,
      account = accountId;
    const controller = new AbortController();
    let generation = 0;
    async function read() {
      const pass = ++generation;
      const pages = await Promise.all(
        spaces
          .filter((s) => s.workspaceId !== workspaceId)
          .map(async (space) => {
            const { tasks, completions, queue } = await cache.tasks.readView(
              account,
              space.workspaceId,
              remoteList,
            );
            const view = await tasksWithPending(
              tasks,
              completions,
              queue,
              account,
              space.workspaceId,
              space.role,
              zoneOf,
              Date.now(),
            );
            return {
              tasks: view.tasks,
              workspaceId: space.workspaceId,
              count: queue.filter((entry) => entry.refusal !== null).length,
              unapplied: unappliedTaskChecks(queue),
            };
          }),
      );
      if (!controller.signal.aborted && pass === generation)
        setPage({
          key,
          tasks: pages.flatMap(({ tasks }) => tasks),
          refusals: pages.flatMap(({ workspaceId, count }) =>
            count ? [{ workspaceId, count }] : [],
          ),
          unapplied: new Map(
            pages.map(({ workspaceId, unapplied }) => [workspaceId, unapplied]),
          ),
        });
    }
    let refreshing = false;
    let refreshAgain = false;
    async function refresh() {
      const cursors = await Promise.all(
        spaces.map((space) => cache.readCursor(account, space.workspaceId, 2)),
      );
      const tasks: Task[] = [];
      let cursor: string | null = null;
      do {
        const result: Awaited<ReturnType<typeof listTasks>> = await listTasks({
          path: { workspaceId },
          query: {
            list: remoteList,
            scope: 'all',
            limit: 100,
            ...(cursor ? { cursor } : {}),
          },
          signal: controller.signal,
        });
        if (!result.data || controller.signal.aborted) return;
        tasks.push(...result.data.tasks);
        cursor = result.data.nextCursor;
      } while (cursor);
      for (const [index, space] of spaces.entries()) {
        if (controller.signal.aborted) return;
        await cache.tasks.cacheList(
          account,
          space.workspaceId,
          remoteList,
          tasks.filter((t) => t.workspaceId === space.workspaceId),
          cursors[index] ?? null,
        );
      }
      await read();
    }
    void read().catch(() => {});
    const reload = () => {
      if (refreshing) {
        refreshAgain = true;
        return;
      }
      refreshing = true;
      void refresh()
        .catch(() => {})
        .finally(() => {
          refreshing = false;
          if (refreshAgain && !controller.signal.aborted) {
            refreshAgain = false;
            reload();
          }
        });
    };
    reload();
    const unsubscribe = cache.subscribe((change) => {
      if (change.accountId !== account) return;
      if (['task', 'queue', 'reset'].includes(change.kind))
        void read().catch(() => {});
      if (change.kind === 'task' || change.kind === 'reset') reload();
    });
    window.addEventListener('online', reload);
    window.addEventListener('focus', reload);
    return () => {
      controller.abort();
      unsubscribe();
      window.removeEventListener('online', reload);
      window.removeEventListener('focus', reload);
    };
  }, [store, accountId, workspaceId, request, key, spaces, zoneOf]);
  return {
    tasks: [
      ...local.tasks,
      ...(request && page?.key === key ? page.tasks : []),
    ],
    names: new Map(spaces.map((s) => [s.workspaceId, s.name])),
    roles: new Map(spaces.map((s) => [s.workspaceId, s.role])),
    refusals: [
      ...(local.refused ? [{ workspaceId, count: local.refused }] : []),
      ...(request && page?.key === key ? page.refusals : []),
    ],
    unapplied: (task: Task) =>
      (task.workspaceId === workspaceId
        ? local.unapplied
        : request && page?.key === key
          ? page.unapplied.get(task.workspaceId)
          : undefined
      )?.get(task.id),
    all: !!request,
  };
}
