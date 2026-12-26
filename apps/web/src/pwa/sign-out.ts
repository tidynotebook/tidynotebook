/** Takes an account off this device. The lists are in `browser-records.ts`. */
import type { LocalStore } from '@tidynotebook/sync';
import {
  forgetAccountRecords,
  forgetIdleRecords,
} from '../lib/account-records.ts';
import {
  forgetRefusedRemoval,
  noteRefusedRemoval,
  refusedRemoval,
} from '../app/refused-removal.ts';
import { dropKeptImagesOf } from '../lib/kept-images.ts';
import { closeAccount, withPageImages } from './account-tabs.ts';
import { removeSharedItemsOf } from './shared-items.ts';

/** A page with no secure origin has none, and then it holds nothing in them. */
const pageCaches = (): CacheStorage | undefined => globalThis.caches;

async function dropPinnedImages(): Promise<void> {
  await pageCaches()?.delete('notesapp-pinned-v1');
}

/** Removes what the device shows of the account outside the app. */
async function clearDisplays(): Promise<void> {
  try {
    globalThis.indexedDB.deleteDatabase('tidy-notebook-reminder-displays');
    const worker = await navigator.serviceWorker.getRegistration();
    for (const notification of (await worker?.getNotifications()) ?? [])
      notification.close();
  } catch {
    // A browser without one of them holds nothing there.
  }
}

/** The records of the browser, or nothing when it gives a page none. */
function pageRecords(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/**
 * Removes the private data of an account, the shared items it can see, its
 * images that are not in a note yet and its records, also with a change that
 * waits. A part that the browser refuses does not stop the others, and the
 * error comes at the end.
 */
async function clearAccount(
  store: Pick<LocalStore, 'clearPrivateData'> | null,
  accountId: string,
): Promise<void> {
  const caches = pageCaches();
  const records = pageRecords();
  await withPageImages((images) => images.removeAccount(accountId));
  await clearDisplays();
  const parts = [
    async () => caches && removeSharedItemsOf(caches, accountId),
    async () => caches && dropKeptImagesOf(caches, accountId),
    async () => records && forgetAccountRecords(accountId, records),
    dropPinnedImages,
    async () => store?.clearPrivateData(accountId),
  ];
  const refused: unknown[] = [];
  for (const part of parts)
    await part().catch((failure: unknown) => refused.push(failure));
  if (refused.length > 0)
    throw new AggregateError(refused, 'The browser kept a part of the data.');
}

/** Removes the work, and keeps the fact when the browser refuses a part. */
async function removeWork(
  store: Pick<LocalStore, 'clearPrivateData'> | null,
  accountId: string,
): Promise<void> {
  try {
    await clearAccount(store, accountId);
  } catch (failure) {
    noteRefusedRemoval(accountId);
    throw failure;
  }
  forgetRefusedRemoval();
}

/**
 * Tries again to remove what the browser kept at the sign-out. The sessions
 * stay as they are, because another account can be open after that sign-out. An
 * account that is open again keeps its data, and only the message closes.
 */
export async function removeWorkAgain(
  store: Pick<LocalStore, 'clearPrivateData'> | null,
  accountId: string,
): Promise<void> {
  if (refusedRemoval() !== accountId) {
    forgetRefusedRemoval();
    return;
  }
  if (store === null) throw new Error('The local store is not open.');
  await removeWork(store, accountId);
}

/**
 * Signs out and removes everything of the account from this device. The account
 * is closed also when the browser refuses a part. The sign-in page then says so
 * and offers `removeWorkAgain`.
 */
export async function signOutRemovingWork(
  store: Pick<LocalStore, 'clearPrivateData'> | null,
  accountId: string,
): Promise<void> {
  closeAccount(true);
  await removeWork(store, accountId);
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
    await clearDisplays();
    await dropPinnedImages().catch(() => {});
    await store?.clearIdleAccounts(null);
  } catch {
    // Stated above.
  }
}
