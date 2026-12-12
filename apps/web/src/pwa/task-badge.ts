import { countTasks, type Workspace } from '@tidynotebook/api-client';
import { floatingTimeAt, type Task } from '@tidynotebook/core';
import type { LocalStore } from '@tidynotebook/sync';
import { tasksWithPending } from '../features/tasks/pending.ts';

export async function taskBadgeCount(
  accountId: string,
  workspaceId: string,
  workspaces: readonly Workspace[],
  store: LocalStore | null,
  zone: string,
) {
  const instant = Date.now(),
    today = floatingTimeAt(instant, zone).date;
  function count(tasks: readonly Task[]) {
    return tasks.filter(
      (t) =>
        t.assigneeId === accountId &&
        t.state === 'open' &&
        !t.trashedAt &&
        t.due &&
        t.due.date <= today,
    ).length;
  }
  const cached = store
    ? await Promise.all(
        workspaces.map(async (w) => {
          const [mirror, cursor] = await Promise.all([
            store.tasks.readView(accountId, w.workspaceId),
            store.readCursor(accountId, w.workspaceId, 2),
          ]);
          const optimistic = await tasksWithPending(
            mirror.tasks,
            mirror.completions,
            mirror.queue,
            accountId,
            w.workspaceId,
            w.role,
            () => zone,
            instant,
          );
          const local = count(optimistic.tasks);
          const accepted = await tasksWithPending(
            mirror.tasks,
            mirror.completions,
            mirror.queue.filter((entry) => entry.accepted),
            accountId,
            w.workspaceId,
            w.role,
            () => zone,
            instant,
          );
          return {
            complete: cursor !== null,
            local,
            delta: local - count(accepted.tasks),
          };
        }),
      )
    : [];
  if (navigator.onLine) {
    const { data } = await countTasks({
      path: { workspaceId },
      query: { scope: 'all' },
    }).catch(() => ({ data: undefined }));
    if (data)
      return Math.max(
        0,
        data.count + cached.reduce((sum, c) => sum + c.delta, 0),
      );
  }
  if (!store || !cached.length || cached.some((w) => !w.complete)) return null;
  return cached.reduce((sum, c) => sum + c.local, 0);
}
