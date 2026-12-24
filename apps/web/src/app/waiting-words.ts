import { useCallback, useContext, useRef } from 'react';
import type { LocalStore, SyncNotice } from '@tidynotebook/sync';
import {
  askNoteFate,
  removeDeletedDocuments,
} from '../lib/deleted-documents.ts';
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
 * Saves the words that an earlier page left with no version, and removes the
 * documents of notes that were deleted permanently, one time for each engine.
 * The engine tells when: it reads the whole feed first, and only the tab that
 * holds the lease runs a pass.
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
        const place = { accountId, workspaceId };
        const mayRun = async (): Promise<boolean> =>
          !signal.aborted && (await notices?.gate.hold()) === true;
        saveWaitingWords(
          store,
          place,
          async () => mayWrite.current && (await mayRun()),
        )
          .catch(() => {
            // The words stay in the document, and the next start tries again.
          })
          .then(() =>
            removeDeletedDocuments(
              store,
              place,
              (fileId) => askNoteFate(workspaceId, fileId, signal),
              mayRun,
            ),
          )
          .catch(() => {
            // The documents stay, and the next start asks again.
          });
      };
    },
    [store, accountId, workspaceId, notices],
  );
}
