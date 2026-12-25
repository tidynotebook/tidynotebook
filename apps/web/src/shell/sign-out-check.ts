import type { LocalStore } from '@tidynotebook/sync';
import { noteWordsWait } from '../lib/note-typing.ts';
import { hasUnwrittenWords, saveOpenNotes } from '../lib/save-open-notes.ts';
import { findWaitingWork, type WaitingWork } from '../lib/waiting-words.ts';

/** What a sign-out must ask about. */
export type SignOutCheck = {
  readonly waiting: WaitingWork;
  /** Whether an item of another app waits too. */
  readonly sharedToo: boolean;
};

/** Sends the waiting work, and answers what stays on this device. */
export async function checkSignOut(
  store: LocalStore,
  place: { readonly accountId: string; readonly workspaceId: string },
  maySend: boolean,
): Promise<SignOutCheck> {
  const found = await findWaitingWork(store, place, maySend, {
    save: saveOpenNotes,
    unwritten: () => hasUnwrittenWords() || noteWordsWait(),
  });
  const sharedToo = await import('../pwa/shared-items.ts')
    .then((items) => items.sharedItemWaits(place.accountId))
    .catch(() => false);
  return {
    waiting: found === 'none' && sharedToo ? 'shared' : found,
    sharedToo,
  };
}
