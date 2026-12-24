import { sharedItemsChanged } from './app-entries.ts';
import { removeSharedItem } from './shared-items.ts';

/** Removes an item whose words are in a note or a to-do, or are not wanted. */
export async function finishSharedItem(id: string): Promise<void> {
  await removeSharedItem(window.caches, id);
  window.dispatchEvent(new Event(sharedItemsChanged));
}
