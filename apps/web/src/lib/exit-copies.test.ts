import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { contentDigest } from '@tidynotebook/core';
import {
  documentStateVector,
  encodeDocumentDelta,
  replaceDocumentText,
  startDocument,
} from '@tidynotebook/note-document';
import { openLocalStore } from '@tidynotebook/storage-browser';
import { IDBFactory, IDBKeyRange, IDBTransaction } from 'fake-indexeddb';
import { Window } from 'happy-dom';
import { leaveAccount, openAccount } from '../app/kept-account.ts';
import { readCachedAccount } from './cached-account.ts';
import { exitCopies } from './exit-copies.ts';

const page = new Window({ url: 'https://notes.example.test/' });
for (const [name, value] of Object.entries({
  window: page,
  localStorage: page.localStorage,
}))
  Object.defineProperty(globalThis, name, { value, configurable: true });

const place = ['me', 'area'] as const;

/**
 * A page whose database takes no work hides, another tab signs the account
 * out, and the page ends with one more word. Answers the open of the store.
 */
async function endAfterSignOut(t: TestContext, removesWork: boolean) {
  const account = readCachedAccount(
    JSON.stringify({ accountId: 'me', preferences: { appearance: 'system' } }),
  );
  assert.ok(account);
  page.localStorage.clear();
  openAccount(account);
  const indexedDB = new IDBFactory();
  const open = async () => {
    const store = await openLocalStore('https://notes.example.test', {
      indexedDB,
      IDBKeyRange,
      exitCopies,
    });
    t.after(() => store.close());
    return store;
  };
  const store = await open();
  const served = startDocument('Text');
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
  const drop = t.mock.method(
    IDBTransaction.prototype,
    'commit',
    function (this: IDBTransaction) {
      this.abort();
    },
  );
  const editor = {};
  const leave = async (text: string, ends: boolean): Promise<void> => {
    const written = replaceDocumentText(served, text);
    assert.ok(written.ok);
    const work = encodeDocumentDelta(
      written.value.document,
      documentStateVector(served),
    );
    await assert.rejects(
      store.keepNoteWork(...place, 'note', 1, [work], 'copy', ends, editor),
    );
  };
  await leave('Text older', false);
  assert.equal(exitCopies.all().length, 1);
  leaveAccount(removesWork);
  await leave('Text older newer', true);
  drop.mock.restore();
  await store.close();
  return open;
}

await test('the last words stay after a sign-out in another tab that keeps the work', async (t) => {
  const open = await endAfterSignOut(t, false);
  const store = await open();
  const note = await store.readCachedNote(...place, 'note');
  assert.equal(note?.text, 'Text older newer');
  assert.deepEqual(exitCopies.all(), []);
});

await test('no copy stays after a sign-out in another tab that removes the work', async (t) => {
  await endAfterSignOut(t, true);
  assert.deepEqual(exitCopies.all(), []);
});
