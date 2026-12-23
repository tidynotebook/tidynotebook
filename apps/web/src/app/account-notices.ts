import { useEffect, useRef } from 'react';
import type { TabNotices } from '../pwa/notices.ts';

/**
 * Follows a change of the account that the stream or another tab reports, and
 * tells the other tabs when this tab reads a new consent state.
 */
export function useAccountNotices(
  notices: TabNotices | null,
  consentWaits: boolean,
  recheckAccount: () => void,
  reloadWorkspaces: () => void,
): void {
  const toldConsentWaits = useRef(false);
  useEffect(() => {
    if (notices === null || toldConsentWaits.current === consentWaits) return;
    toldConsentWaits.current = consentWaits;
    notices.consentChanged();
  }, [notices, consentWaits]);
  useEffect(
    () =>
      notices === null
        ? undefined
        : notices.onAccountChanged(() => {
            recheckAccount();
            reloadWorkspaces();
          }),
    [notices, recheckAccount, reloadWorkspaces],
  );
}
