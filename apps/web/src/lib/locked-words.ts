import { trialStatus } from './trial.ts';
import type { Account } from '@tidynotebook/api-client';

/** One day, in milliseconds. */
const dayMs = 24 * 60 * 60 * 1000;

/**
 * How long until an instant, as whole days of a phrase: `today`, `in 1 day`
 * or `in 3 days`. An instant that the browser cannot read answers `null`.
 */
export function daysUntil(instant: string, now: number): string | null {
  const at = Date.parse(instant);
  if (!Number.isFinite(at)) return null;
  const days = Math.ceil((at - now) / dayMs);
  if (days <= 0) return 'today';
  return days === 1 ? 'in 1 day' : `in ${String(days)} days`;
}

/** Who can unlock the account, and what the person does for it. */
export function unlockSentence(
  account: Pick<Account, 'accountPortal' | 'supportLock'>,
): string {
  if (account.supportLock !== undefined)
    return 'Contact support to unlock the account. A payment does not unlock it.';
  return account.accountPortal
    ? 'Open billing to unlock the account.'
    : 'Ask the administrator of this installation to unlock the account.';
}

/** The sentences of the locked screen, in the order a person reads them. */
export function lockedSentences(
  account: Pick<Account, 'controls' | 'accountPortal' | 'supportLock'>,
  now: number,
): readonly string[] {
  const trial = trialStatus(account.controls, now);
  const sentences = [
    ...(trial === null ? [] : [trial]),
    'Your notes are safe, but you cannot change them now.',
    unlockSentence(account),
  ];
  const removal =
    account.controls.removalAt === null
      ? null
      : daysUntil(account.controls.removalAt, now);
  if (removal !== null)
    sentences.push(
      `If the account stays locked, it and its notes are deleted ${removal}.`,
    );
  return sentences;
}

/**
 * The line under the card of a screen that keeps a person out of the notes,
 * the locked screen and the consent step. It names the account that is signed
 * in, so the person knows which account Sign out leaves. An account with no
 * address still reads one whole sentence.
 */
export function signedInSentence(email: string | null | undefined): string {
  const address = email?.trim() ?? '';
  return address === '' ? 'You are signed in.' : `Signed in as ${address}`;
}
