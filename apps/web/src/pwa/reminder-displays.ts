const storeName = 'displays';
const expiryIndex = 'expiresAt';
const retentionMs = 24 * 60 * 60_000;

export type DisplayReminder = (
  key: string,
  show: (repeated: boolean) => Promise<void>,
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

function wasDisplayed(db: IDBDatabase, key: string): Promise<boolean> {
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
      const cursor = expired.result;
      if (!cursor) return;
      cursor.delete();
      cursor.continue();
    };
  });
}

export function createReminderDisplays(indexedDB: IDBFactory): DisplayReminder {
  const pending = new Map<string, Promise<void>>();

  async function display(key: string, show: Parameters<DisplayReminder>[1]) {
    const db = await openDisplays(indexedDB).catch(() => undefined);
    try {
      const repeated = db
        ? await wasDisplayed(db, key).catch(() => false)
        : false;
      await show(repeated);
      if (db && !repeated)
        await rememberDisplay(db, key).catch(() => undefined);
    } finally {
      db?.close();
    }
  }

  return async (key, show) => {
    const current = Promise.resolve(pending.get(key))
      .catch(() => undefined)
      .then(() => display(key, show));
    pending.set(key, current);
    try {
      await current;
    } finally {
      if (pending.get(key) === current) pending.delete(key);
    }
  };
}
