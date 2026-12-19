import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { listWorkspaceMembers } from '@tidynotebook/api-client';
import type { Task } from '@tidynotebook/core';
import type { TaskDirectoryMember } from '@tidynotebook/sync';
import { useLocalStore } from '../../app/store.ts';
import { useSession } from '../../app/session.ts';
import { useWorkspace } from '../../app/workspace.ts';
import { workspaceRefreshMs } from '../../lib/workspace-refresh.ts';

type Directory = ReadonlyMap<string, readonly TaskDirectoryMember[]>;
const empty: Directory = new Map();
const TaskMembers = createContext<Directory>(empty);

export function TaskMembersProvider({
  workspaceId,
  children,
}: {
  workspaceId: string;
  children: ReactNode;
}) {
  const { account } = useSession(),
    { store } = useLocalStore(),
    { state } = useWorkspace();
  const accountId = account?.accountId;
  const scope = account?.preferences.tasks?.allWorkspaces;
  const revision = state.status === 'ready' ? state.revision : 0;
  const spaces =
    state.status === 'ready'
      ? state.workspaces
          .map((space) => space.workspaceId)
          .filter((id) => scope || id === workspaceId)
          .join(' ')
      : '';
  const key = `${accountId ?? ''} ${spaces}`;
  const readAt = useRef(0);
  const [current, setCurrent] = useState<{
    key: string;
    members: Directory;
  } | null>(null);
  useEffect(() => {
    if (!store || !accountId || !spaces) return;
    const cache = store,
      user = accountId;
    const controller = new AbortController();
    let generation = 0;
    async function load() {
      const pass = ++generation;
      readAt.current = Date.now();
      const active = () => !controller.signal.aborted && generation === pass;
      await Promise.all(
        spaces.split(' ').map(async (id) => {
          function publish(members: readonly TaskDirectoryMember[]) {
            if (active())
              setCurrent((prev) => {
                const known = prev?.key === key ? prev.members : empty;
                // The same people keep the directory, so no task is read again.
                return prev?.key === key &&
                  JSON.stringify(known.get(id)) === JSON.stringify(members)
                  ? prev
                  : { key, members: new Map(known).set(id, members) };
              });
          }
          publish(await cache.tasks.readMembers(user, id));
          const members: TaskDirectoryMember[] = [];
          let after: string | null = null;
          do {
            const reply: Awaited<ReturnType<typeof listWorkspaceMembers>> =
              await listWorkspaceMembers({
                path: { workspaceId: id },
                query: after ? { afterAccountId: after } : {},
                signal: controller.signal,
              });
            if (!active() || !reply.data) return;
            members.push(
              ...reply.data.members.map((person) => ({
                accountId: person.accountId,
                name: person.displayName ?? person.email,
                timeZone: person.taskTimeZone ?? 'UTC',
                owner: person.role === 'owner',
                ...(person.colorSlot === null
                  ? {}
                  : { colorSlot: person.colorSlot }),
              })),
            );
            after = reply.data.nextAfterAccountId;
          } while (after);
          if (!active()) return;
          await cache.tasks.cacheMembers(user, id, members);
          publish(members);
        }),
      );
    }
    const refresh = () => {
      void load().catch(() => {});
    };
    refresh();
    // Each new workspace list starts this effect again. Old members on a
    // return mean that such a list is on its way.
    const onFocus = () => {
      if (Date.now() - readAt.current < workspaceRefreshMs) refresh();
    };
    window.addEventListener('focus', onFocus);
    return () => {
      controller.abort();
      window.removeEventListener('focus', onFocus);
    };
  }, [store, accountId, key, spaces, revision]);
  return (
    <TaskMembers.Provider
      value={current?.key === key ? current.members : empty}
    >
      {children}
    </TaskMembers.Provider>
  );
}

export function useTaskDirectory() {
  return useContext(TaskMembers);
}

export function deadlineZone(
  task: Task,
  directory: Directory,
  accountId: string,
  accountZone: string,
) {
  const members = directory.get(task.workspaceId);
  const recipient = task.assigneeId ?? task.createdBy;
  if (recipient === accountId) return accountZone;
  return (
    members?.find((m) => m.accountId === recipient)?.timeZone ??
    members?.find((m) => m.owner)?.timeZone ??
    'UTC'
  );
}
