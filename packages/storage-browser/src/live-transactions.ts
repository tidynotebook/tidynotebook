import type { DBCoreTransaction, Dexie } from 'dexie';

const isBrowserTransaction = (
  value: DBCoreTransaction,
): value is IDBTransaction => 'oncomplete' in value;

/**
 * Follows the transactions of a database that is not open yet, and answers how
 * to abort those that run.
 */
export function followTransactions(db: Dexie): () => void {
  const live = new Set<IDBTransaction>();
  db.use({
    stack: 'dbcore',
    name: 'followTransactions',
    create: (core) => ({
      ...core,
      transaction: (...args) => {
        const started = core.transaction(...args);
        if (!isBrowserTransaction(started)) return started;
        const ended = (): void => void live.delete(started);
        live.add(started);
        started.addEventListener('complete', ended);
        started.addEventListener('abort', ended);
        return started;
      },
    }),
  });
  return () => {
    for (const transaction of live)
      try {
        transaction.abort();
      } catch {
        // It commits already, so it blocks nothing.
      }
  };
}
