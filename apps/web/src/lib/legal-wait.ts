import type { Account } from '@tidynotebook/api-client';

/**
 * Whether the application waits for consent before it opens.
 *
 * An account that a browser kept from before this rule has no member for it,
 * and the next read of the account answers it.
 */
export function waitsForConsent(
  account: Pick<Account, 'consentRequired'>,
): boolean {
  return account.consentRequired === true;
}
