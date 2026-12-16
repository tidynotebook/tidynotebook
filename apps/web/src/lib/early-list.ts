/**
 * An answer that the page asks for before the server confirms the account.
 *
 * Another tab can change the account between the two reads, so the answer
 * names the account that it was asked for and serves no other one.
 */
export type EarlyList<T> = { readonly accountId: string; readonly result: T };

/** Asks early when the page knows which account it expects. */
export function askEarly<T>(
  accountId: string | null,
  read: () => T,
): EarlyList<T> | null {
  return accountId === null ? null : { accountId, result: read() };
}

/** The early answer for the confirmed account, or `null` for another one. */
export function earlyFor<T>(
  early: EarlyList<T> | null,
  accountId: string,
): T | null {
  return early?.accountId === accountId ? early.result : null;
}
