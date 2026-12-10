import type { IdentityStoreHandle } from '@notesapp/storage-server';
import type { Analytics } from '../analytics/recorder.ts';

/** Persist trial expiry without blocking other maintenance jobs on failure. */
export function createTrialExpiry(
  store: Pick<IdentityStoreHandle, 'expireTrialAccounts'>,
  analytics: Pick<Analytics, 'record'>,
): () => Promise<void> {
  return async () => {
    const ended = await store.expireTrialAccounts();
    // The sweep ends a trial once, and the key makes a repeat of the same
    // fact one event downstream.
    for (const accountId of ended)
      analytics.record(
        { accountId },
        { name: 'trial.ended', properties: { converted: false } },
        'trial.ended',
      );
  };
}
