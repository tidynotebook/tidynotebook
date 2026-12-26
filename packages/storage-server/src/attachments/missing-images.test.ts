import assert from 'node:assert/strict';
import test from 'node:test';
import { isOperationalError } from '@tidynotebook/core';
import {
  attachmentKey,
  IncompleteListError,
  stagingKey,
  type ObjectStore,
  type StoredObject,
} from '../object-store/index.ts';
import { missingImages } from './missing-images.ts';
import type { ArchivePlanRow } from './port.ts';

const workspaceId = '00000000-0000-4000-8000-000000000001';
const signal = new AbortController().signal;
const now = new Date('2026-12-26T00:00:00Z');

const uuidOf = (index: number) =>
  `00000000-0000-4000-9000-${String(index).padStart(12, '0')}`;
const finishedKey = (index: number) =>
  attachmentKey(workspaceId, index.toString(16).padStart(64, '0'));

const picture = (index: number): ArchivePlanRow => ({
  fileId: `file-${String(index)}`,
  path: `attachments/${String(index)}.png`,
  kind: 'attachment',
  headRevisionId: `revision-${String(index)}`,
  size: 100 + index,
  updatedAt: now,
  image: {
    digest: index.toString(16).padStart(64, '0'),
    objectId: uuidOf(index),
  },
});
const pictures = (count: number) =>
  Array.from({ length: count }, (_, index) => picture(index));

/** An object store in memory that counts the questions. */
function memory(sizes: ReadonlyMap<string, number>) {
  const asked = { list: 0, size: 0 };
  const store: Pick<ObjectStore, 'list' | 'size'> = {
    size: (key) => {
      asked.size += 1;
      return Promise.resolve(sizes.get(key) ?? null);
    },
    async *list(prefix): AsyncGenerator<StoredObject> {
      asked.list += 1;
      await Promise.resolve();
      for (const [key, size] of sizes)
        if (key.startsWith(prefix)) yield { key, size, modifiedAt: now };
    },
  };
  return { asked, store };
}

/** What the store holds for `count` pictures, except for the ones to drop. */
const held = (count: number, dropped: readonly number[] = []) =>
  new Map(
    pictures(count).flatMap(({ size }, index) =>
      dropped.includes(index) ? [] : [[finishedKey(index), size] as const],
    ),
  );

for (const count of [3, 40])
  await test(`an export of ${String(count)} pictures finds the ones without their bytes`, async () => {
    const sizes = held(count, [1, 2]);
    // The bytes of an upload can still wait at their first place.
    sizes.set(stagingKey(uuidOf(2)), 102);
    const { store } = memory(sizes);
    const files = [
      ...pictures(count),
      { ...picture(99), kind: 'note', image: null } as const,
    ];
    assert.deepEqual(
      await missingImages(store, workspaceId, files, signal),
      new Set(['file-1']),
    );
  });

await test('a picture whose stored size is another one counts as missing', async () => {
  const { store } = memory(held(2).set(finishedKey(0), 7));
  const missing = await missingImages(store, workspaceId, pictures(2), signal);
  assert.deepEqual(missing, new Set(['file-0']));
});

await test('a large export asks for lists and a small one for each picture', async () => {
  const large = memory(held(1000));
  await missingImages(large.store, workspaceId, pictures(1000), signal);
  assert.deepEqual(large.asked, { list: 1, size: 0 });
  const small = memory(held(12));
  await missingImages(small.store, workspaceId, pictures(12), signal);
  assert.deepEqual(small.asked, { list: 0, size: 12 });
  const empty = memory(new Map());
  await missingImages(empty.store, workspaceId, pictures(1000), signal);
  assert.deepEqual(empty.asked, { list: 1, size: 2000 });
});

await test('a store that fails or does not answer in time is not a missing picture', async (t) => {
  // The timer of a limit does not keep the process alive.
  const alive = setInterval(() => undefined, 1000);
  t.after(() => clearInterval(alive));
  const failing = {
    ...memory(new Map()).store,
    size: () => Promise.reject(new Error('SlowDown')),
  };
  const silent = {
    ...memory(new Map()).store,
    size: (_key: string, limit?: AbortSignal) =>
      new Promise<null>((_resolve, reject) => {
        limit?.addEventListener('abort', () => reject(new Error('Aborted')));
      }),
  };
  for (const store of [failing, silent])
    await assert.rejects(
      missingImages(store, workspaceId, pictures(1), signal, 20),
      (error) =>
        isOperationalError(error) &&
        error.kind === 'unavailable' &&
        error.name === 'ObjectStoreUnavailableError',
    );
});

await test('a picture that a list does not show is asked for before it counts as missing', async () => {
  const sizes = held(40, [1]);
  for (const list of [
    // A list that is late, and a list of a store that sends no sizes.
    { shows: 20, size: (size: number) => size },
    { shows: 40, size: () => 0 },
  ]) {
    const { asked, store } = memory(sizes);
    const partial: Pick<ObjectStore, 'list' | 'size'> = {
      size: store.size,
      async *list(prefix, limit) {
        let shown = 0;
        for await (const item of store.list(prefix, limit))
          if (shown++ < list.shows)
            yield { ...item, size: list.size(item.size) };
      },
    };
    assert.deepEqual(
      await missingImages(partial, workspaceId, pictures(40), signal),
      new Set(['file-1']),
    );
    assert.ok(asked.size > 0);
  }
});

await test('the look asks for a few pictures at a time', async () => {
  let open = 0;
  let most = 0;
  const { store } = memory(new Map());
  await missingImages(
    {
      list: store.list,
      size: async () => {
        most = Math.max(most, ++open);
        await Promise.resolve();
        open -= 1;
        return null;
      },
    },
    workspaceId,
    pictures(100),
    signal,
  );
  assert.equal(most, 12);
});

await test('a look that is too slow gives the reason, and names no picture', async (t) => {
  const alive = setInterval(() => undefined, 1000);
  t.after(() => clearInterval(alive));
  const { store } = memory(held(40));
  const slow: Pick<ObjectStore, 'list' | 'size'> = {
    size: store.size,
    async *list(prefix, limit) {
      yield* store.list(prefix, limit);
      yield { key: finishedKey(99), size: 1, modifiedAt: now };
      await new Promise((_resolve, reject) => {
        limit?.addEventListener('abort', () => reject(new Error('Aborted')));
      });
    },
  };
  assert.equal(
    await missingImages(slow, workspaceId, pictures(41), signal, 20),
    'time_limit',
  );
});

await test('a list that ends too early gives the reason, and names no picture', async () => {
  const { store } = memory(held(40));
  assert.equal(
    await missingImages(
      {
        size: store.size,
        async *list(prefix, limit) {
          yield* store.list(prefix, limit);
          throw new IncompleteListError();
        },
      },
      workspaceId,
      pictures(41),
      signal,
    ),
    'incomplete_list',
  );
});

await test('a person who stops the export ends the look with that reason', async () => {
  const stop = new AbortController();
  const { store } = memory(held(1));
  stop.abort(new Error('The connection closed.'));
  await assert.rejects(
    missingImages(
      { ...store, size: () => Promise.reject(new Error('Aborted')) },
      workspaceId,
      pictures(1),
      stop.signal,
    ),
    /The connection closed/,
  );
});
