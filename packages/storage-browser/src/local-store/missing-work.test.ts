import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { contentDigest } from '@tidynotebook/core';
import {
  documentStateVector,
  encodeDocumentDelta,
  readDocumentText,
  replaceDocumentText,
  startDocument,
} from '@tidynotebook/note-document';
import { isLocalStorageError } from '@tidynotebook/sync';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { openLocalStore } from './index.ts';

const place = ['me', 'area'] as const;
const note = [...place, 'note'] as const;

function changed(document: Uint8Array, text: string) {
  const next = replaceDocumentText(document, text);
  assert.ok(next.ok);
  return {
    document: next.value.document,
    work: encodeDocumentDelta(
      next.value.document,
      documentStateVector(document),
    ),
  };
}

const served = startDocument('Start. End.');
const added = changed(served, 'Start. New words. End.');
const later = changed(added.document, 'Start. New words. End. Later.');

/** A device that holds the first text of a note, and own words after it. */
async function device(t: TestContext, ownText: string | null = null) {
  const store = await openLocalStore('https://notes.example.test', {
    indexedDB: new IDBFactory(),
    IDBKeyRange,
  });
  t.after(() => store.close());
  await store.cacheServerNote(...place, {
    fileId: 'note',
    path: 'Plan.md',
    kind: 'note',
    revisionId: 'first',
    digest: await contentDigest('Start. End.'),
    text: 'Start. End.',
    document: served,
    epoch: 1,
  });
  if (ownText !== null)
    await store.appendNoteWork(
      ...note,
      1,
      changed(served, ownText).work,
      'copy',
    );
  const lastFile = {
    fileId: 'note',
    revisionId: 'last',
    path: 'Plan.md',
    deleted: false,
    digest: await contentDigest('Start. New words. End. Later.'),
  };
  return {
    store,
    text: async () => {
      const held = await store.readNoteDocument(...note);
      return held === null ? null : readDocumentText(held.bytes);
    },
    /** Brings the last change through the feed, without the change before it. */
    bring: async (
      stateVector: Uint8Array | null | undefined,
      work: Uint8Array,
      change: { readonly fileId?: string; readonly deleted?: boolean } = {},
    ) =>
      store.applyRemoteChanges(
        ...place,
        [
          {
            file: {
              ...lastFile,
              ...change,
              fileKind: 'note',
              text: null,
              document: {
                kind: 'update',
                bytes: work,
                epoch: 1,
                ...(stateVector === undefined ? {} : { stateVector }),
              },
            },
            purgedFileId: null,
          },
        ],
        '1',
        await store.readCursor(...place),
      ),
    /** Brings the complete note, as the engine does after a refusal. */
    snapshot: async () => {
      const from = await store.readCursor(...place);
      await store.stageSnapshot(...place, 's', ['last'], '1', from, 'me', []);
      await store.storeSnapshotRevision(...place, {
        ...lastFile,
        token: 's',
        kind: 'note',
        text: 'Start. New words. End. Later.',
        document: later.document,
        epoch: 1,
        serverTime: null,
      });
      await store.activateSnapshot('s');
    },
  };
}

const lastVector = documentStateVector(later.document);

for (const [name, own, complete] of [
  ['no own words', null, 'Start. New words. End. Later.'],
  ['own words', 'Mine. Start. End.', 'Mine. Start. New words. End. Later.'],
] as const)
  await test(`a change that shows missing work is refused, and the complete note then joins: ${name}`, async (t) => {
    const { store, text, bring, snapshot } = await device(t, own);
    await assert.rejects(
      bring(lastVector, later.work),
      (error) => isLocalStorageError(error) && error.kind === 'stale',
    );
    assert.equal(await text(), own ?? 'Start. End.');
    assert.equal(await store.readCursor(...place), null);
    await snapshot();
    assert.equal(await text(), complete);
    const waiting = await store.waitingWords(...place);
    assert.equal(waiting.length, own === null ? 0 : 1);
  });

for (const vector of [null, undefined])
  await test(`a change of a server that says ${String(vector)} as its state applies as before`, async (t) => {
    const { text, bring } = await device(t);
    assert.ok(await bring(vector, later.work));
    assert.equal(await text(), 'Start. End. Later.');
  });

for (const fileId of ['note', 'never held'])
  await test(`a deletion applies with a gap: ${fileId}`, async (t) => {
    const { store, bring } = await device(t);
    const work = encodeDocumentDelta(later.document, lastVector);
    assert.ok(await bring(lastVector, work, { fileId, deleted: true }));
    assert.equal(await store.readCursor(...place), '1');
  });

await test('a device with own words takes a change that lacks nothing', async (t) => {
  const { text, bring } = await device(t, 'Mine. Start. End.');
  const work = encodeDocumentDelta(later.document, documentStateVector(served));
  assert.ok(await bring(lastVector, work));
  assert.equal(await text(), 'Mine. Start. New words. End. Later.');
});

await test('a repair of an open editor does not bring back a note that left', async (t) => {
  const { store } = await device(t);
  const { document } = changed(served, 'Start. Late words. End.');
  await store.clearPrivateData('me');
  await assert.rejects(
    store.mergeNoteWork(...note, 1, document, true, true),
    (failure) => isLocalStorageError(failure) && failure.kind === 'stale',
  );
  assert.equal(await store.readNoteDocument(...note), null);
});

const lateDraft = (baseRevisionId: string | null) => ({
  accountId: 'me',
  workspaceId: 'area',
  workingCopyId: 'copy',
  fileId: 'note',
  baseRevisionId,
  text: 'Start. Late words. End.',
  path: 'Plan.md',
  deleted: false,
  sequence: 1,
});
const isStale = (failure: unknown) =>
  isLocalStorageError(failure) && failure.kind === 'stale';

await test('an open editor leaves no draft and no version after the data of the account left', async (t) => {
  const { store } = await device(t);
  await store.clearPrivateData('me');
  for (const base of ['first', null]) {
    await assert.rejects(store.saveDraft(lateDraft(base), true), isStale);
    await assert.rejects(
      store.checkpoint(lateDraft(base), null, {
        kind: 'document',
        epoch: 1,
        wasStored: true,
      }),
      isStale,
    );
  }
  assert.equal(await store.readDraft(...place, 'copy'), null);
  assert.deepEqual(await store.pending(...place), []);
});

await test('the last words of a note that is deleted for good stay', async (t) => {
  const { store, snapshot } = await device(t);
  await snapshot();
  await store.forgetPurgedFiles(...place, ['note']);
  assert.equal(await store.readNoteDocument(...note), null);
  await store.saveDraft(lateDraft('first'), true);
  assert.equal(
    (await store.readDraft(...place, 'copy'))?.text,
    'Start. Late words. End.',
  );
});
