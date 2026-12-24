import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { contentDigest } from '@tidynotebook/core';
import {
  documentStateVector,
  encodeDocumentDelta,
  replaceDocumentText,
  startDocument,
} from '@tidynotebook/note-document';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { openLocalStore } from './index.ts';

const place = ['me', 'area'] as const;

/** A device that holds the notes of `texts`, by their names. */
async function deviceWith(
  t: TestContext,
  texts: Readonly<Record<string, string>>,
) {
  const store = await openLocalStore('https://notes.example.test', {
    indexedDB: new IDBFactory(),
    IDBKeyRange,
  });
  t.after(() => store.close());
  const keep = async (workspaceId: string): Promise<void> => {
    for (const [name, text] of Object.entries(texts))
      await store.cacheServerNote('me', workspaceId, {
        fileId: name,
        path: `${name}.md`,
        kind: 'note',
        revisionId: `head-${name}`,
        digest: await contentDigest(text),
        text,
        document: startDocument(text),
        epoch: 1,
      });
  };
  await keep('area');
  return {
    store,
    keep,
    holdsText: async (text: string, workspaceId = 'area') =>
      store.hasContent('me', workspaceId, await contentDigest(text)),
    /** Brings the news that notes were deleted permanently. */
    purge: async (...names: string[]) => {
      const from = await store.readCursor(...place);
      const changes = names.map((name) => ({ file: null, purgedFileId: name }));
      const next = String(Number(from ?? 0) + 1);
      assert.ok(await store.applyRemoteChanges(...place, changes, next, from));
    },
    type: async (name: string, text: string) => {
      const held = await store.readNoteDocument(...place, name);
      assert.ok(held);
      const changed = replaceDocumentText(held.bytes, text);
      assert.ok(changed.ok);
      const work = encodeDocumentDelta(
        changed.value.document,
        documentStateVector(held.bytes),
      );
      await store.appendNoteWork(...place, name, 1, work, 'copy');
    },
  };
}

await test('only a note that left the list has an unlisted document', async (t) => {
  const { store, keep, purge } = await deviceWith(t, { one: 'A', two: 'B' });
  await keep('other area');
  assert.deepEqual(await store.unlistedDocuments(...place), []);
  await purge('one');
  assert.deepEqual(await store.unlistedDocuments(...place), ['one']);
  assert.deepEqual(await store.unlistedDocuments('me', 'other area'), []);
});

await test('a deleted note leaves no document and no text', async (t) => {
  const { store, keep, purge, type, holdsText } = await deviceWith(t, {
    one: 'A',
    two: 'B',
  });
  await keep('other area');
  await type('one', 'A words');
  await purge('one');
  await store.removeDeletedDocument(...place, 'one');
  assert.deepEqual(await store.unlistedDocuments(...place), []);
  assert.equal(await store.readNoteDocument(...place, 'one'), null);
  assert.equal(await holdsText('A'), false);
  assert.ok(await store.readNoteDocument(...place, 'two'));
  assert.equal(await holdsText('B'), true);
  assert.ok(await store.readNoteDocument('me', 'other area', 'one'));
  assert.equal(await holdsText('A', 'other area'), true);
});

await test('a text that another note has stays', async (t) => {
  const { store, purge, holdsText } = await deviceWith(t, {
    one: 'Same',
    two: 'Same',
  });
  await purge('one');
  await store.removeDeletedDocument(...place, 'one');
  assert.equal(await holdsText('Same'), true);
});

await test('a text that a version or a download has stays', async (t) => {
  const { store, purge, type, holdsText } = await deviceWith(t, {
    one: 'A',
    two: 'B',
    three: 'C',
  });
  await type('two', 'A');
  const draft = {
    accountId: 'me',
    workspaceId: 'area',
    workingCopyId: 'copy',
    fileId: 'two',
    baseRevisionId: 'head-two',
    text: 'A',
    path: 'two.md',
    deleted: false,
    sequence: 1,
  };
  assert.ok(
    await store.checkpoint(draft, null, { kind: 'document', epoch: 1 }),
  );
  await store.stageSnapshot(
    ...place,
    'token',
    ['next'],
    '9',
    await store.readCursor(...place),
    'engine',
    [],
    undefined,
    [],
  );
  await store.storeSnapshotRevisions(...place, [
    {
      token: 'token',
      revisionId: 'next',
      fileId: 'four',
      path: 'four.md',
      kind: 'note',
      deleted: false,
      digest: await contentDigest('C'),
      text: 'C',
      document: startDocument('C'),
      epoch: 1,
      serverTime: '2026-10-03T12:00:00.000Z',
    },
  ]);
  await purge('one', 'three');
  await store.removeDeletedDocument(...place, 'one');
  await store.removeDeletedDocument(...place, 'three');
  assert.equal(await holdsText('A'), true);
  assert.equal(await holdsText('C'), true);
});

await test('a note that is in the list keeps its document', async (t) => {
  const { store, holdsText } = await deviceWith(t, { one: 'A' });
  await store.removeDeletedDocument(...place, 'one');
  assert.ok(await store.readNoteDocument(...place, 'one'));
  assert.equal(await holdsText('A'), true);
});
