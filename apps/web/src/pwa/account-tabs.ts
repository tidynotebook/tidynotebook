/**
 * The account that the tabs of this browser have open.
 *
 * The device keeps one name for all tabs. A sign-in writes the account, and a
 * sign-out writes that there is none, so each other tab knows that it must
 * leave. A session that only ended writes nothing. The value stays in storage,
 * because a tab that sleeps hears no event and looks when it wakes.
 */
import { isAccountLeft, leaveAccount } from '../app/kept-account.ts';
import type { ImageQueue } from '../features/editor/image-queue.ts';
import { forgetTabRecords } from '../lib/account-records.ts';
import { endLeftSession } from './end-session.ts';

/**
 * Closes the account in every tab and ends its session. Without a connection
 * the session ends later, and until then no request of the app uses it.
 */
export function closeAccount(removesWork = false): void {
  leaveAccount(removesWork);
  forgetTab();
  endLeftSession().catch(() => {});
}

function forgetTab(): void {
  try {
    forgetTabRecords();
  } catch {
    // A tab with no storage holds nothing.
  }
}

/** Runs `work` on the images of this page that are not in a note yet. */
export async function withPageImages(
  work: (images: ImageQueue) => Promise<void>,
): Promise<void> {
  try {
    const { imageQueue } = await import('../features/editor/image-queue.ts');
    await work(imageQueue);
  } catch {
    // A page that cannot load the queue has no image in it.
  }
}

/**
 * Calls `leave` one time when the tabs went on without the account of this one.
 * The images on their way stop first.
 */
export function watchOpenAccount(
  accountId: string,
  leave: () => void,
  signal: AbortSignal,
): void {
  if (signal.aborted) return;
  const stop = new AbortController();
  const listening = { signal: AbortSignal.any([signal, stop.signal]) };
  const look = (): void => {
    if (!isAccountLeft(accountId)) return;
    stop.abort();
    forgetTab();
    void withPageImages((images) => images.stop());
    leave();
  };
  window.addEventListener('storage', look, listening);
  window.addEventListener('pageshow', look, listening);
  window.addEventListener('focus', look, listening);
  document.addEventListener('visibilitychange', look, listening);
  look();
}
