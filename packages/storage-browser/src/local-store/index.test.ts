import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { openLocalStore } from './index.ts';

const settle = () => new Promise((resolve) => setTimeout(resolve, 30));

async function fixture(t: TestContext) {
  const screen = Object.assign(new EventTarget(), {
    visibilityState: 'visible',
  });
  Object.defineProperty(globalThis, 'document', {
    value: screen,
    configurable: true,
  });
  t.after(() => Reflect.deleteProperty(globalThis, 'document'));
  const indexedDB = new IDBFactory();
  const connections: IDBDatabase[] = [];
  const open = indexedDB.open.bind(indexedDB);
  const opens = { count: 0, fail: false };
  t.mock.method(indexedDB, 'open', (name: string, version?: number) => {
    opens.count += 1;
    if (opens.fail) throw new DOMException('No database.', 'InvalidStateError');
    const request = open(name, version);
    request.addEventListener('success', () => connections.push(request.result));
    return request;
  });
  const store = await openLocalStore('https://notes.example.test', {
    indexedDB,
    IDBKeyRange,
  });
  t.after(() => store.close());
  return {
    screen,
    store,
    connections,
    opens,
    dropConnection: () => {
      const connection = connections.at(-1);
      connection?.close();
      connection?.onclose?.(new Event('close'));
    },
  };
}

await test('the store opens again after the browser closed the database', async (t) => {
  const f = await fixture(t);
  f.dropConnection();
  await settle();
  assert.equal(await f.store.acquireLease('tab', Date.now() + 1000), true);
});

await test('a hidden page opens the database again when it returns', async (t) => {
  const f = await fixture(t);
  f.screen.visibilityState = 'hidden';
  f.dropConnection();
  await settle();
  assert.equal(f.connections.length, 1);
  f.screen.visibilityState = 'visible';
  f.screen.dispatchEvent(new Event('visibilitychange'));
  assert.equal(await f.store.acquireLease('tab', Date.now() + 1000), true);
});

await test('a closed store stays closed', async (t) => {
  const f = await fixture(t);
  await f.store.close();
  f.screen.dispatchEvent(new Event('visibilitychange'));
  await settle();
  assert.equal(f.connections.length, 1);
  await assert.rejects(f.store.acquireLease('tab', Date.now() + 1000));
});

await test('a failed open waits before the next try', async (t) => {
  const f = await fixture(t);
  f.opens.fail = true;
  f.opens.count = 0;
  f.dropConnection();
  await settle();
  const tries = f.opens.count;
  await settle();
  assert.ok(tries > 0);
  assert.equal(f.opens.count, tries);
  f.opens.fail = false;
  f.screen.dispatchEvent(new Event('visibilitychange'));
  assert.equal(await f.store.acquireLease('tab', Date.now() + 1000), true);
});
