import { useCallback, useContext, useRef } from 'react';
import type { LocalStore, SyncNotice } from '@tidynotebook/sync';
import { saveWaitingWords } from '../lib/waiting-words.ts';
import { NoticesContext } from './sync-context.ts';
import { useWorkspaceRole } from './workspace.ts';

type Announce = (notice: SyncNotice) => void;

/** Whether the person can write in the workspace, as far as this tab knows. */
export function useMayWrite(workspaceId: string | null): boolean {
  const role = useWorkspaceRole(workspaceId ?? '');
  return role !== undefined && role !== 'viewer';
}

/**
 * Saves the words that an earlier page left with no version, one time for each
 * engine. The engine tells when: it reads the whole feed first, and only the
 * tab that holds the lease runs a pass.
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
        const isAllowed = (): boolean => mayWrite.current && !signal.aborted;
        saveWaitingWords(
          store,
          { accountId, workspaceId },
          async () =>
            isAllowed() && (await notices?.gate.hold()) === true && isAllowed(),
        ).catch(() => {
          // The words stay in the document, and the next start tries again.
        });
      };
    },
    [store, accountId, workspaceId, notices],
  );
}
