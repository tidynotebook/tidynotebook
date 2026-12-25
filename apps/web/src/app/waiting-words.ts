import { useCallback, useContext, useRef } from 'react';
import type { LocalStore, SyncNotice } from '@tidynotebook/sync';
import { NoticesContext } from './sync-context.ts';
import { useWorkspaceRole } from './workspace.ts';

type Announce = (notice: SyncNotice) => void;

/** Whether the person can write in the workspace, as far as this tab knows. */
export function useMayWrite(workspaceId: string | null): boolean {
  const role = useWorkspaceRole(workspaceId ?? '');
  return role !== undefined && role !== 'viewer';
}

/**
 * Saves the words that an earlier page left with no version, and forgets the
 * notes that were deleted for good, one time for each engine. The engine tells
 * when: it reads the whole feed first, and only the tab that holds the lease
 * runs a pass.
 */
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
      let saved = false;
      return (notice) => {
        announce(notice);
        if (notice.kind !== 'current' || saved) return;
        if (store === null || accountId === null || workspaceId === null)
          return;
        saved = true;
        const mayRun = async (): Promise<boolean> =>
          !signal.aborted &&
          (await notices?.gate.hold()) === true &&
          !signal.aborted;
        void import('../lib/tidy-closed-notes.ts').then(
          ({ tidyClosedNotes }) =>
            tidyClosedNotes(
              store,
              { accountId, workspaceId },
              () => mayWrite.current,
              mayRun,
              signal,
            ),
          () => {},
        );
      };
    },
    [store, accountId, workspaceId, notices],
  );
}
