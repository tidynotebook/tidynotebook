import type { LocalStore } from '@tidynotebook/sync';
import type { DeviceNotes } from './device-search.ts';

/**
 * The search of the device reads the plain text of each note through the
 * Markdown parser, which the first screen does not need, so it loads with
 * the first use.
 */
let deviceSearch: Promise<typeof import('./device-search.ts')> | null = null;
export function loadDeviceSearch(): Promise<
  typeof import('./device-search.ts')
> {
  deviceSearch ??= import('./device-search.ts');
  return deviceSearch;
}

/** Forgets the notes of the device search, when something loaded it. */
export function closeLoadedDeviceSearch(): void {
  void deviceSearch?.then((loaded) => loaded.closeDeviceSearch());
}

/** The notes of one workspace, as the search of the device reads them. */
export function deviceNotesOf(
  store: LocalStore,
  accountId: string,
  workspaceId: string,
): DeviceNotes {
  return {
    key: `${accountId}\u0000${workspaceId}`,
    accountId,
    workspaceId,
    subscribe: (listener) => store.subscribe(listener),
    read: (fileIds) =>
      store.listSearchFiles(accountId, workspaceId, false, fileIds),
  };
}
