import { useEffect, useState } from 'react';
import type { Role, Task } from '@tidynotebook/core';
import type { LocalStore } from '@tidynotebook/sync';
import type { OtherTask } from './all-workspaces.ts';
import { copyOfOther, type LinkedTask } from './open-task.ts';
import type { TaskAddress } from './task-path.ts';
import type { useTasks } from './use-tasks.ts';

const nothing = {
  task: undefined,
  completions: new Map(),
  isNew: false,
  isUnread: true,
};

/**
 * The open task of another workspace, which the list of the page can lose
 * while the panel is open. Answers `undefined` until this device read it.
 */
function useOtherTask({
  address,
  store,
  accountId,
  role,
  zoneOf,
  listed,
  served,
}: {
  /** The task, or `undefined` for a task of the workspace of the page. */
  address: TaskAddress | undefined;
  store: LocalStore | null;
  accountId: string;
  role: Role | undefined;
  zoneOf: (task: Task) => string;
  /** The copy of the list, whose change is a reason to read again. */
  listed: Task | undefined;
  /** The answer of the server about this task. */
  served: Task | null;
}): OtherTask | undefined {
  const { workspaceId, taskId } = address ?? {};
  const key = JSON.stringify([accountId, workspaceId, taskId]);
  const [view, setView] = useState<({ key: string } & OtherTask) | null>(null);
  const listedRevision = listed?.revision;
  useEffect(() => {
    if (!store || !role || !workspaceId || !taskId) return;
    const controller = new AbortController();
    const { signal } = controller;
    const show = (task: OtherTask) => {
      if (signal.aborted) return;
      setView((last) =>
        task.isUnread && last?.key === key && !last.isUnread
          ? last
          : { key, ...task },
      );
    };
    void import('./all-workspaces.ts')
      .then(({ watchTask }) =>
        watchTask({
          store,
          accountId,
          workspaceId,
          role,
          taskId,
          served,
          zoneOf,
          signal,
          show,
        }),
      )
      .catch(() => show(nothing));
    return () => controller.abort();
  }, [
    key,
    store,
    accountId,
    workspaceId,
    role,
    taskId,
    served,
    zoneOf,
    listedRevision,
  ]);
  return address && role && view?.key === key ? view : undefined;
}

/** What this device has of the task of the address, and what it can lack. */
export function useDeviceCopy({
  pageWorkspaceId,
  address,
  accountId,
  role,
  view,
  knownTasks,
  linked,
}: {
  pageWorkspaceId: string;
  address: TaskAddress | undefined;
  accountId: string;
  role: Role | undefined;
  view: Pick<ReturnType<typeof useTasks>, 'reading' | 'store' | 'zoneOf'>;
  knownTasks: ReadonlyMap<string, Task>;
  linked: LinkedTask | null;
}) {
  const isOther = !!address && address.workspaceId !== pageWorkspaceId;
  const listed =
    address && knownTasks.get(address.workspaceId + address.taskId);
  const other = useOtherTask({
    address: isOther ? address : undefined,
    store: view.store,
    accountId,
    role,
    zoneOf: view.zoneOf,
    listed,
    served: linked?.task ?? null,
  });
  return isOther
    ? {
        ...copyOfOther(listed, other, linked),
        completions: other?.completions,
      }
    : {
        cached: listed,
        reading: view.reading,
        isOld: false,
        completions: undefined,
      };
}
