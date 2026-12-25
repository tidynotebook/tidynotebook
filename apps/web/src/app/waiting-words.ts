import { useCallback, useContext, useRef } from 'react';
import type { LocalStore, SyncNotice } from '@tidynotebook/sync';
import { hearWithWords } from './hear-waiting-words.ts';
import { NoticesContext } from './sync-context.ts';
import { mayWriteIn, useWorkspace } from './workspace.ts';

type Announce = (notice: SyncNotice) => void;

/** Whether the person can write in the workspace, as far as this tab knows. */
export function useMayWrite(workspaceId: string | null): boolean {
  return mayWriteIn(useWorkspace().state, workspaceId);
}

/** `savesWaitingWords` for the engine of the open workspace. */
export function useWaitingWords(
  store: LocalStore | null,
  accountId: string | null,
  workspaceId: string | null,
): (announce: Announce, signal: AbortSignal) => Announce {
  const notices = useContext(NoticesContext);
  const mayWrite = useRef(false);
  mayWrite.current = useMayWrite(workspaceId);
  return useCallback(
    (announce, signal) => {
      if (
        store === null ||
        accountId === null ||
        workspaceId === null ||
        notices === null
      )
        return announce;
      const hearWords = hearWithWords(
        store,
        { accountId, workspaceId },
        {
          gate: notices.gate,
          mayWrite: () => mayWrite.current,
          signal,
          isOpen: true,
        },
      );
      return (notice) => {
        announce(notice);
        hearWords(notice);
      };
    },
    [store, accountId, workspaceId, notices],
  );
}
