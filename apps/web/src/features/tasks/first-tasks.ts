import { listTasks } from '@tidynotebook/api-client';
import type { Task } from '@tidynotebook/core';
import type { LocalStore } from '@tidynotebook/sync';
import { onPageReturn } from '../../lib/page-return.ts';

const pageSize = 500;
const retryMs = 5000;
type Read = {
  readonly answer: Promise<boolean>;
  /** The signal of each caller that waits for this read. */
  readonly callers: AbortSignal[];
};
type FirstTaskStore = Pick<LocalStore, 'subscribe'> & {
  readonly tasks: Pick<LocalStore['tasks'], 'cacheOpenTasks'>;
};
const running = new WeakMap<FirstTaskStore, Map<string, Read>>();

/**
 * Reads the open tasks of a workspace from the server into the local store.
 *
 * The first sync of a device stores every note before it shows anything, and
 * a phone often leaves the page before that ends. This one read shows the
 * tasks at once. Callers that ask at the same time share it. Answers false
 * when the server gave no complete answer.
 */
function loadFirstTasks(
  store: FirstTaskStore,
  accountId: string,
  workspaceId: string,
  signal: AbortSignal,
): Promise<boolean> {
  const reads = running.get(store) ?? new Map<string, Read>();
  running.set(store, reads);
  const key = JSON.stringify([accountId, workspaceId]);
  const current = reads.get(key);
  if (current) {
    current.callers.push(signal);
    return current.answer;
  }
  const callers = [signal];
  // A sign-out or a lost membership clears the tasks of the account. An
  // answer that arrives after that must not bring them back.
  let cleared = false;
  const unsubscribe = store.subscribe((change) => {
    if (change.accountId === accountId && change.kind === 'reset')
      cleared = true;
  });
  const request = new AbortController();
  const stopWatching = onPageReturn(() => request.abort());
  const answer = readOpenTasks(workspaceId, request.signal)
    .then(async (tasks) => {
      if (tasks === null || cleared || callers.every((c) => c.aborted))
        return false;
      await store.tasks.cacheOpenTasks(accountId, workspaceId, tasks);
      return true;
    })
    .catch(() => false)
    .finally(() => {
      unsubscribe();
      stopWatching();
      reads.delete(key);
    });
  reads.set(key, { answer, callers });
  return answer;
}

/**
 * Loads the open tasks until `signal` aborts: once now, again after a failure,
 * and again when the page or the connection returns, because the first sync
 * brings no change of another device before it ends. A read that runs during a
 * return starts again at once.
 */
export function keepLoadingFirstTasks(
  store: FirstTaskStore,
  accountId: string,
  workspaceId: string,
  signal: AbortSignal,
  setUnreached: (unreached: boolean) => void,
): void {
  if (signal.aborted) return;
  let timer: number | undefined;
  let waiting = false;
  let returned = false;
  const load = () => {
    if (waiting || signal.aborted) return;
    waiting = true;
    returned = false;
    window.clearTimeout(timer);
    void loadFirstTasks(store, accountId, workspaceId, signal).then(
      (loaded) => {
        waiting = false;
        if (signal.aborted) return;
        if (!loaded && returned) {
          load();
          return;
        }
        setUnreached(!loaded);
        if (!loaded) timer = window.setTimeout(load, retryMs);
      },
    );
  };
  const stopWatching = onPageReturn(() => {
    returned = true;
    load();
  });
  window.addEventListener('focus', load, { signal });
  signal.addEventListener(
    'abort',
    () => {
      window.clearTimeout(timer);
      stopWatching();
    },
    { once: true },
  );
  load();
}

async function readOpenTasks(
  workspaceId: string,
  signal: AbortSignal,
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
      signal: AbortSignal.any([signal, AbortSignal.timeout(20_000)]),
    });
    if (!answer.data) return null;
    tasks.push(...answer.data.tasks);
    cursor = answer.data.nextCursor;
  } while (cursor !== null);
  return tasks;
}
