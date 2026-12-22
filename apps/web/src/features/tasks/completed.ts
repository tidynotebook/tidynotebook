import {
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type { Task, TaskCompletion } from '@tidynotebook/core';
import type { LocalStore } from '@tidynotebook/sync';
import { OlderCompletions } from './older-completions.tsx';

type Item = { task: Task; completion: TaskCompletion };

function useOlderCompletions(
  store: LocalStore | null,
  accountId: string,
  workspaceId: string,
  recent: readonly TaskCompletion[],
  ready: boolean,
) {
  const [items, setItems] = useState<readonly Item[]>([]);
  const [next, setNext] = useState<readonly Item[]>([]);
  const [busy, setBusy] = useState(false),
    [failed, setFailed] = useState(false);
  const [revision, setRevision] = useState(0);
  const cursor = useRef<string | null>(null),
    finished = useRef(false),
    pending = useRef<AbortController | null>(null);
  useEffect(() => {
    if (!store) return;
    return store.subscribe((change) => {
      if (
        change.accountId !== accountId ||
        change.workspaceId !== workspaceId ||
        (change.kind !== 'task' && change.kind !== 'reset')
      )
        return;
      setRevision((value) => value + 1);
    });
  }, [store, accountId, workspaceId]);
  const firstPage = useEffectEvent(() => {
    void prepare([]);
  });
  useEffect(() => {
    if (!ready) return;
    cursor.current = null;
    finished.current = false;
    setItems([]);
    setNext([]);
    setBusy(false);
    setFailed(false);
    firstPage();
    return () => {
      pending.current?.abort();
      pending.current = null;
    };
  }, [ready, recent, revision]);
  async function prepare(visible: readonly Item[]) {
    if (pending.current || finished.current) return;
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    setFailed(false);
    const known = new Set([
      ...recent.map((c) => c.id),
      ...visible.map((i) => i.completion.id),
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
        finished.current = page.nextCursor === null;
        if (added.length) {
          setNext(added);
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
  function more() {
    if (pending.current) return [];
    const visible = [...items, ...next];
    setItems(visible);
    setNext([]);
    void prepare(visible);
    return next.map(({ completion }) => completion.id);
  }
  return { items, more, busy, available: next.length > 0, failed };
}

export type CompletionHistory = ReturnType<typeof useOlderCompletions>;

export function CompletedTaskHistory({
  store,
  accountId,
  workspaceId,
  recent,
  loading,
  unsynced,
  children,
}: {
  store: LocalStore | null;
  accountId: string;
  workspaceId: string;
  recent: readonly TaskCompletion[];
  loading: boolean;
  /** The first sync runs, so the device holds no completion yet. */
  unsynced: boolean;
  /** Gets the control for more with the history, so one chunk holds both. */
  children: (
    history: CompletionHistory,
    Older: typeof OlderCompletions,
  ) => ReactNode;
}) {
  const history = useOlderCompletions(
    store,
    accountId,
    workspaceId,
    recent,
    !loading && store !== null && accountId !== '',
  );
  const showFirst = unsynced && history.items.length === 0 && history.available;
  const more = useEffectEvent(() => {
    history.more();
  });
  useEffect(() => {
    if (showFirst) more();
  }, [showFirst]);
  return children(history, OlderCompletions);
}
