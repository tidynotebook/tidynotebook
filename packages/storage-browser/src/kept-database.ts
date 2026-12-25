import { defaultDatabaseName } from './database.ts';

/**
 * Whether this browser can hold notes that the app did not open.
 *
 * A browser that offers no storage, or that refuses it to this site, holds
 * none. Each other failure proves nothing, so it counts as a device with notes.
 */
export async function canHoldNotes(): Promise<boolean> {
  try {
    const factory: IDBFactory | null | undefined = globalThis.indexedDB;
    if (factory === undefined || factory === null) return false;
    const databases = await factory.databases();
    return databases.some(({ name }) => name === defaultDatabaseName);
  } catch (failure: unknown) {
    return !(
      failure instanceof DOMException && failure.name === 'SecurityError'
    );
  }
}
