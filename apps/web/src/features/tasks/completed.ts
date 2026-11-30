import { useEffect, useRef, useState } from 'react';
import { listCompletions } from '@notesapp/api-client';
import type { Task, TaskCompletion } from '@notesapp/core';
import type { LocalStore } from '@notesapp/sync';

type Item = { task: Task; completion: TaskCompletion };

export function useOlderCompletions(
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
      let after = cursor.current;
      do {
        const answer: Awaited<ReturnType<typeof listCompletions>> =
          await listCompletions({
            path: { workspaceId },
            query: { limit: 100, ...(after ? { cursor: after } : {}) },
            signal: controller.signal,
          });
        if (controller.signal.aborted) return;
        if (!answer.data) {
          setFailed(true);
          return;
        }
        const added = answer.data.items.filter(
          (item) => !known.has(item.completion.id),
        );
        after = answer.data.nextCursor;
        cursor.current = after;
        setFinished(after === null);
        if (added.length) {
          setItems((previous) => [...previous, ...added]);
          return;
        }
      } while (after);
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
