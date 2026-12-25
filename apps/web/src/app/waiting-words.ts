import { useCallback, useContext, useRef } from 'react';
import type { LocalStore, SyncNotice } from '@tidynotebook/sync';
import { askNoteFate, forgetDeletedNotes } from '../lib/deleted-notes.ts';
import { saveWaitingWords } from '../lib/waiting-words.ts';
import type { WordsPlace } from '../lib/write-waiting-words.ts';
import type { TabNotices } from '../pwa/notices.ts';
import { NoticesContext } from './sync-context.ts';
import { mayWriteIn, useWorkspace } from './workspace.ts';

type Announce = (notice: SyncNotice) => void;

/** Whether the person can write in the workspace, as far as this tab knows. */
export function useMayWrite(workspaceId: string | null): boolean {
  return mayWriteIn(useWorkspace().state, workspaceId);
}

/**
 * Saves the words that have no version. An earlier page can leave such words,
 * and a server that lost accepted work leaves more of them. The engine tells
 * when: it sends the queue and reads the whole feed first, and only the tab
 * that holds the lease runs a pass. The words go in groups, and the next group
 * waits until the engine sent the one before it. An open workspace then forgets
 * the notes that were deleted for good, one time for each engine.
 */
export function savesWaitingWords(
  store: LocalStore,
  place: WordsPlace,
  options: {
    readonly gate: TabNotices['gate'];
    readonly mayWrite: () => boolean;
    readonly signal: AbortSignal;
    readonly isOpen: boolean;
  },
): (announce: Announce) => Announce {
  const { gate, mayWrite, signal } = options;
  const mayRun = async (): Promise<boolean> =>
    !signal.aborted && (await gate.hold()) && !signal.aborted;
  let wordsWait = true;
  let runs = false;
  let isTidy = !options.isOpen;
  const run = async (): Promise<void> => {
    runs = true;
    wordsWait = false;
    // Work that fails here stays as it is, and the next start tries again.
    const hasMore = await saveWaitingWords(
      store,
      place,
      async () => mayWrite() && (await mayRun()) && mayWrite(),
    ).catch(() => false);
    if (hasMore) wordsWait = true;
    runs = false;
    if (isTidy) return;
    isTidy = true;
    await forgetDeletedNotes(
      store,
      place,
      (fileId) => askNoteFate(place.workspaceId, fileId, signal),
      mayRun,
    ).catch(() => {});
  };
  return (announce) => (notice) => {
    announce(notice);
    if (notice.kind === 'work-returns') wordsWait = true;
    if (notice.kind === 'current' && wordsWait && !runs) void run();
  };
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
    (announce, signal) =>
      store === null ||
      accountId === null ||
      workspaceId === null ||
      notices === null
        ? announce
        : savesWaitingWords(
            store,
            { accountId, workspaceId },
            {
              gate: notices.gate,
              mayWrite: () => mayWrite.current,
              signal,
              isOpen: true,
            },
          )(announce),
    [store, accountId, workspaceId, notices],
  );
}
