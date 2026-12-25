import { useEffect } from 'react';
import type { useSessionLoader } from './session-loader.ts';

/**
 * Leaves the account when another tab signed it out, deleted it, or signed in
 * to another one. A session that only ended does not count, because the person
 * can go on with the notes of the device.
 */
export function useOpenAccount(
  {
    account,
    confirmed,
    invalidate,
  }: Pick<
    ReturnType<typeof useSessionLoader>,
    'account' | 'confirmed' | 'invalidate'
  >,
  refresh: () => void,
): void {
  const accountId = account?.accountId;
  useEffect(() => {
    if (accountId === undefined) return;
    const ended = new AbortController();
    import('../pwa/account-tabs.ts')
      .then(({ watchOpenAccount }) => {
        watchOpenAccount(
          accountId,
          confirmed,
          () => {
            invalidate();
            refresh();
          },
          ended.signal,
        );
      })
      .catch(() => {});
    return () => ended.abort();
  }, [accountId, confirmed, invalidate, refresh]);
}
