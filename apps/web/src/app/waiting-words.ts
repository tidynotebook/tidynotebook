import { useCallback, useContext, useRef } from 'react';
import type { LocalStore, SyncNotice } from '@tidynotebook/sync';
import { hearWithWords } from './hear-waiting-words.ts';
import { NoticesContext } from './sync-context.ts';
import { mayWriteIn, useWorkspace, writeAccessIn } from './workspace.ts';

type Announce = (notice: SyncNotice) => void;

/** Whether the person can write in the workspace, as far as this tab knows. */
export function useMayWrite(workspaceId: string | null): boolean {
  return mayWriteIn(useWorkspace().state, workspaceId);
}

/** The options of the engine of the open workspace, with `savesWaitingWords`. */
export function useWaitingWords(
  store: LocalStore | null,
  accountId: string | null,
  workspaceId: string | null,
): (
  announce: Announce,
  signal: AbortSignal,
) => {
  readonly announce: Announce;
  readonly mayWrite: () => boolean | undefined;
} {
  const notices = useContext(NoticesContext);
  const mayWrite = useRef<boolean | undefined>(undefined);
  mayWrite.current = writeAccessIn(useWorkspace().state, workspaceId);
  return useCallback(
    (announce, signal) => {
      const mayWriteNow = () => mayWrite.current;
      if (
        store === null ||
        accountId === null ||
        workspaceId === null ||
        notices === null
      )
        return { announce, mayWrite: mayWriteNow };
      const hearWords = hearWithWords(
        store,
        { accountId, workspaceId },
        {
          gate: notices.gate,
          mayWrite: () => mayWriteNow() === true,
          signal,
          isOpen: true,
        },
      );
      return {
        announce: (notice) => {
          announce(notice);
          hearWords(notice);
        },
        mayWrite: mayWriteNow,
      };
    },
    [store, accountId, workspaceId, notices],
  );
}
