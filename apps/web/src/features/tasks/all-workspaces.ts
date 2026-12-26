import {
  listTasks,
  type ListTasksData,
  type Workspace,
} from '@tidynotebook/api-client';
import type { Role, Task, TaskCompletion } from '@tidynotebook/core';
import type { LocalStore } from '@tidynotebook/sync';
import { createCoalescedRead } from '../../lib/coalesced-read.ts';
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
  // A task that this device moved here, with its workspace, stays until the
  // next list of the server. Its row would otherwise go and come back, and
  // lose the focus.
  const moved = new Map<string, string>();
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
            moved,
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
    const before = [...moved];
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
      if (refreshAgain || !before.length) continue;
      // A sync that moved the cursor in the meantime kept the list from the store.
      const now = await store.readCursor(accountId, space.workspaceId, 2);
      if (now === cursors[index])
        for (const [id, workspaceId] of before)
          if (workspaceId === space.workspaceId) moved.delete(id);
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
 * The kept page of one list, with each task that a change of this device can
 * move to this list from another one. `moved` gets these tasks.
 */
async function readListed(
  store: LocalStore,
  accountId: string,
  workspaceId: string,
  list: RemoteList,
  moved: Map<string, string>,
) {
  const page = await store.tasks.readView(accountId, workspaceId, list);
  const listed = new Set(page.tasks.map(({ id }) => id));
  for (const { command, refusal } of page.queue)
    if ('taskId' in command) {
      if (refusal !== null) moved.delete(command.taskId);
      else if (!listed.has(command.taskId))
        moved.set(command.taskId, workspaceId);
    }
  if (moved.size === 0) return page;
  const { tasks, completions } = await store.tasks.readView(
    accountId,
    workspaceId,
  );
  return {
    ...page,
    completions,
    tasks: [
      ...page.tasks,
      ...tasks.filter(({ id }) => moved.has(id) && !listed.has(id)),
    ],
  };
}

/** What this device has of one task of another workspace. */
export type OtherTask = {
  readonly task: Task | undefined;
  readonly completions: ReadonlyMap<string, TaskCompletion>;
  /** Only a waiting change has the task, which the server can lack. */
  readonly isNew: boolean;
  /** The store gave no answer, so a waiting change can be missing. */
  readonly isUnread?: boolean;
};

/**
 * Shows one task of another workspace with its waiting changes until `signal`
 * aborts. The page syncs only its own workspace, so the server can have
 * `served` a newer copy than the one of this device.
 */
export function watchTask({
  store,
  accountId,
  workspaceId,
  role,
  taskId,
  served,
  zoneOf,
  signal,
  show,
}: {
  store: LocalStore;
  accountId: string;
  workspaceId: string;
  role: Role;
  taskId: string;
  served: Task | null;
  zoneOf: (task: Task) => string;
  signal: AbortSignal;
  show: (task: OtherTask) => void;
}): void {
  if (signal.aborted) return;
  const read = createCoalescedRead(async () => {
    const { tasks, completions, queue, isUnread } = await store.tasks
      .readView(accountId, workspaceId)
      .then(
        (view) => ({ ...view, isUnread: false }),
        () => ({ tasks: [], completions: [], queue: [], isUnread: true }),
      );
    const mine = tasks.find(({ id }) => id === taskId);
    const held =
      served && served.revision >= (mine?.revision ?? 0) ? served : mine;
    const view = await tasksWithPending(
      held ? [held] : [],
      completions.filter((item) => item.taskId === taskId),
      queue,
      accountId,
      workspaceId,
      role,
      zoneOf,
      Date.now(),
    );
    const task = view.tasks.find(({ id }) => id === taskId);
    if (!signal.aborted)
      show({
        task,
        completions: new Map(view.completions.map((item) => [item.id, item])),
        isNew: !held && !!task,
        isUnread,
      });
  });
  read.ask();
  const unsubscribe = store.subscribe((change) => {
    if (
      change.accountId === accountId &&
      change.workspaceId === workspaceId &&
      ['task', 'queue', 'reset'].includes(change.kind)
    )
      read.ask();
  });
  signal.addEventListener(
    'abort',
    () => {
      read.stop();
      unsubscribe();
    },
    { once: true },
  );
}
