/**
 * The last store of the text of a tab, before the tab reloads.
 *
 * The first screen holds this part, because the page also needs it when the
 * other parts of the application do not load.
 */
import { productName } from '@tidynotebook/core';
import type { PageInput } from './input-hold.ts';

/** How long a tab waits for each last step of its own store. */
export const storeTimeoutMs = 10_000;

/** Why an update stopped. Each reason has one sentence below. */
export type UpdateFailure =
  | 'offline'
  | 'install-failed'
  | 'not-ready'
  | 'other-tab-open'
  | 'open-words'
  | 'store-slow'
  | 'start-failed';

/** An update that stopped for one known reason. */
export class UpdateFailedError extends Error {
  readonly reason: UpdateFailure;

  constructor(reason: UpdateFailure) {
    super(updateFailureMessage(reason));
    this.name = 'UpdateFailedError';
    this.reason = reason;
  }
}

/**
 * One sentence for each reason, with the action that helps.
 *
 * Every reason except `start-failed` leaves this tab as it was. A failed
 * start comes after this tab closed its database, so its action is a reload,
 * which is safe because the text is stored by then.
 */
export function updateFailureMessage(reason: UpdateFailure): string {
  if (reason === 'offline')
    return 'The new version needs a connection. Your work stays on this device. Try again when you are online.';
  if (reason === 'install-failed')
    return 'The new version could not install. Your work stays on this device. Try again later.';
  if (reason === 'not-ready')
    return 'The new version is not ready yet. Your work stays on this device. Try again later.';
  if (reason === 'other-tab-open')
    return `Another tab of ${productName} did not close. Close the other tabs, then try again.`;
  if (reason === 'open-words')
    return 'A field in this tab has words that are not saved. Save or clear them, then try again.';
  if (reason === 'store-slow')
    return 'This device needs too much time to store your text, so this tab stays open. Try again in a moment.';
  return 'The new version could not start. Your work is stored on this device. Reload this tab.';
}

/**
 * Stores every word of this tab, and lets no later word in.
 *
 * The input stays stopped on success, so nothing on the screen is newer than
 * the store. A failure gives the input back.
 */
export async function storeAndHold(ports: {
  readonly input: PageInput;
  /** Writes every in-memory buffer of this tab to the local store. */
  readonly flushDrafts: () => Promise<void>;
}): Promise<void> {
  const { input } = ports;
  const refuseOpenWords = (): void => {
    if (input.openWords()) throw new UpdateFailedError('open-words');
  };
  refuseOpenWords();
  try {
    await input.hold();
    refuseOpenWords();
    await within(storeTimeoutMs, ports.flushDrafts());
  } catch (failure) {
    input.release();
    throw failure;
  }
}

/** Rejects when a step of the store takes longer than `ms`. */
export function within(ms: number, work: Promise<void>): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new UpdateFailedError('store-slow'));
    }, ms);
    work.then(resolve, reject).finally(() => {
      clearTimeout(timer);
    });
  });
}
