import type { DBCore, DBCoreTransaction, Middleware } from 'dexie';

/** The part of a database that tells of its transactions and its close. */
type FollowedDatabase = {
  readonly use: (middleware: Middleware<DBCore>) => unknown;
  readonly on: (event: 'close', listener: () => void) => unknown;
};

const isBrowserTransaction = (
  value: DBCoreTransaction,
): value is IDBTransaction => 'oncomplete' in value;

/**
 * Follows the transactions of a database that is not open yet, and answers how
 * to abort those that run.
 */
export function followTransactions(db: FollowedDatabase): () => void {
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
  // A closed connection lets its transactions end. After an abort there, WebKit
  // sends no event, and each later write waits for that one until a reload.
  db.on('close', () => live.clear());
  return () => {
    for (const transaction of live)
      try {
        transaction.abort();
      } catch {
        // It commits already, so it blocks nothing.
      }
  };
}
