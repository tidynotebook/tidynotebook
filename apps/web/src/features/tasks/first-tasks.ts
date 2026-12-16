import { listTasks } from '@tidynotebook/api-client';
import type { Task } from '@tidynotebook/core';
import type { LocalStore } from '@tidynotebook/sync';

const pageSize = 500;
const retryMs = 5000;
const running = new WeakMap<LocalStore, Map<string, Promise<boolean>>>();

/**
 * Reads the open tasks of a workspace from the server into the local store.
 *
 * The first sync of a device stores every note before it shows anything, and
 * a phone often leaves the page before that ends. This one read shows the
 * tasks at once. Callers that ask at the same time share it. Answers false
 * when the server gave no complete answer.
 */
function loadFirstTasks(
  store: LocalStore,
  accountId: string,
  workspaceId: string,
): Promise<boolean> {
  const reads = running.get(store) ?? new Map<string, Promise<boolean>>();
  running.set(store, reads);
  const key = JSON.stringify([accountId, workspaceId]);
  const read =
    reads.get(key) ??
    readOpenTasks(workspaceId)
      .then(async (tasks) => {
        if (tasks === null) return false;
        await store.tasks.cacheOpenTasks(accountId, workspaceId, tasks);
        return true;
      })
      .catch(() => false)
      .finally(() => reads.delete(key));
  reads.set(key, read);
  return read;
}

/**
 * Loads the open tasks until `signal` aborts: once now, again after a failure,
 * and again when the page or the connection returns, because the first sync
 * brings no change of another device before it ends.
 */
export function keepLoadingFirstTasks(
  store: LocalStore,
  accountId: string,
  workspaceId: string,
  signal: AbortSignal,
  setUnreached: (unreached: boolean) => void,
): void {
  if (signal.aborted) return;
  let timer: number | undefined;
  const load = () => {
    window.clearTimeout(timer);
    void loadFirstTasks(store, accountId, workspaceId).then((loaded) => {
      if (signal.aborted) return;
      setUnreached(!loaded);
      if (!loaded) timer = window.setTimeout(load, retryMs);
    });
  };
  window.addEventListener('online', load, { signal });
  window.addEventListener('focus', load, { signal });
  signal.addEventListener('abort', () => window.clearTimeout(timer), {
    once: true,
  });
  load();
}

async function readOpenTasks(
  workspaceId: string,
): Promise<readonly Task[] | null> {
  const tasks: Task[] = [];
  let cursor: string | null = null;
  do {
    const answer: Awaited<ReturnType<typeof listTasks>> = await listTasks({
      path: { workspaceId },
      query: {
        list: 'open',
        limit: pageSize,
        ...(cursor === null ? {} : { cursor }),
      },
      signal: AbortSignal.timeout(20_000),
    });
    if (!answer.data) return null;
    tasks.push(...answer.data.tasks);
    cursor = answer.data.nextCursor;
  } while (cursor !== null);
  return tasks;
}
