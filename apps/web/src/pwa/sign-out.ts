/** Takes an account off this device. The lists are in `browser-records.ts`. */
import type { LocalStore } from '@tidynotebook/sync';
import {
  forgetAccountRecords,
  forgetIdleRecords,
} from '../lib/account-records.ts';
import { dropKeptImagesOf } from '../lib/kept-images.ts';
import { closeAccount, withPageImages } from './account-tabs.ts';
import { removeSharedItemsOf } from './shared-items.ts';

/** Removes what the device shows or holds outside the records of an account. */
async function clearDevice(): Promise<void> {
  try {
    globalThis.indexedDB.deleteDatabase('tidy-notebook-reminder-displays');
    await globalThis.caches.delete('notesapp-pinned-v1');
    const worker = await navigator.serviceWorker.getRegistration();
    for (const notification of (await worker?.getNotifications()) ?? [])
      notification.close();
  } catch {
    // A browser without one of them holds nothing there.
  }
}

/**
 * Removes the private data of an account, the shared items it can see, its
 * images that are not in a note yet and its records, also with a change that
 * waits.
 */
async function clearAccount(
  store: LocalStore | null,
  accountId: string,
): Promise<void> {
  try {
    await removeSharedItemsOf(globalThis.caches, accountId);
  } catch {
    // A page with no cache storage holds no item. An item that stays here
    // belongs to its account, so no other person sees it.
  }
  await withPageImages((images) => images.removeAccount(accountId));
  await dropKeptImagesOf(globalThis.caches, accountId).catch(() => {});
  try {
    forgetAccountRecords(accountId);
  } catch {
    // A page with no local storage holds none of them.
  }
  await clearDevice();
  await store?.clearPrivateData(accountId);
}

/** Signs out and removes everything of the account from this device. */
export async function signOutRemovingWork(
  store: LocalStore | null,
  accountId: string,
): Promise<void> {
  closeAccount(true);
  await clearAccount(store, accountId);
}

/**
 * Signs out and keeps the work that waits for the server.
 *
 * No account is signed in after that, so the private data of every account of
 * this origin that holds no work leaves the device, and a partition with a
 * queued save, kept text or unsaved draft text stays for the next sign-in. So
 * does a shared item, which only its account can see. A reset that fails leaves
 * the data for the next sign-in to delete, and the sign-out itself still counts.
 */
export async function signOutKeepingWork(
  store: LocalStore | null,
): Promise<void> {
  closeAccount();
  // The files wait on the device for their account. The person agreed to lose
  // a file that only this page has.
  await withPageImages(async (images) => {
    await images.stop();
    await images.clear();
  });
  try {
    forgetIdleRecords(null);
    await clearDevice();
    await store?.clearIdleAccounts(null);
  } catch {
    // Stated above.
  }
}
