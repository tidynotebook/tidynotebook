import {
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type { Task, TaskCompletion } from '@notesapp/core';
import type { LocalStore } from '@notesapp/sync';

type Item = { task: Task; completion: TaskCompletion };

function useOlderCompletions(
  store: LocalStore | null,
  accountId: string,
  workspaceId: string,
  recent: readonly TaskCompletion[],
) {
  const [items, setItems] = useState<readonly Item[]>([]);
  const [busy, setBusy] = useState(false),
    [finished, setFinished] = useState(false),
    [failed, setFailed] = useState(false);
  const cursor = useRef<string | null>(null),
    pending = useRef<AbortController | null>(null);
  useEffect(() => {
    if (!store) return;
    const stop = store.subscribe((change) => {
      if (
        change.accountId !== accountId ||
        change.workspaceId !== workspaceId ||
        (change.kind !== 'task' && change.kind !== 'reset')
      )
        return;
      pending.current?.abort();
      pending.current = null;
      cursor.current = null;
      setItems([]);
      setBusy(false);
      setFailed(false);
      setFinished(false);
    });
    return () => {
      stop();
      pending.current?.abort();
    };
  }, [store, accountId, workspaceId]);
  async function more() {
    if (pending.current || finished) return;
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    setFailed(false);
    const known = new Set([
      ...recent.map((c) => c.id),
      ...items.map((i) => i.completion.id),
    ]);
    try {
      const { completionPages } = await import('./completion-pages.ts');
      for await (const page of completionPages(
        workspaceId,
        cursor.current,
        controller.signal,
      )) {
        if (controller.signal.aborted) return;
        const added = page.items.filter(
          (item) => !known.has(item.completion.id),
        );
        cursor.current = page.nextCursor;
        setFinished(page.nextCursor === null);
        if (added.length) {
          setItems((previous) => [...previous, ...added]);
          return;
        }
      }
    } catch {
      if (!controller.signal.aborted) setFailed(true);
    } finally {
      if (pending.current === controller) {
        pending.current = null;
        if (!controller.signal.aborted) setBusy(false);
      }
    }
  }
  return { items, more, busy, finished, failed };
}

export type CompletionHistory = ReturnType<typeof useOlderCompletions>;

export function CompletedTaskHistory({
  store,
  accountId,
  workspaceId,
  recent,
  loading,
  children,
}: {
  store: LocalStore | null;
  accountId: string;
  workspaceId: string;
  recent: readonly TaskCompletion[];
  loading: boolean;
  children: (history: CompletionHistory) => ReactNode;
}) {
  const history = useOlderCompletions(store, accountId, workspaceId, recent);
  const loadEmptyHistory = useEffectEvent(() => void history.more());
  const checkEmptyHistory = !loading && recent.length === 0;
  useEffect(() => {
    if (store && accountId && checkEmptyHistory) loadEmptyHistory();
  }, [store, accountId, workspaceId, checkEmptyHistory]);
  return children(history);
}
