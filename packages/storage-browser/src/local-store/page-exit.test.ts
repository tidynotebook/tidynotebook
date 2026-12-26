import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { contentDigest } from '@tidynotebook/core';
import {
  documentStateVector,
  encodeDocumentDelta,
  replaceDocumentText,
  startDocument,
} from '@tidynotebook/note-document';
import { IDBFactory, IDBKeyRange, IDBTransaction } from 'fake-indexeddb';
import { largestCopy, type ExitCopies } from './exit-copies.ts';
import { openLocalStore } from './index.ts';

const note = ['me', 'area', 'note'] as const;
const place = ['me', 'area'] as const;

/** The settings of one browser. */
function browserSettings() {
  const kept = new Map<string, string>();
  const copies: ExitCopies = {
    all: () => [...kept].map(([key, value]) => ({ key, value })),
    write: ({ accountId, workspaceId }, id, value) => {
      const key = `${accountId}:${workspaceId}:${id}`;
      kept.set(key, value);
      return key;
    },
    remove: (key) => void kept.delete(key),
    onWrite: () => () => {},
  };
  return { kept, copies };
}

/** A device that holds one note of the server, with an editor of it. */
async function device(t: TestContext) {
  const indexedDB = new IDBFactory();
  const { kept, copies } = browserSettings();
  const open = async () => {
    const store = await openLocalStore('https://notes.example.test', {
      indexedDB,
      IDBKeyRange,
      exitCopies: copies,
    });
    t.after(() => store.close());
    return store;
  };
  const store = await open();
  const served = startDocument('Text');
  let document = served;
  await store.cacheServerNote(...place, {
    fileId: 'note',
    path: 'Plan.md',
    kind: 'note',
    revisionId: 'head-1',
    digest: await contentDigest('Text'),
    text: 'Text',
    document: served,
    epoch: 1,
  });
  const type = (text: string): Uint8Array => {
    const next = replaceDocumentText(document, text);
    assert.ok(next.ok);
    const work = encodeDocumentDelta(
      next.value.document,
      documentStateVector(document),
    );
    document = next.value.document;
    return work;
  };
  /** Ends the page, and the browser drops its last write. */
  const endPage = async (works: readonly Uint8Array[], epoch = 1) => {
    const drop = t.mock.method(
      IDBTransaction.prototype,
      'commit',
      function (this: IDBTransaction) {
        this.abort();
      },
    );
    await assert.rejects(
      store.keepNoteWork(...note, epoch, works, 'copy', true),
    );
    drop.mock.restore();
  };
  return { kept, open, store, type, endPage };
}

await test('words whose last write the browser drops are there at the next open', async (t) => {
  const { kept, open, store, type, endPage } = await device(t);
  await endPage([type('Text one'), type('Text one two')]);
  assert.equal(kept.size, 1);
  await store.close();
  const next = await open();
  const cached = await next.readCachedNote(...note);
  assert.deepEqual(
    [cached?.text, cached?.unversioned, kept.size],
    ['Text one two', true, 0],
  );
  const [words] = await next.waitingWords(...place);
  assert.deepEqual([words?.fileId, words?.sendsAtStart], ['note', true]);
});

await test('a write that arrives removes its copy', async (t) => {
  const { kept, store, type } = await device(t);
  const written = store.keepNoteWork(
    ...note,
    1,
    [type('Text a')],
    'copy',
    false,
  );
  assert.equal(kept.size, 1);
  await written;
  assert.equal(kept.size, 0);
});

await test('a copy of work that a version holds makes no new work', async (t) => {
  const { kept, open, store, type } = await device(t);
  const work = type('Text a');
  const written = store.keepNoteWork(...note, 1, [work], 'copy', false);
  const [copy] = kept;
  assert.ok(copy);
  await written;
  const draft = {
    accountId: 'me',
    workspaceId: 'area',
    workingCopyId: 'copy',
    fileId: 'note',
    baseRevisionId: 'head-1',
    text: 'Text a',
    path: 'Plan.md',
    deleted: false,
    sequence: 1,
  };
  await store.checkpoint(draft, null, { kind: 'document', epoch: 1 });
  await store.close();
  // The page ended before it removed the copy.
  kept.set(...copy);
  const next = await open();
  const cached = await next.readCachedNote(...note);
  assert.deepEqual(
    [cached?.text, cached?.unversioned, kept.size],
    ['Text a', false, 0],
  );
  assert.deepEqual(await next.waitingWords(...place), []);
  assert.equal((await next.pending(...place)).length, 1);
});

await test('a copy of an ended access brings nothing back and sends nothing', async (t) => {
  const { kept, open, store, type, endPage } = await device(t);
  await endPage([type('Text word')]);
  const [copy] = kept;
  assert.ok(copy);
  const copies = await store.workspaceAccessCopies(...place);
  assert.deepEqual(
    copies.map(({ text }) => text),
    ['Text word'],
  );
  assert.ok(await store.clearWorkspaceAccess(...place, copies, true));
  await store.close();
  kept.set(...copy);
  const next = await open();
  assert.equal(kept.size, 0);
  assert.equal(await next.readNoteDocument(...note), null);
  assert.deepEqual(await next.waitingWords(...place), []);
  assert.deepEqual(await next.pending(...place), []);
});

await test('the sign-out of an account keeps its last words apart from others', async (t) => {
  const { kept, store, type, endPage } = await device(t);
  await endPage([type('Text word')]);
  assert.deepEqual(await store.clearIdleAccounts('other'), ['me']);
  assert.equal(kept.size, 0);
  assert.deepEqual(await store.waitingWords('other', 'area'), []);
  assert.equal((await store.readCachedNote(...note))?.text, 'Text word');
});

await test('a copy that no document can take goes', async (t) => {
  const { kept, open, store, type, endPage } = await device(t);
  await endPage([type('Text word')], 2);
  await store.close();
  kept.set('damaged', '{"updates":[1]}');
  kept.set('cut', '{"upd');
  const next = await open();
  assert.equal(kept.size, 0);
  assert.equal((await next.readCachedNote(...note))?.text, 'Text');
});

await test('a copy that the document refuses does not take a good one with it', async (t) => {
  const { kept, open, store, type, endPage } = await device(t);
  const first = type('Text a');
  await endPage([type('Text a b')]);
  await endPage([first]);
  type('Text a b c');
  await endPage([type('Text a b c d')]);
  assert.equal(kept.size, 3);
  await store.close();
  const next = await open();
  assert.equal(kept.size, 0);
  assert.equal((await next.readCachedNote(...note))?.text, 'Text a b');
});

await test('large work gets no copy', async (t) => {
  const { kept, store } = await device(t);
  const work = new Uint8Array(largestCopy + 1);
  const written = store.keepNoteWork(...note, 1, [work], 'copy', false);
  assert.equal(kept.size, 0);
  await written;
});
