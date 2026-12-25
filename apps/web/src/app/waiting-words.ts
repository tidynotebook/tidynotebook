import { useCallback, useContext, useRef } from 'react';
import type { LocalStore, SyncNotice } from '@tidynotebook/sync';
import { askNoteFate, forgetDeletedNotes } from '../lib/deleted-notes.ts';
import { saveWaitingWords } from '../lib/waiting-words.ts';
import { NoticesContext } from './sync-context.ts';
import { useWorkspaceRole } from './workspace.ts';

type Announce = (notice: SyncNotice) => void;

/** Sends the notes of a day again that an earlier release parked. */
async function sendDayNotes(
  store: LocalStore,
  place: { readonly accountId: string; readonly workspaceId: string },
  maySave: () => Promise<boolean>,
): Promise<void> {
  const kept = await store.recover(place.accountId, place.workspaceId);
  if (!kept.some(({ code }) => code === 'path_conflict')) return;
  const { retryDayNotes } =
    await import('../features/attention/retry-day-notes.ts');
  await retryDayNotes({ store, ...place }, maySave);
}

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
        const place = { accountId, workspaceId };
        const mayRun = async (): Promise<boolean> =>
          !signal.aborted &&
          (await notices?.gate.hold()) === true &&
          !signal.aborted;
        const tidy = async (): Promise<void> => {
          // Work that fails here stays as it is, and the next start tries again.
          const maySave = async (): Promise<boolean> =>
            mayWrite.current && (await mayRun()) && mayWrite.current;
          await saveWaitingWords(store, place, maySave).catch(() => {});
          await sendDayNotes(store, place, maySave).catch(() => {});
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
