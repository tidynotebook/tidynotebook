import { useEffect } from 'react';
import { keptAccountId, openAccountKey } from './kept-account.ts';
import type { useSessionLoader } from './session-loader.ts';

/**
 * Leaves the account when another tab signed it out, deleted it, or signed in
 * to another one. A session that only ended does not count, because the person
 * can go on with the notes of the device. The sign-in page opens the account
 * that another tab signed in to. Each other page of a person who is signed out
 * keeps what the person typed.
 */
export function useOpenAccount(
  {
    status,
    account,
    ended,
    invalidate,
  }: Pick<
    ReturnType<typeof useSessionLoader>,
    'status' | 'account' | 'ended' | 'invalidate'
  >,
  refresh: () => void,
): void {
  const accountId = account?.accountId;
  const isSignedOut = status === 'signed-out';
  useEffect(() => {
    if (!isSignedOut) return;
    // The browser reports only a new value, so an open reports nothing back.
    const hear = ({ key }: StorageEvent): void => {
      if (
        key === openAccountKey &&
        // The server can tell this tab of the end of the session before the
        // other tab says that the person signed out.
        (ended || keptAccountId() !== null) &&
        window.location.pathname === '/login'
      )
        refresh();
    };
    window.addEventListener('storage', hear);
    return () => window.removeEventListener('storage', hear);
  }, [isSignedOut, ended, refresh]);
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
            // The files wait on the device for their account.
            import('../features/editor/image-queue.ts')
              .then(({ imageQueue }) => imageQueue.stop())
              .catch(() => {});
          },
          ended.signal,
        );
      })
      .catch(() => {});
    return () => ended.abort();
  }, [accountId, invalidate, refresh]);
}
