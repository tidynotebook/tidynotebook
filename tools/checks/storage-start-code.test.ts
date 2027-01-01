/** The code that a device needs when its server lost nothing. */
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { openLocalStore } from '../../packages/storage-browser/src/index.ts';

const place = ['me', 'area'] as const;

await test('a start needs no code for a restored server', async (t) => {
  const hooks = registerHooks({
    resolve(specifier, context, next) {
      if (/(snapshot-download|restored-server|lost-tasks)\.ts$/.test(specifier))
        throw new Error('this file does not load');
      return next(specifier, context);
    },
  });
  t.after(() => hooks.deregister());
  const store = await openLocalStore('https://notes.example.com', {
    indexedDB: new IDBFactory(),
    IDBKeyRange,
    deviceId: 'device',
  });
  t.after(() => store.close());

  assert.equal(await store.applyRemoteChanges(...place, [], '1', null), true);
  assert.deepEqual(await store.savesToCheck(...place), []);
  assert.deepEqual(await store.tasks.lost(...place), []);
  assert.equal(
    await store.applyRemoteChanges(
      ...place,
      [],
      '2',
      '1',
      undefined,
      [],
      undefined,
      undefined,
      true,
    ),
    true,
  );
  assert.equal(await store.readCursor(...place), '2');
});
