import { useState } from 'react';
import { updatePreferences } from '@tidynotebook/api-client';
import type { TaskListSort } from '@tidynotebook/core';
import { useSession } from '../../app/session.ts';
import type { TaskListId } from './lists.ts';

export function useTaskListSort(list: TaskListId) {
  const { account, adoptPreferences } = useSession();
  const [pending, setPending] = useState<TaskListSort | null>(null);
  const [failed, setFailed] = useState(false);
  const saved =
    list === 'completed'
      ? 'default'
      : (account?.preferences.tasks?.listSorts?.[list] ?? 'default');
  const sort = pending ?? saved;

  async function choose(next: TaskListSort) {
    if (list === 'completed' || !account || pending || next === saved) return;
    setPending(next);
    setFailed(false);
    try {
      const result = await updatePreferences({
        body: { tasks: { listSorts: { [list]: next } } },
      });
      if (!result.data) throw new Error();
      adoptPreferences(result.data);
    } catch {
      setFailed(true);
    } finally {
      setPending(null);
    }
  }

  return { sort, choose, failed, busy: pending !== null };
}
