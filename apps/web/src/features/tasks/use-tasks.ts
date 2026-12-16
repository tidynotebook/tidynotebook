import { useCallback, useEffect, useState } from 'react';
import type { Task, TaskCompletion } from '@tidynotebook/core';
import { useSession, useLocalStore, useWorkspaceRole } from '../../app.tsx';
import { deadlineZone, useTaskDirectory } from './members.tsx';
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

export function useTasks(workspaceId: string) {
  const { account } = useSession(),
    { store } = useLocalStore(),
    role = useWorkspaceRole(workspaceId);
  const accountId = account?.accountId;
  const zone = account?.preferences.tasks?.timeZone ?? 'UTC';
  const directory = useTaskDirectory();
  const zoneOf = useCallback(
    (task: Task) => deadlineZone(task, directory, accountId ?? '', zone),
    [directory, accountId, zone],
  );
  const key = JSON.stringify([accountId, workspaceId]);
  const [view, setView] = useState<{
    key: string;
    tasks: readonly Task[];
    completions: readonly TaskCompletion[];
    refused: number;
    unapplied: ReturnType<typeof unappliedTaskChecks>;
    source: 'none' | 'open' | 'synced';
  } | null>(null);
  const [unreached, setUnreached] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  useEffect(() => {
    if (!store || !accountId || !role) return;
    let current = 0;
    function read() {
      const version = ++current;
      if (!store || !accountId || !role) return;
      void store.tasks
        .readView(accountId, workspaceId)
        .then(async ({ tasks, completions, queue, source }) => {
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
          if (version !== current) return;
          setView((previous) => ({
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
          }));
          setFailure(null);
        })
        .catch(() => {
          if (version === current) setFailure(key);
        });
    }
    read();
    const off = store.subscribe((change) => {
      if (
        change.accountId === accountId &&
        change.workspaceId === workspaceId &&
        ['queue', 'task', 'reset'].includes(change.kind)
      )
        read();
    });
    return () => {
      ++current;
      off();
    };
  }, [key, workspaceId, accountId, store, role, zoneOf]);
  const source = view?.key === key ? view.source : undefined;
  const unsynced = source !== undefined && source !== 'synced';
  useEffect(() => {
    if (!unsynced || !store || !accountId) return;
    const controller = new AbortController();
    const start = () => {
      if (controller.signal.aborted) return;
      import('./first-tasks.ts')
        .then((m) =>
          m.keepLoadingFirstTasks(
            store,
            accountId,
            workspaceId,
            controller.signal,
            setUnreached,
          ),
        )
        .catch(() => {
          setUnreached(true);
          setTimeout(start, 5000);
        });
    };
    start();
    return () => controller.abort();
  }, [unsynced, store, accountId, workspaceId]);
  return {
    tasks: view?.key === key ? view.tasks : [],
    completions: view?.key === key ? view.completions : [],
    reading: source === undefined,
    loading: source === undefined || source === 'none',
    unsynced,
    unreached: source === 'none' && unreached,
    failed: failure === key,
    refused: view?.key === key ? view.refused : 0,
    unapplied: view?.key === key ? view.unapplied : undefined,
    account,
    role,
    zone,
    zoneOf,
    store,
  };
}
