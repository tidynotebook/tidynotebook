import { useCallback, useContext, useRef } from 'react';
import type { LocalStore, SyncNotice } from '@tidynotebook/sync';
import { askNoteFate, forgetDeletedNotes } from '../lib/deleted-notes.ts';
import { endReturnedWords, returnedWordsWait } from '../lib/returned-notes.ts';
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
 * Saves the words that have no version. The engine tells when: it sends the
 * queue and reads the whole feed first, and only the tab that holds the lease
 * runs a pass. An open workspace saves what an earlier page left, and forgets
 * the notes that were deleted for good, one time for each engine. The words that
 * a server lost go from each workspace. They go in groups, and the next group
 * waits until the engine sent the one before it.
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
  let wordsWait = options.isOpen || returnedWordsWait(place);
  let runs = false;
  let isTidy = !options.isOpen;
  const run = async (): Promise<void> => {
    runs = true;
    wordsWait = false;
    // Work that fails here stays as it is, and the next start tries again.
    const isReturn = returnedWordsWait(place);
    const end = await saveWaitingWords(
      store,
      place,
      async () => mayWrite() && (await mayRun()) && mayWrite(),
      isReturn,
    ).catch(() => 'stopped' as const);
    if (isReturn && end === 'more') wordsWait = true;
    if (isReturn && end === 'done') endReturnedWords(place);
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

/** The options of the engine of the open workspace, with `savesWaitingWords`. */
export function useWaitingWords(
  store: LocalStore | null,
  accountId: string | null,
  workspaceId: string | null,
): (
  announce: Announce,
  signal: AbortSignal,
) => { readonly announce: Announce; readonly mayWrite: () => boolean } {
  const notices = useContext(NoticesContext);
  const mayWrite = useRef(false);
  mayWrite.current = useMayWrite(workspaceId);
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
      const saving = savesWaitingWords(
        store,
        { accountId, workspaceId },
        { gate: notices.gate, mayWrite: mayWriteNow, signal, isOpen: true },
      );
      return { announce: saving(announce), mayWrite: mayWriteNow };
    },
    [store, accountId, workspaceId, notices],
  );
}
