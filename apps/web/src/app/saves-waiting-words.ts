import type { LocalStore, SyncNotice } from '@tidynotebook/sync';
import { askNoteFate, forgetDeletedNotes } from '../lib/deleted-notes.ts';
import { untilNoteCloses } from '../lib/open-note-lock.ts';
import { endReturnedWords, returnedWordsWait } from '../lib/returned-notes.ts';
import { saveWaitingWords } from '../lib/waiting-words.ts';
import type { WordsPlace } from '../lib/write-waiting-words.ts';
import type { TabNotices } from '../pwa/notices.ts';

/** Sends the notes of a day again that an earlier release parked. */
async function sendDayNotes(
  store: LocalStore,
  place: WordsPlace,
  maySave: () => Promise<boolean>,
): Promise<void> {
  const kept = await store.recover(place.accountId, place.workspaceId);
  if (!kept.some(({ code }) => code === 'path_conflict')) return;
  const { retryDayNotes } =
    await import('../features/attention/retry-day-notes.ts');
  await retryDayNotes({ store, ...place }, maySave);
}

/**
 * Saves the words that have no version. The engine tells when: it sends the
 * queue and reads the whole feed first, and only the tab that holds the lease
 * runs a pass. An open workspace saves what an earlier page left, sends the
 * parked notes of a day again, and forgets the notes that were deleted for good,
 * one time for each engine. The words that
 * a server lost go from each workspace. They go in groups, and the next group
 * waits until the engine sent the one before it. The words of an open note go
 * with its next save, or when it closes.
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
): (notice: SyncNotice) => void {
  const { gate, mayWrite, signal } = options;
  const mayRun = async (): Promise<boolean> =>
    !signal.aborted && (await gate.hold()) && !signal.aborted;
  let wordsWait = options.isOpen || returnedWordsWait(place);
  let runs = false;
  let isTidy = !options.isOpen;
  // The setting that says it can be missing in a browser with full storage.
  let isReturn = false;
  let fileIds: readonly string[] | undefined;
  const runWhenOneCloses = async (open: readonly string[]): Promise<void> => {
    const found = new AbortController();
    const either = AbortSignal.any([signal, found.signal]);
    const isClosed = await Promise.race(
      open.map((fileId) => untilNoteCloses(fileId, either)),
    );
    found.abort();
    if (!isClosed || signal.aborted) return;
    if (runs) wordsWait = true;
    else await run();
  };
  const saveReturned = async (canWrite: () => Promise<boolean>) => {
    isReturn = false;
    const { end, left, open } = await saveWaitingWords(store, place, canWrite, {
      fileIds,
    });
    // Another loss came during the run, so the next one reads all notes again.
    fileIds = undefined;
    if (isReturn) return;
    if (end === 'done' && open.length === 0) {
      endReturnedWords(place);
      return;
    }
    isReturn = true;
    if (end === 'stopped') return;
    fileIds = [...left, ...open];
    if (end === 'more') wordsWait = true;
    else void runWhenOneCloses(open);
  };
  const run = async (): Promise<void> => {
    runs = true;
    wordsWait = false;
    isReturn ||= returnedWordsWait(place);
    const canWrite = async () => mayWrite() && (await mayRun()) && mayWrite();
    // Work that fails here stays as it is, and the next start tries again.
    await (
      isReturn
        ? saveReturned(canWrite)
        : saveWaitingWords(store, place, canWrite)
    ).catch(() => {});
    runs = false;
    if (isTidy) return;
    isTidy = true;
    await sendDayNotes(store, place, canWrite).catch(() => {});
    await forgetDeletedNotes(
      store,
      place,
      (fileId) => askNoteFate(place.workspaceId, fileId, signal),
      mayRun,
    ).catch(() => {});
  };
  return (notice) => {
    if (notice.kind === 'work-returns') {
      wordsWait = true;
      isReturn = true;
    }
    if (notice.kind === 'current' && wordsWait && !runs) void run();
  };
}
