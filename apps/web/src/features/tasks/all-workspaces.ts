import {
  listTasks,
  type ListTasksData,
  type Workspace,
} from '@tidynotebook/api-client';
import type { Task } from '@tidynotebook/core';
import type { LocalStore } from '@tidynotebook/sync';
import { tasksWithPending, unappliedTaskChecks } from './pending.ts';

export type RemoteList = NonNullable<
  NonNullable<ListTasksData['query']>['list']
>;

export type WorkspacesPage = {
  tasks: readonly Task[];
  refusals: readonly { workspaceId: string; count: number }[];
  unapplied: ReadonlyMap<string, ReturnType<typeof unappliedTaskChecks>>;
};

/**
 * The kept page of one list, with each task that a waiting change can move to
 * this list from another one.
 */
async function readListed(
  store: LocalStore,
  accountId: string,
  workspaceId: string,
  list: RemoteList,
) {
  const page = await store.tasks.readView(accountId, workspaceId, list);
  const listed = new Set(page.tasks.map(({ id }) => id));
  const changed = new Set(
    page.queue.flatMap(({ command, refusal }) =>
      refusal === null && 'taskId' in command && !listed.has(command.taskId)
        ? [command.taskId]
        : [],
    ),
  );
  if (changed.size === 0) return page;
  const { tasks } = await store.tasks.readView(accountId, workspaceId);
  return {
    ...page,
    tasks: [...page.tasks, ...tasks.filter(({ id }) => changed.has(id))],
  };
}

/**
 * Shows one task list of every other workspace until `signal` aborts: the
 * cached list first, then the list of the server.
 */
export function watchAllWorkspaces({
  store,
  accountId,
  workspaceId,
  spaces,
  list,
  zoneOf,
  signal,
  show,
}: {
  store: LocalStore;
  accountId: string;
  workspaceId: string;
  spaces: readonly Workspace[];
  list: RemoteList;
  zoneOf: (task: Task) => string;
  signal: AbortSignal;
  show: (page: WorkspacesPage) => void;
}): void {
  if (signal.aborted) return;
  let generation = 0;
  async function read() {
    const pass = ++generation;
    const pages = await Promise.all(
      spaces
        .filter((s) => s.workspaceId !== workspaceId)
        .map(async (space) => {
          const { tasks, completions, queue } = await readListed(
            store,
            accountId,
            space.workspaceId,
            list,
          );
          const view = await tasksWithPending(
            tasks,
            completions,
            queue,
            accountId,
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
    if (!signal.aborted && pass === generation)
      show({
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
      spaces.map((space) => store.readCursor(accountId, space.workspaceId, 2)),
    );
    const tasks: Task[] = [];
    let cursor: string | null = null;
    do {
      const result: Awaited<ReturnType<typeof listTasks>> = await listTasks({
        path: { workspaceId },
        query: {
          list,
          scope: 'all',
          limit: 100,
          ...(cursor ? { cursor } : {}),
        },
        signal,
      });
      if (!result.data || signal.aborted) return;
      tasks.push(...result.data.tasks);
      cursor = result.data.nextCursor;
    } while (cursor);
    for (const [index, space] of spaces.entries()) {
      if (signal.aborted) return;
      await store.tasks.cacheList(
        accountId,
        space.workspaceId,
        list,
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
        if (refreshAgain && !signal.aborted) {
          refreshAgain = false;
          reload();
        }
      });
  };
  reload();
  const unsubscribe = store.subscribe((change) => {
    if (change.accountId !== accountId) return;
    if (['task', 'queue', 'reset'].includes(change.kind))
      void read().catch(() => {});
    if (change.kind === 'task' || change.kind === 'reset') reload();
  });
  window.addEventListener('online', reload, { signal });
  window.addEventListener('focus', reload, { signal });
  signal.addEventListener('abort', unsubscribe, { once: true });
}
