const storeName = 'displays';
const expiryIndex = 'expiresAt';
const retentionMs = 24 * 60 * 60_000;

export type RememberReminderDisplay = (key: string) => Promise<boolean>;

function openDisplays(indexedDB: IDBFactory): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('tidy-notebook-reminder-displays', 1);
    request.onupgradeneeded = () => {
      request.result
        .createObjectStore(storeName)
        .createIndex(expiryIndex, expiryIndex);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function rememberDisplay(db: IDBDatabase, key: string): Promise<boolean> {
  return new Promise((resolve, reject) => {
    const now = Date.now();
    const transaction = db.transaction(storeName, 'readwrite');
    let repeated = false;
    transaction.oncomplete = () => resolve(repeated);
    transaction.onabort = () => reject(transaction.error);
    const store = transaction.objectStore(storeName);
    const existing = store.get(key);
    existing.onsuccess = () => {
      const row: unknown = existing.result;
      repeated =
        !!row &&
        typeof row === 'object' &&
        'expiresAt' in row &&
        typeof row.expiresAt === 'number' &&
        row.expiresAt > now;
      if (!repeated) store.put({ expiresAt: now + retentionMs }, key);
      const expired = store
        .index(expiryIndex)
        .openCursor(IDBKeyRange.upperBound(now));
      expired.onsuccess = () => {
        const cursor = expired.result;
        if (!cursor) return;
        cursor.delete();
        cursor.continue();
      };
    };
  });
}

export function createReminderDisplays(
  indexedDB: IDBFactory,
): RememberReminderDisplay {
  return async (key) => {
    const db = await openDisplays(indexedDB);
    try {
      // Commit the key before display so a stopped worker cannot lose it after the alert.
      return await rememberDisplay(db, key);
    } finally {
      db.close();
    }
  };
}
