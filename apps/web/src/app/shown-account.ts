import {
  configureClient,
  updatePreferences,
  type PreferencesInput,
} from '@tidynotebook/api-client';
import { endsAccount, isAccountLeft, keptAccountId } from './kept-account.ts';

/** The account of the page, which the device can name before the server does. */
type ShownAccount = {
  readonly accountId: string;
  /** The server named this account in this start. */
  readonly confirmed: boolean;
  /** Reads the account again. */
  readonly recheck: () => void;
};

let shown: ShownAccount | null = null;

export function showAccount(account: ShownAccount | null): void {
  shown = account;
}

export const isConfirmedAccount = (accountId: string): boolean =>
  shown !== null && shown.confirmed && shown.accountId === accountId;

/**
 * Whether the page still shows the account. Work of more than one request asks
 * this before each of them, because it goes on after a sign-out, and the
 * session of the next account would then do the rest. A write also waits until
 * the server named the account.
 */
export const isShown = (accountId: string | null): boolean =>
  accountId !== null &&
  shown?.accountId === accountId &&
  !isAccountLeft(accountId);

/** Stops work before a request when its account left the page. */
export function mustShow(accountId: string | null): void {
  if (!isShown(accountId)) throw new Error('The account left this page.');
}

/** As `isShown`, for a write that does not wait for the name of the server. */
export const sendsFor = (accountId: string | null): boolean =>
  accountId !== null && isConfirmedAccount(accountId) && isShown(accountId);

/**
 * The writes that never go to a wrong account: sign-in, sign-up and sign-out,
 * the favourites, which name their account, and the sync, which reads the
 * account before each cycle.
 */
const freeWrites =
  /^\/api\/(?:auth\/(?:sign-in|sign-out|request-password-reset|reset-password)|registrations|setup|notification-receipt|workspaces\/[^/]+\/(?:changesets|sync|tasks|favorites))(?:\/|$)/;

/** Whether another tab of this browser signed in to another account. */
function isLeftBehind(accountId: string): boolean {
  const kept = keptAccountId();
  return kept !== null && kept !== accountId;
}

/**
 * Whether a write must wait. The page shows the account of the device until
 * the server names one, and the account that it showed before another tab
 * signed in. The cookie can then belong to another account, which would take
 * the change.
 */
export function holdsWrite(path: string): boolean {
  if (shown === null || freeWrites.test(path)) return false;
  if (shown.confirmed && !isLeftBehind(shown.accountId)) return false;
  shown.recheck();
  return true;
}

/**
 * Changes the settings of the account that the page shows. The server refuses
 * the change when the session belongs to another account, and the page then
 * reads the account again.
 */
export async function changePreferences(
  body: PreferencesInput,
  signal?: AbortSignal,
) {
  const page = shown;
  const result = await updatePreferences({
    body,
    ...(page === null ? {} : { query: { accountId: page.accountId } }),
    ...(signal === undefined ? {} : { signal }),
  });
  if (result.response?.status === 403) page?.recheck();
  return result;
}

const sessionEnd =
  /^\/api\/(?:auth\/sign-out|account\/notification-channels)(?:\/|$)/;

/**
 * Ends the session of the last sign-out before any other request. The cookie
 * still names the account that left, so an answer would open it again, and the
 * next sign-in would replace the cookie and leave the session on the server.
 */
async function endsBefore(path: string): Promise<void> {
  if (!endsAccount() || sessionEnd.test(path)) return;
  const { endLeftSession } = await import('../pwa/end-session.ts');
  await endLeftSession();
}

/** Points the client of the page at its origin. */
export function startClient(origin: string): void {
  configureClient(origin, undefined, holdsWrite, endsBefore);
}
