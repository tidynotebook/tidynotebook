/**
 * The work on closed notes that follows the first full read of the feed. The
 * first screen must not wait for it, so this module loads on demand.
 */
import type { LocalStore } from '@tidynotebook/sync';
import { askNoteFate, forgetDeletedNotes } from './deleted-notes.ts';
import { saveWaitingWords } from './waiting-words.ts';
import type { WordsPlace } from './write-waiting-words.ts';

/**
 * Saves the words that an earlier page left with no version, and forgets the
 * notes that were deleted for good. Work that fails here stays as it is, and
 * the next start tries again.
 */
export async function tidyClosedNotes(
  store: LocalStore,
  place: WordsPlace,
  mayWrite: () => boolean,
  mayRun: () => Promise<boolean>,
  signal: AbortSignal,
): Promise<void> {
  await saveWaitingWords(
    store,
    place,
    async () => mayWrite() && (await mayRun()) && mayWrite(),
  ).catch(() => {});
  await forgetDeletedNotes(
    store,
    place,
    (fileId) => askNoteFate(place.workspaceId, fileId, signal),
    mayRun,
  ).catch(() => {});
}
