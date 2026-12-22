import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { contentDigest } from '@tidynotebook/core';
import {
  documentStateVector,
  encodeDocumentDelta,
  replaceDocumentText,
  startDocument,
} from '@tidynotebook/note-document';
import type { Draft } from '@tidynotebook/sync';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { openLocalStore } from '../index.ts';

const note = ['me', 'area', 'note'] as const;
const version = { kind: 'document', epoch: 1 } as const;

/** A note that the server holds as `Text`, with an editor that changes it. */
async function openNote(t: TestContext) {
  const store = await openLocalStore('https://notes.example.test', {
    indexedDB: new IDBFactory(),
    IDBKeyRange,
  });
  t.after(() => store.close());
  let document = startDocument('Text');
  await store.cacheServerNote('me', 'area', {
    fileId: 'note',
    path: 'Plan.md',
    kind: 'note',
    revisionId: 'head',
    digest: await contentDigest('Text'),
    text: 'Text',
    document,
    epoch: 1,
  });
  return {
    store,
    /** Changes the text of the editor and answers the work of the change. */
    change: (text: string): Uint8Array => {
      const changed = replaceDocumentText(document, text);
      assert.ok(changed.ok);
      const work = encodeDocumentDelta(
        changed.value.document,
        documentStateVector(document),
      );
      document = changed.value.document;
      return work;
    },
    draft: (text: string, sequence: number): Draft => ({
      accountId: 'me',
      workspaceId: 'area',
      workingCopyId: 'copy',
      fileId: 'note',
      baseRevisionId: 'head',
      text,
      path: 'Plan.md',
      deleted: false,
      sequence,
    }),
    read: async () => {
      const cached = await store.readCachedNote(...note);
      return [cached?.text, cached?.unversioned];
    },
  };
}

await test('work with no draft opens as work that no version holds', async (t) => {
  const { store, change, draft, read } = await openNote(t);
  assert.deepEqual(await read(), ['Text', false]);
  await store.keepNoteWork(...note, 1, [change('Text a')], 'copy');
  assert.deepEqual(await read(), ['Text a', true]);
  await store.checkpoint(draft('Text a', 1), null, version);
  assert.deepEqual(await read(), ['Text a', false]);
  // A state vector does not count a deletion, so the text decides.
  await store.appendNoteWork(...note, 1, change('Text'), 'copy');
  assert.deepEqual(await read(), ['Text', true]);
});

await test('a version with no vector keeps the keys that follow it', async (t) => {
  const { store, change, draft, read } = await openNote(t);
  await store.appendNoteWork(...note, 1, change('Text a'), 'copy');
  await store.checkpoint(draft('Text ab', 2), null, version);
  await store.appendNoteWork(...note, 1, change('Text ab'), 'copy');
  assert.deepEqual(await read(), ['Text ab', true]);
});
