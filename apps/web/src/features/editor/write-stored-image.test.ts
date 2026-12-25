import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { contentDigest } from '@tidynotebook/core';
import { openBoundNote } from '@tidynotebook/editor';
import { openLocalStore, startDocument } from '@tidynotebook/storage-browser';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { holdOpenNote } from '../../lib/open-note-lock.ts';
import { writeStoredImage } from './write-stored-image.ts';

const area = ['me', 'area'] as const;
const image = { name: 'a.png', path: 'attachments/1-a.png', revisionId: 'r' };
const markdown = '![a.png](attachments/1-a.png)';
let device = 0;

/** A device with one accepted note, whose document starts from `text`. */
async function deviceWith(t: TestContext, text: string) {
  device += 1;
  const fileId = `image-note-${String(device)}`;
  const store = await openLocalStore('https://notes.example.test', {
    indexedDB: new IDBFactory(),
    IDBKeyRange,
    databaseName: `images-${String(device)}`,
  });
  t.after(() => store.close());
  const document = startDocument(text);
  await store.cacheServerNote(...area, {
    fileId,
    path: 'Plan.md',
    kind: 'note',
    revisionId: 'head',
    digest: await contentDigest(text),
    text,
    document,
    epoch: 1,
  });
  const editor = openBoundNote(document, text);
  t.after(() => editor.release());
  const note = {
    accountId: 'me',
    workspaceId: 'area',
    fileId,
    name: 'Plan',
  };
  return {
    store,
    fileId,
    document,
    placeAt: (offset: number) => editor.placeAt(offset),
    write: (place: Uint8Array | null) =>
      writeStoredImage(store, note, image, place),
    text: async () => (await store.readCachedNote(...area, fileId))?.text,
    saves: async () => {
      const found: (string | null)[] = [];
      for (const { input } of await store.pending(...area))
        for (const { id } of input.revisions)
          found.push(await store.readRevisionText(...area, id));
      return found;
    },
  };
}

await test('a closed note takes the image at its place and saves it', async (t) => {
  const { store, fileId, document, placeAt, write, text, saves } =
    await deviceWith(t, 'one\n\ntwo');
  const place = placeAt(4);
  const other = openBoundNote(document, 'zero one\n\ntwo');
  assert.ok(other.startWork);
  await store.appendNoteWork(...area, fileId, 1, other.startWork, 'other');
  other.release();
  const written = await write(place);
  assert.ok('place' in written);
  const expected = `zero one\n${markdown}\n\ntwo`;
  assert.equal(await text(), expected);
  assert.deepEqual(await saves(), [expected]);
});

await test('two images at one place read in their order', async (t) => {
  const { placeAt, write, text } = await deviceWith(t, 'one');
  const first = await write(placeAt(3));
  assert.ok('place' in first);
  await write(first.place);
  assert.equal(await text(), `one${markdown}\n${markdown}\n`);
});

await test('a place that is gone puts the image at the end', async (t) => {
  const { write, text } = await deviceWith(t, 'one');
  const other = openBoundNote(startDocument('other'), 'other');
  await write(other.placeAt(2));
  other.release();
  assert.equal(await text(), `one\n\n${markdown}\n`);
});

await test('a note that another tab has open takes the image too', async (t) => {
  const { fileId, placeAt, write, text, saves } = await deviceWith(t, 'one');
  t.after(holdOpenNote(fileId));
  await write(placeAt(3));
  assert.equal(await text(), `one${markdown}\n`);
  assert.equal((await saves()).length, 1);
});

await test('a note in Trash and a note that is not here refuse the image', async (t) => {
  const { store, fileId, write } = await deviceWith(t, 'one');
  await store.checkpoint(
    {
      accountId: 'me',
      workspaceId: 'area',
      workingCopyId: 'copy',
      fileId,
      baseRevisionId: 'head',
      text: 'one',
      path: 'Plan.md',
      knownPath: 'Plan.md',
      deleted: true,
      sequence: 1,
    },
    null,
    { kind: 'document', epoch: 1 },
  );
  assert.deepEqual(await write(null), {
    problem: 'The note is in Trash. Restore it, then try again.',
    canRetry: true,
  });
  await store.clearPrivateData('me');
  assert.deepEqual(await write(null), {
    problem: 'Open the note, then try again.',
    canRetry: true,
  });
});
