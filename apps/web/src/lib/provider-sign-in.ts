/**
 * The sign-in with Google, as the sign-in and the sign-up pages see it.
 *
 * The server sends the browser to Google and, after Google, back to the
 * sign-in page. When the sign-in fails, that address carries the code of the
 * failure in its `error` member, and the page shows the sentence of the code.
 *
 * The address carries only the code, never text of the server. For the code
 * `mailbox_taken`, the page asks the server for the address of the account
 * that holds the mailbox (`readProviderNotice`). Only the browser that did
 * the refused sign-in gets an address there.
 */
import { readProviderNotice } from '@tidynotebook/api-client';
import { productName } from '@tidynotebook/core';
import { queryValue } from './address-query.ts';

/** The query member that names the failure. */
const errorParameter = 'error';

const sentences: Readonly<Record<string, string>> = {
  access_denied: 'The sign-in with Google stopped before it finished.',
  registration_closed:
    'This installation takes new accounts by invitation. Accept your invitation first, then sign in with Google.',
  signup_disabled:
    'This installation takes new accounts by invitation. Accept your invitation first, then sign in with Google.',
  email_not_verified:
    'Google did not confirm this email address. Confirm it with Google, or sign in with your password.',
  mailbox_taken: `Your inbox already has a ${productName} account with a different address, for example with other dots or a + tag. Sign in with that address and its password.`,
  account_not_linked:
    'An account with this email address exists, but Google cannot sign in to it yet. Sign in with your password. If you started a sign-up, open the link in its message first.',
  account_unavailable: 'This account cannot sign in.',
  ACCOUNT_UNAVAILABLE: 'This account cannot sign in.',
};

/** The sentence for any other failure, such as an expired attempt. */
const otherFailure = 'The sign-in with Google did not finish. Try again.';

/**
 * The sentence of the failure that the query of the sign-in address names,
 * or `null` when it names none. `mailboxOwner` is the address that the server
 * gave for `mailbox_taken`, if any.
 */
export function providerFailureOf(
  search: string,
  mailboxOwner: string | null = null,
): string | null {
  const code = queryValue(search, errorParameter);
  if (code === null) return null;
  if (code === 'mailbox_taken' && mailboxOwner !== null)
    return `Your inbox already has a ${productName} account with the address ${mailboxOwner}. Sign in with that address and its password.`;
  return Object.hasOwn(sentences, code)
    ? (sentences[code] ?? null)
    : otherFailure;
}

/** Whether the query of the sign-in address names `mailbox_taken`. */
export function namesMailboxTaken(search: string): boolean {
  return queryValue(search, errorParameter) === 'mailbox_taken';
}

let mailboxOwner: Promise<string | null> | undefined;

/**
 * The address of the account that holds the mailbox of the refused sign-in,
 * or `null`. The server answers it once, so this page load asks once.
 */
export function readMailboxOwner(): Promise<string | null> {
  mailboxOwner ??= readProviderNotice().then(
    (result) => result.data?.email ?? null,
    () => null,
  );
  return mailboxOwner;
}
