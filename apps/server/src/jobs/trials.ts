import type { IdentityStoreHandle } from '@tidynotebook/storage-server';
import type { Analytics } from '../analytics/recorder.ts';
import { recordTrialEnded } from '../analytics/trial-end.ts';

/** Persist trial expiry without blocking other maintenance jobs on failure. */
export function createTrialExpiry(
  store: Pick<IdentityStoreHandle, 'expireTrialAccounts'>,
  analytics: Pick<Analytics, 'record'>,
): () => Promise<void> {
  return async () => {
    const ended = await store.expireTrialAccounts();
    for (const accountId of ended)
      recordTrialEnded(analytics, accountId, 'expired');
  };
}
