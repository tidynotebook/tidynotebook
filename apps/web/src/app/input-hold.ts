import { useLayoutEffect, useState } from 'react';
import type { LocalStore } from '@tidynotebook/sync';
import { checkBlocked } from '../lib/freshness.ts';
import { createInputHold, type InputHold } from '../lib/input-hold.ts';
import type { SyncState } from '../lib/sync-state.ts';

/**
 * The hold of the open workspace. It starts in the commit that opens the
 * workspace, so its read runs while the note loads and no editor opens first.
 */
export function useInputHold(
  store: LocalStore | null,
  accountId: string | null,
  workspaceId: string | null,
  online: boolean,
  state: SyncState,
): InputHold {
  const [hold] = useState(() =>
    createInputHold({
      now: Date.now,
      defer: (run, ms) => {
        const timer = window.setTimeout(run, ms);
        return () => {
          window.clearTimeout(timer);
        };
      },
    }),
  );
  const checkable = online && !checkBlocked(state);
  useLayoutEffect(() => {
    hold.checkable(checkable);
  }, [hold, checkable]);
  useLayoutEffect(() => {
    if (store === null || accountId === null || workspaceId === null) return;
    hold.open(() => store.readCurrentAt(accountId, workspaceId));
    return hold.close;
  }, [hold, store, accountId, workspaceId]);
  return hold;
}
