import { signOut as signOutRequest } from '@tidynotebook/api-client';
import type { LocalStore } from '@tidynotebook/sync';
import {
  forgetFavourites,
  forgetIdleFavourites,
} from '../lib/forget-favourites.ts';
import {
  forgetFolderLists,
  forgetIdleFolderLists,
} from '../lib/folder-lists.ts';
import {
  forgetIdleKeptNoteKeys,
  forgetKeptNoteKeys,
} from '../lib/kept-note-keys.ts';
import {
  forgetIdleTaskWords,
  forgetTaskWords,
} from '../lib/forget-task-words.ts';
import {
  forgetIdleOpenedNotes,
  forgetOpenedNotes,
} from '../lib/opened-notes.ts';
import { closeAccountInTabs } from './account-tabs.ts';
import { dropKeptImagesOf } from '../lib/kept-images.ts';
import { forgetPushChannel } from './push.ts';
import { removeSharedItemsOf } from './shared-items.ts';

/** Why a sign-out cannot continue yet. */
export class SignOutBlockedError extends Error {
  readonly code: 'needs-discard';

  constructor(code: 'needs-discard', detail: string) {
    super(detail);
    this.name = 'SignOutBlockedError';
    this.code = code;
  }
}

/** Revokes the server session through the generated client. */
export function revokeSessionViaClient(): Promise<void> {
  return forgetPushChannel()
    .catch(() => undefined)
    .then(() => signOutRequest({ body: {} }))
    .then(({ response, error }) => {
      if (response?.status !== 401 && (error || !response?.ok))
        throw new Error('Sign-out failed.');
    });
}

/**
 * Removes the private data of an account, the shared items it can see, the
 * images that are not in its notes yet, its opened notes, its closed sections
 * and last places, its folder lists, the words in its tasks that nobody saved
 * and its favourites, also with a change that waits.
 */
export async function clearAccount(
  store: LocalStore | null,
  accountId: string,
): Promise<void> {
  try {
    await removeSharedItemsOf(globalThis.caches, accountId);
    await dropKeptImagesOf(globalThis.caches, accountId);
  } catch {
    // A page with no cache storage holds no item. An item that stays here
    // belongs to its account, so no other person sees it.
  }
  try {
    forgetOpenedNotes(accountId);
    forgetFavourites(accountId);
    forgetFolderLists(accountId);
    forgetKeptNoteKeys(accountId);
    forgetTaskWords(accountId);
  } catch {
    // A page with no local storage holds none of them.
  }
  await store?.clearPrivateData(accountId);
}

/** Counts the queued mutations of several workspaces. */
async function pendingCount(
  store: LocalStore,
  accountId: string,
  workspaceIds: readonly string[],
): Promise<number> {
  let total = 0;
  for (const workspaceId of workspaceIds)
    total += (await store.pending(accountId, workspaceId)).length;
  return total;
}

/**
 * Signs out one account.
 *
 * Online sign-out needs settled work or an explicit discard, then revokes
 * the session through the generated client and clears private local data.
 * Offline sign-out needs an explicit discard, clears private local data,
 * and records a sign-out marker because the HttpOnly session cannot be
 * revoked without a connection.
 */
export async function signOut(
  store: LocalStore,
  accountId: string,
  workspaceIds: readonly string[],
  online: boolean,
  discardPending: boolean,
  revokeSession: () => Promise<void> = revokeSessionViaClient,
): Promise<void> {
  const pending = await pendingCount(store, accountId, workspaceIds);
  if (pending > 0 && !discardPending)
    throw new SignOutBlockedError(
      'needs-discard',
      'Pending changes wait on this device. Settle them online or discard them explicitly.',
    );
  if (!online) {
    await forgetPushChannel().catch(() => undefined);
    closeAccountInTabs();
    await clearAccount(store, accountId);
    await store.setSignOutMarker(accountId);
    return;
  }
  await revokeSession();
  closeAccountInTabs();
  await clearAccount(store, accountId);
  await store.clearSignOutMarker(accountId);
}

/**
 * Ends the uploads of this page. The files wait on the device for their
 * account, and the person agreed to lose a file that only the page has.
 */
async function stopPageImages(): Promise<void> {
  const { imageQueue } = await import('../features/editor/image-queue.ts');
  await imageQueue.stop();
  await imageQueue.clear();
}

/**
 * Signs out and keeps the work that waits for the server.
 *
 * The session is revoked first. No account is signed in after that, so the
 * private data of every account of this origin that holds no work leaves the
 * device, and a partition with a queued save, kept text or unsaved draft text
 * stays for the next sign-in. So does a shared item, which only its account can
 * see. A reset that fails leaves the data for the next
 * sign-in to delete, and the sign-out itself still counts.
 */
export async function signOutKeepingWork(
  store: LocalStore | null,
  revokeSession: () => Promise<void> = revokeSessionViaClient,
  stopImages: () => Promise<void> = stopPageImages,
): Promise<void> {
  await revokeSession();
  closeAccountInTabs();
  await stopImages().catch(() => {});
  try {
    forgetIdleOpenedNotes(null);
    forgetIdleFavourites(null);
    forgetIdleFolderLists(null);
    forgetIdleKeptNoteKeys(null);
    forgetIdleTaskWords(null);
    await store?.clearIdleAccounts(null);
  } catch {
    // Stated above.
  }
}

/**
 * Completes a pending offline sign-out on reconnect.
 *
 * Revocation runs through the generated client before anything is
 * restored, and the marker is cleared only after revocation succeeds, so a
 * failed revocation retries on the next reconnect. Returns `true` when a
 * marker was processed.
 */
export async function completePendingSignOut(
  store: LocalStore,
  accountId: string,
  revokeSession: () => Promise<void> = revokeSessionViaClient,
): Promise<boolean> {
  if (!(await store.hasSignOutMarker(accountId))) return false;
  await revokeSession();
  await store.clearSignOutMarker(accountId);
  return true;
}
