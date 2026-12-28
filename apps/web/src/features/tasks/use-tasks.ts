import { useCallback, useEffect, useRef, useState } from 'react';
import type { Task, TaskCompletion } from '@tidynotebook/core';
import type { LocalStore } from '@tidynotebook/sync';
import { useSession } from '../../app/session.ts';
import { useLocalStore } from '../../app/store.ts';
import { useWorkspaceRole } from '../../app/workspace.ts';
import { createCoalescedRead } from '../../lib/coalesced-read.ts';
import { taskZone } from '../../lib/task-zone.ts';
import { deadlineZone, useTaskDirectory } from './task-directory.ts';
import { keepLoadingFirstTasks } from './first-tasks.ts';
import { tasksWithPending, unappliedTaskChecks } from './pending.ts';

function keepUnchanged<T extends { readonly id: string }>(
  previous: readonly T[],
  next: readonly T[],
): readonly T[] {
  const byId = new Map(previous.map((item) => [item.id, item]));
  return next.map((item) => {
    const current = byId.get(item.id);
    // A server answer can correct an optimistic task at the same revision.
    return current === item ||
      (current !== undefined &&
        JSON.stringify(current) === JSON.stringify(item))
      ? current
      : item;
  });
}

type View = {
  key: string;
  tasks: readonly Task[];
  completions: readonly TaskCompletion[];
  refused: number;
  unapplied: ReturnType<typeof unappliedTaskChecks>;
  source: 'none' | 'open' | 'synced';
};

/** The newest view of each store, so the next screen starts with its tasks. */
const newestViews = new WeakMap<LocalStore, View>();

export function useTasks(workspaceId: string) {
  const { account } = useSession(),
    { store } = useLocalStore(),
    role = useWorkspaceRole(workspaceId);
  const accountId = account?.accountId;
  const zone = taskZone(account?.preferences.tasks);
  const directory = useTaskDirectory();
  const zoneOf = useCallback(
    (task: Task) => deadlineZone(task, directory, accountId ?? '', zone),
    [directory, accountId, zone],
  );
  const key = JSON.stringify([accountId, workspaceId]);
  const [read, setRead] = useState<View | null>(null);
  const newest = store && role ? newestViews.get(store) : undefined;
  const view = read?.key === key ? read : newest?.key === key ? newest : null;
  const [unreached, setUnreached] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  // Settles when the view has the newest read. The store starts that read
  // before it resolves a write, so the view then has the write.
  const lastRead = useRef<Promise<void>>(undefined);
  useEffect(() => {
    if (!store || !accountId || !role) return;
    let stopped = false;
    // A change of many tasks announces each one. A read for each of them read
    // all tasks and the full queue again, and the list stayed old for long.
    const reads = createCoalescedRead(async () => {
      try {
        const { tasks, completions, queue, source } =
          await store.tasks.readView(accountId, workspaceId);
        const value = await tasksWithPending(
          tasks,
          completions,
          queue,
          accountId,
          workspaceId,
          role,
          zoneOf,
          Date.now(),
        );
        if (stopped) return;
        const previous = newestViews.get(store);
        const next: View = {
          key,
          tasks:
            previous?.key === key
              ? keepUnchanged(previous.tasks, value.tasks)
              : value.tasks,
          completions:
            previous?.key === key
              ? keepUnchanged(previous.completions, value.completions)
              : value.completions,
          refused: queue.filter((entry) => entry.refusal !== null).length,
          unapplied: unappliedTaskChecks(queue),
          source,
        };
        newestViews.set(store, next);
        setRead(next);
        setFailure(null);
      } catch {
        if (!stopped) setFailure(key);
      }
    });
    const ask = () => {
      reads.ask();
      // After a stop, the read of the next effect shows the change.
      lastRead.current = reads
        .seen()
        .then(() => (stopped ? lastRead.current : undefined));
    };
    ask();
    const off = store.subscribe((change) => {
      if (
        change.accountId === accountId &&
        change.workspaceId === workspaceId &&
        ['queue', 'task', 'reset'].includes(change.kind)
      )
        ask();
    });
    return () => {
      stopped = true;
      lastRead.current = undefined;
      reads.stop();
      off();
    };
  }, [key, workspaceId, accountId, store, role, zoneOf]);
  const source = view?.source;
  const unsynced = source !== undefined && source !== 'synced';
  useEffect(() => {
    if (!unsynced || !store || !accountId) return;
    const controller = new AbortController();
    keepLoadingFirstTasks(
      store,
      accountId,
      workspaceId,
      controller.signal,
      setUnreached,
    );
    return () => controller.abort();
  }, [unsynced, store, accountId, workspaceId]);
  return {
    tasks: view?.tasks ?? [],
    completions: view?.completions ?? [],
    reading: source === undefined,
    loading: source === undefined || source === 'none',
    unsynced,
    unreached: source === 'none' && unreached,
    failed: failure === key,
    lastRead,
    refused: view?.refused ?? 0,
    unapplied: view?.unapplied,
    account,
    role,
    zone,
    zoneOf,
    store,
  };
}
