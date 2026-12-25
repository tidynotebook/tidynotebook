import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { contentDigest } from '@tidynotebook/core';
import { openBoundNote } from '@tidynotebook/editor';
import {
  openLocalStore,
  readDocumentText,
  startDocument,
} from '@tidynotebook/storage-browser';
import type { LocalStore } from '@tidynotebook/sync';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { configureClient } from '@tidynotebook/api-client';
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
    /** The words that a note in Trash keeps for a Restore. */
    keptText: async () => {
      const kept = await store.readCachedNote(...area, fileId);
      return kept?.document && readDocumentText(kept.document.bytes);
    },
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

await test('an image at an earlier place goes before the one that is there', async (t) => {
  const { placeAt, write, text } = await deviceWith(t, 'one');
  const place = placeAt(3);
  await write(place);
  await write(place);
  assert.equal(await text(), `one${markdown}\n${markdown}\n`);
});

await test('an image that is in the note is done when a later read fails', async (t) => {
  const { store, fileId, placeAt, text } = await deviceWith(t, 'one');
  let reads = 0;
  const failing: typeof store = {
    ...store,
    waitingWords: (...input) => {
      reads += 1;
      return reads === 1
        ? store.waitingWords(...input)
        : Promise.reject(new Error('The store is closed.'));
    },
  };
  const note = { accountId: 'me', workspaceId: 'area', fileId, name: 'Plan' };
  const written = await writeStoredImage(failing, note, image, placeAt(3));
  assert.ok('place' in written);
  assert.equal(await text(), `one${markdown}\n`);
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
});

/** The server of a device that does not have the note. */
function answers(t: TestContext, accountId: string, status: number, code = '') {
  configureClient('https://notes.example.test', undefined);
  t.mock.method(globalThis, 'fetch', (request: Request) =>
    Promise.resolve(
      request.url.endsWith('/api/account')
        ? Response.json({ accountId })
        : Response.json(
            { type: 'about:blank', title: '', status, code, requestId: '' },
            { status },
          ),
    ),
  );
}

await test('a note that is not here says what the person can do', async (t) => {
  const { store, write } = await deviceWith(t, 'one');
  await store.clearPrivateData('me');
  for (const [accountId, status, code, problem, canRetry] of [
    ['me', 404, 'not_found', 'Open the note, then try again.', true],
    ['me', 410, 'purged', 'The note was deleted permanently.', false],
    ['me', 403, 'forbidden', 'You cannot open this note now.', true],
    [
      'other',
      403,
      'forbidden',
      'Another account is signed in now. Sign in with your account, then try again.',
      true,
    ],
  ] as const) {
    answers(t, accountId, status, code);
    assert.deepEqual(await write(null), { problem, canRetry });
    t.mock.restoreAll();
  }
});

/** Another device moves the note to Trash. */
async function trashElsewhere(
  store: LocalStore,
  fileId: string,
): Promise<void> {
  const from = await store.readCursor(...area);
  const file = {
    fileId,
    path: 'Plan.md',
    fileKind: 'note' as const,
    deleted: true,
    revisionId: 'trash',
    digest: await contentDigest('one'),
    text: 'one',
    document: null,
  };
  const changes = [{ file, purgedFileId: null }];
  assert.ok(await store.applyRemoteChanges(...area, changes, '1', from));
}

await test('a refused save and a Trash on another device keep the note in Trash', async (t) => {
  const { store, fileId, document, write, keptText, saves } = await deviceWith(
    t,
    'one',
  );
  const editor = openBoundNote(document, 'one two');
  editor.release();
  assert.ok(editor.startWork);
  await store.appendNoteWork(...area, fileId, 1, editor.startWork, 'typed');
  const draft = {
    accountId: 'me',
    workspaceId: 'area',
    workingCopyId: 'copy',
    fileId,
    baseRevisionId: 'head',
    text: 'one two',
    path: 'Plan.md',
    knownPath: 'Plan.md',
    deleted: false,
    sequence: 1,
  };
  await store.saveDraft(draft);
  await store.checkpoint(draft, null, { kind: 'document', epoch: 1 });
  const mutationId = (await store.pending(...area))[0]?.input.mutationId ?? '';
  await store.markConflict('me', mutationId, { errorCode: 'quota' });
  await trashElsewhere(store, fileId);
  await store.discardQueueEntry('me', mutationId, 'drop');
  assert.deepEqual(await write(null), {
    problem: 'The note is in Trash. Restore it, then try again.',
    canRetry: true,
  });
  assert.deepEqual(await saves(), []);
  assert.equal(await keptText(), 'one two');
});

await test('an image waits in a note that goes to Trash while it is written', async (t) => {
  const { store, fileId, keptText, saves } = await deviceWith(t, 'one');
  const late: typeof store = {
    ...store,
    appendNoteWork: async (...input) => {
      const stored = await store.appendNoteWork(...input);
      await trashElsewhere(store, fileId);
      return stored;
    },
  };
  const note = { accountId: 'me', workspaceId: 'area', fileId, name: 'Plan' };
  assert.ok('place' in (await writeStoredImage(late, note, image, null)));
  assert.deepEqual(await saves(), []);
  assert.equal(await keptText(), `one\n\n${markdown}\n`);
  assert.deepEqual(await store.waitingWords(...area), [
    { fileId, sendsAtStart: false },
  ]);
});

await test('words that a Discard left do not go out with an image', async (t) => {
  const { store, write, saves } = await deviceWith(t, 'one');
  await write(null);
  const mutationId = (await store.pending(...area))[0]?.input.mutationId ?? '';
  await store.markConflict('me', mutationId, { errorCode: 'quota' });
  await store.discardQueueEntry('me', mutationId, 'drop');
  assert.deepEqual(await write(null), {
    problem: 'Open the note, then try again.',
    canRetry: true,
  });
  assert.deepEqual(await saves(), []);
});
