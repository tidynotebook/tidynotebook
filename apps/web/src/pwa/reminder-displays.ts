const storeName = 'displays';
const expiryIndex = 'expiresAt';
const retentionMs = 24 * 60 * 60_000;

export type ShowReminderOnce = (
  key: string,
  show: () => Promise<void>,
) => Promise<void>;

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

function hasDisplayed(db: IDBDatabase, key: string): Promise<boolean> {
  return new Promise((resolve, reject) => {
    const request = db.transaction(storeName).objectStore(storeName).get(key);
    request.onsuccess = () => {
      const row: unknown = request.result;
      resolve(
        !!row &&
          typeof row === 'object' &&
          'expiresAt' in row &&
          typeof row.expiresAt === 'number' &&
          row.expiresAt > Date.now(),
      );
    };
    request.onerror = () => reject(request.error);
  });
}

function rememberDisplay(db: IDBDatabase, key: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const now = Date.now();
    const transaction = db.transaction(storeName, 'readwrite');
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error);
    const store = transaction.objectStore(storeName);
    store.put({ expiresAt: now + retentionMs }, key);
    const expired = store
      .index(expiryIndex)
      .openCursor(IDBKeyRange.upperBound(now));
    expired.onsuccess = () => {
      const row = expired.result;
      if (!row) return;
      row.delete();
      row.continue();
    };
  });
}

export function createReminderDisplays(
  indexedDB: IDBFactory,
): ShowReminderOnce {
  const pending = new Map<string, Promise<void>>();

  async function display(key: string, show: () => Promise<void>) {
    const db = await openDisplays(indexedDB).catch(() => undefined);
    try {
      if (db && (await hasDisplayed(db, key).catch(() => false))) return;
      // A failed display must leave the next arrival free to try again.
      await show();
      if (db) await rememberDisplay(db, key).catch(() => undefined);
    } finally {
      db?.close();
    }
  }

  return async (key, show) => {
    const existing = pending.get(key);
    if (existing) return existing;
    const first = display(key, show);
    pending.set(key, first);
    try {
      await first;
    } finally {
      pending.delete(key);
    }
  };
}
