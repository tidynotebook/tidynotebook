import { queryValue } from '../lib/address-query.ts';
import { sharedItemMember } from './app-entries.ts';
import { updateSharedItem } from './shared-items.ts';

/**
 * Takes the item that the address names from its owner. The session of the
 * account that the worker knew is over, so another person can have shared it.
 */
export async function disownArrival(): Promise<void> {
  const id = queryValue(window.location.search, sharedItemMember);
  if (id) await updateSharedItem(window.caches, id, { owner: null });
}
