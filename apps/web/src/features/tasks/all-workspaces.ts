import {
  listTasks,
  type ListTasksData,
  type Workspace,
} from '@tidynotebook/api-client';
import type { Task, TaskCompletion } from '@tidynotebook/core';
import type { LocalStore } from '@tidynotebook/sync';
import { taskKey } from './completion-feedback.ts';
import { tasksWithPending, unappliedTaskChecks } from './pending.ts';

export type RemoteList = NonNullable<
  NonNullable<ListTasksData['query']>['list']
>;

export type WorkspacesPage = {
  tasks: readonly Task[];
  /** The completed tasks that only this page still has. */
  kept: ReadonlySet<string>;
  /** The completions since the list opened. */
  completions: readonly TaskCompletion[];
  refusals: readonly { workspaceId: string; count: number }[];
  unapplied: ReadonlyMap<string, ReturnType<typeof unappliedTaskChecks>>;
};

/**
 * Keeps the tasks that the person completed in an open list. The page of the
 * list has no completed task, so without this a task is gone at the answer of
 * the server, before its row leaves and before the next task opens.
 */
function keepCompleted() {
  const kept = new Map<string, { task: Task; completion: TaskCompletion }>();
  return (tasks: readonly Task[], completions: readonly TaskCompletion[]) => {
    const now = new Map(tasks.map((task) => [task.id, task]));
    const onlyHere = new Set<string>();
    for (const completion of completions) {
      const task = now.get(completion.taskId);
      if (task) kept.set(completion.id, { task, completion });
    }
    for (const [id, { task, completion }] of kept) {
      const current = now.get(task.id);
      if (
        current?.state === 'open' &&
        current.occurrenceId === completion.occurrenceId
      )
        kept.delete(id);
      else if (!current && task.state === 'completed') {
        now.set(task.id, task);
        onlyHere.add(taskKey(task));
      }
    }
    return {
      tasks: [...now.values()],
      kept: onlyHere,
      completions: Array.from(kept.values(), ({ completion }) => completion),
    };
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
  const withCompleted = keepCompleted();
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
            completions: view.completions,
            workspaceId: space.workspaceId,
            count: queue.filter((entry) => entry.refusal !== null).length,
            unapplied: unappliedTaskChecks(queue),
          };
        }),
    );
    // A later read can start first, and it can miss a completion of this one.
    const shown = withCompleted(
      pages.flatMap(({ tasks }) => tasks),
      pages.flatMap(({ completions }) => completions),
    );
    if (!signal.aborted && pass === generation)
      show({
        ...shown,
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
