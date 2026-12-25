import { useCallback, useContext, useRef } from 'react';
import type { LocalStore, SyncNotice } from '@tidynotebook/sync';
import { askNoteFate, forgetDeletedNotes } from '../lib/deleted-notes.ts';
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
 * Saves the words that an earlier page left with no version, and forgets the
 * notes that were deleted for good, one time for each engine and after each
 * full download. The words of a note that came back from Trash go after the
 * restore. The engine tells when: it reads the whole feed first, and only the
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
      let isAllDue = true;
      const restored = new Set<string>();
      const stop = store?.subscribe((change) => {
        if (
          change.restored === true &&
          change.accountId === accountId &&
          change.workspaceId === workspaceId &&
          change.fileId !== null
        )
          restored.add(change.fileId);
      });
      signal.addEventListener('abort', () => stop?.(), { once: true });
      return (notice) => {
        announce(notice);
        if (notice.kind === 'snapshot-activated') isAllDue = true;
        if (notice.kind !== 'current' || (!isAllDue && restored.size === 0))
          return;
        if (store === null || accountId === null || workspaceId === null)
          return;
        const isAll = isAllDue;
        const fileIds = isAll ? undefined : [...restored];
        isAllDue = false;
        restored.clear();
        const place = { accountId, workspaceId };
        const mayRun = async (): Promise<boolean> =>
          !signal.aborted &&
          (await notices?.gate.hold()) === true &&
          !signal.aborted;
        const tidy = async (): Promise<void> => {
          // Work that fails here stays as it is, and the next start tries again.
          await saveWaitingWords(
            store,
            place,
            async () =>
              mayWrite.current && (await mayRun()) && mayWrite.current,
            fileIds,
          ).catch(() => {});
          if (!isAll) return;
          await forgetDeletedNotes(
            store,
            place,
            (fileId) => askNoteFate(workspaceId, fileId, signal),
            mayRun,
          ).catch(() => {});
        };
        void tidy();
      };
    },
    [store, accountId, workspaceId, notices],
  );
}
