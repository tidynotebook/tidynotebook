import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { contentDigest } from '@tidynotebook/core';
import { startDocument } from '@tidynotebook/note-document';
import type { LocalStore } from '@tidynotebook/sync';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { openLocalStore } from './index.ts';

const place = ['me', 'area'] as const;

/** A device with one note and one save that waits. */
async function device(t: TestContext) {
  const store = await openLocalStore('https://notes.example.test', {
    indexedDB: new IDBFactory(),
    IDBKeyRange,
  });
  t.after(() => store.close());
  await store.cacheServerNote(...place, {
    fileId: 'note',
    path: 'Plan.md',
    kind: 'note',
    revisionId: 'head',
    digest: await contentDigest('Text'),
    text: 'Text',
    document: startDocument('Text'),
    epoch: 1,
  });
  const [save] = await store.moveFiles(...place, [
    { fileId: 'note', toPath: 'Moved.md' },
  ]);
  assert.ok(save);
  return { store, mutationId: save.input.mutationId };
}

const trash = async (store: LocalStore, digest: string): Promise<void> => {
  const file = {
    fileId: 'note',
    path: 'Plan.md',
    fileKind: 'note' as const,
    deleted: true,
    revisionId: 'trash',
    digest,
    text: '',
    document: null,
  };
  assert.ok(
    await store.applyRemoteChanges(
      ...place,
      [{ file, purgedFileId: null }],
      '1',
      null,
    ),
  );
};

// Dexie follows a native `await` with one count for the whole page. A
// transaction whose function is not `async` takes one from that count at its
// end, and another transaction then ends before its last write.
for (const [name, read] of [
  ['the sync position', (store: LocalStore) => store.readCursor(...place)],
  ['the notes', (store: LocalStore) => store.listLocalFiles(...place)],
  ['a note', (store: LocalStore) => store.readCachedNote(...place, 'note')],
] as const)
  await test(`a write stays whole while the app reads ${name}`, async (t) => {
    const { store, mutationId } = await device(t);
    const refusal = { errorCode: 'quota' };
    await Promise.all([
      read(store),
      store.markConflict('me', mutationId, refusal),
    ]);
    assert.equal((await store.pending(...place))[0]?.state, 'conflict');
    const digest = await contentDigest('');
    await Promise.all([read(store), trash(store, digest)]);
    assert.equal(await store.readCursor(...place), '1');
  });
