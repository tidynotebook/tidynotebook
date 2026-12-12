import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { listWorkspaceMembers } from '@tidynotebook/api-client';
import type { Task } from '@tidynotebook/core';
import type { TaskDirectoryMember } from '@tidynotebook/sync';
import { useLocalStore, useSession, useWorkspace } from '../../app.tsx';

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
  const spaces = useMemo(
    () =>
      state.status === 'ready'
        ? state.workspaces.filter(
            (space) => scope || space.workspaceId === workspaceId,
          )
        : [],
    [state, scope, workspaceId],
  );
  const key = JSON.stringify([
    accountId,
    spaces.map((space) => space.workspaceId),
  ]);
  const [current, setCurrent] = useState<{
    key: string;
    members: Directory;
  } | null>(null);
  useEffect(() => {
    if (!store || !accountId || !spaces.length) return;
    const cache = store,
      user = accountId;
    const controller = new AbortController();
    let generation = 0;
    async function load() {
      const pass = ++generation;
      const active = () => !controller.signal.aborted && generation === pass;
      await Promise.all(
        spaces.map(async (space) => {
          const id = space.workspaceId;
          function publish(members: readonly TaskDirectoryMember[]) {
            if (active())
              setCurrent((prev) => ({
                key,
                members: new Map(prev?.key === key ? prev.members : empty).set(
                  id,
                  members,
                ),
              }));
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
    window.addEventListener('online', refresh);
    window.addEventListener('focus', refresh);
    return () => {
      controller.abort();
      window.removeEventListener('online', refresh);
      window.removeEventListener('focus', refresh);
    };
  }, [store, accountId, key, spaces]);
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
