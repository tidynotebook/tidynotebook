import type {
  LocalStore,
  TaskQueueEntry,
  RecoveryRecord,
} from '@tidynotebook/sync';
import { createCoalescedRead } from '../../lib/coalesced-read.ts';
import { type ParkedSave, parkedSaves } from '../../lib/parked-saves.ts';
import { useState, useCallback, useEffect } from 'react';
import { useChannelAttention } from '../../pwa/channel-attention.ts';

/** Reads the parked saves of one workspace and keeps the count current. */
export function useParkedSaves(
  store: LocalStore | null,
  accountId: string | null,
  workspaceId: string | null,
): {
  readonly saves: readonly ParkedSave[];
  readonly tasks: readonly TaskQueueEntry[];
  readonly error: string | null;
  readonly reload: () => void;
} {
  const [records, setRecords] = useState<readonly RecoveryRecord[]>([]);
  const [taskRows, setTaskRows] = useState<{
    accountId: string;
    workspaceId: string;
    tasks: readonly TaskQueueEntry[];
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [generation, setGeneration] = useState(0);

  const reload = useCallback(() => {
    setGeneration((current) => current + 1);
  }, []);

  useEffect(() => {
    if (store === null || accountId === null || workspaceId === null) {
      setRecords([]);
      return;
    }
    const activeStore = store;
    let cancelled = false;
    const load = createCoalescedRead(async () => {
      try {
        const [kept, commands] = await Promise.all([
          activeStore.recover(accountId, workspaceId),
          activeStore.tasks.list(accountId, workspaceId),
        ]);
        if (cancelled) return;
        setTaskRows({
          accountId,
          workspaceId,
          tasks: commands.filter((task) => task.refusal !== null),
        });
        setRecords(kept.filter((record) => record.accountId === accountId));
        setError(null);
      } catch {
        if (!cancelled) setError('Kept work is unavailable on this device.');
      }
    });
    load.ask();
    const unsubscribe = activeStore.subscribe((change) => {
      // Draft writes happen on every keystroke and never change kept work,
      // so only the durable kinds trigger a reread.
      if (
        change.accountId === accountId &&
        change.workspaceId === workspaceId &&
        (change.kind === 'conflict' ||
          change.kind === 'queue' ||
          change.kind === 'reset')
      )
        load.ask();
    });
    return () => {
      cancelled = true;
      load.stop();
      unsubscribe();
    };
  }, [store, accountId, workspaceId, generation]);

  return {
    saves: parkedSaves(
      records.filter(
        (record) =>
          record.accountId === accountId && record.workspaceId === workspaceId,
      ),
    ),
    tasks:
      taskRows?.accountId === accountId && taskRows?.workspaceId === workspaceId
        ? taskRows.tasks
        : [],
    error,
    reload,
  };
}

/** How many saves of one workspace wait for attention. */
export function useAttentionCount(
  store: LocalStore | null,
  accountId: string | null,
  workspaceId: string | null,
): number {
  const { saves, tasks } = useParkedSaves(store, accountId, workspaceId);
  return saves.length + tasks.length + useChannelAttention(accountId).length;
}
