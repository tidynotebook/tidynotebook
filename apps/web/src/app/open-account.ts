import { useEffect } from 'react';
import { keptAccountId, openAccountKey } from './kept-account.ts';
import type { useSessionLoader } from './session-loader.ts';

/**
 * Leaves the account when another tab signed it out, deleted it, or signed in
 * to another one. A session that only ended does not count, because the person
 * can go on with the notes of the device. A tab that is signed out opens the
 * account that another tab signed in to.
 */
export function useOpenAccount(
  {
    status,
    account,
    invalidate,
  }: Pick<
    ReturnType<typeof useSessionLoader>,
    'status' | 'account' | 'invalidate'
  >,
  refresh: () => void,
): void {
  const accountId = account?.accountId;
  const isSignedOut = status === 'signed-out';
  useEffect(() => {
    if (!isSignedOut) return;
    // The browser reports only a new value, so an open reports nothing back.
    const hear = ({ key }: StorageEvent): void => {
      if (key === openAccountKey && keptAccountId() !== null) refresh();
    };
    window.addEventListener('storage', hear);
    return () => window.removeEventListener('storage', hear);
  }, [isSignedOut, refresh]);
  useEffect(() => {
    if (accountId === undefined) return;
    const ended = new AbortController();
    import('../pwa/account-tabs.ts')
      .then(({ watchOpenAccount }) => {
        watchOpenAccount(
          accountId,
          () => {
            invalidate();
            refresh();
          },
          ended.signal,
        );
      })
      .catch(() => {});
    return () => ended.abort();
  }, [accountId, invalidate, refresh]);
}
