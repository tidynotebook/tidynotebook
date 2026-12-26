import assert from 'node:assert/strict';
import test from 'node:test';
import {
  IncompleteListError,
  removeStaleObjects,
  stagingLifetimeMs,
  stagingPrefix,
} from './index.ts';

await test('a cut list loses only the old names that it gave, and the next run goes on', async () => {
  const now = new Date('2026-12-26T00:00:00Z');
  const old = new Date(now.getTime() - stagingLifetimeMs - 1);
  const held = new Map([
    ['a', old],
    ['b.upload', old],
    ['c', now],
    ['d', old],
    ['e.upload', old],
    ['f', old],
  ]);
  /** A page of three names, and a failure when there are more. */
  async function* page() {
    await Promise.resolve();
    const names = [...held];
    yield* names.slice(0, 3);
    if (names.length > 3) throw new IncompleteListError();
  }
  const aborted: string[] = [];
  const store: Parameters<typeof removeStaleObjects>[0] = {
    async *list() {
      for await (const [name, modifiedAt] of page())
        yield { key: stagingPrefix + name, size: 1, modifiedAt };
    },
    async *listUploads() {
      for await (const [name, startedAt] of page())
        if (name.endsWith('.upload'))
          yield { key: stagingPrefix + name.slice(0, -7), startedAt };
    },
    abortUpload: (key) => {
      aborted.push(key.slice(stagingPrefix.length));
      held.delete(`${key.slice(stagingPrefix.length)}.upload`);
      return Promise.resolve();
    },
    remove: (key) => {
      held.delete(key.slice(stagingPrefix.length));
      return Promise.resolve();
    },
  };
  await assert.rejects(removeStaleObjects(store, now), IncompleteListError);
  // The second list of the run gave `a`, `c` and `d`.
  assert.deepEqual([...held.keys()], ['c', 'e.upload', 'f']);
  assert.deepEqual(aborted, ['b']);
  assert.deepEqual(await removeStaleObjects(store, now), {
    objects: 1,
    uploads: 1,
  });
  assert.deepEqual([...held.keys()], ['c']);
  assert.deepEqual(aborted, ['b', 'e']);
});

await test('a marker that a cut list did not give as an upload stays', async () => {
  const removed: string[] = [];
  const old = new Date(0);
  await assert.rejects(
    removeStaleObjects(
      {
        async *list() {
          await Promise.resolve();
          yield { key: `${stagingPrefix}a`, size: 1, modifiedAt: old };
          yield { key: `${stagingPrefix}b.upload`, size: 1, modifiedAt: old };
        },
        // eslint-disable-next-line require-yield
        async *listUploads() {
          await Promise.resolve();
          throw new IncompleteListError();
        },
        abortUpload: () => Promise.resolve(),
        remove: (key) => {
          removed.push(key);
          return Promise.resolve();
        },
      },
      new Date(),
    ),
    IncompleteListError,
  );
  assert.deepEqual(removed, [`${stagingPrefix}a`]);
});
