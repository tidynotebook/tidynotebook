import assert from 'node:assert/strict';
import test from 'node:test';
import type { DBCore } from 'dexie';
import { followTransactions } from './live-transactions.ts';

/** A transaction that sends no event after an abort, as WebKit can do. */
class FakeTransaction extends EventTarget {
  readonly oncomplete = null;
  readonly isCommitting: boolean;
  aborts = 0;
  constructor(isCommitting = false) {
    super();
    this.isCommitting = isCommitting;
  }
  abort(): void {
    if (this.isCommitting) throw new Error('The transaction commits.');
    this.aborts += 1;
  }
}

/** A database with a connection that `close` ends, as Dexie does. */
function openDatabase() {
  let connect: (core: DBCore) => Partial<DBCore> = () => ({});
  let closed = (): void => {};
  const abortAll = followTransactions({
    use: ({ create }) => {
      connect = create;
    },
    on: (_event, listener) => {
      closed = listener;
    },
  });
  const start = (transaction = new FakeTransaction()): FakeTransaction => {
    const { transaction: begin } = connect({
      stack: 'dbcore',
      MIN_KEY: 0,
      MAX_KEY: 1,
      schema: { name: 'notes', tables: [] },
      transaction: () => transaction,
      table: () => {
        throw new Error('This test reads no table.');
      },
    });
    assert.equal(begin?.(['notes'], 'readwrite'), transaction);
    return transaction;
  };
  return { abortAll, start, close: () => closed() };
}

await test('the end of a page aborts each transaction that runs', () => {
  const { abortAll, start } = openDatabase();
  const running = [start(), start(new FakeTransaction(true)), start()];
  abortAll();
  assert.deepEqual(
    running.map(({ aborts }) => aborts),
    [1, 0, 1],
  );
});

await test('a transaction that ended is not aborted', () => {
  for (const end of ['complete', 'abort']) {
    const { abortAll, start } = openDatabase();
    const ended = start();
    ended.dispatchEvent(new Event(end));
    abortAll();
    assert.equal(ended.aborts, 0, end);
  }
});

await test('a transaction of a closed connection ends by itself', () => {
  const { abortAll, start, close } = openDatabase();
  const running = start();
  close();
  abortAll();
  assert.equal(running.aborts, 0);
  running.dispatchEvent(new Event('complete'));
  abortAll();
  assert.equal(running.aborts, 0);
});

await test('the next connection aborts only its own transactions', () => {
  const { abortAll, start, close } = openDatabase();
  const before = start();
  close();
  const after = start();
  abortAll();
  assert.deepEqual([before.aborts, after.aborts], [0, 1]);
});
