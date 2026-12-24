import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { contentDigest } from '@tidynotebook/core';
import { openBoundNote } from '@tidynotebook/editor';
import { readDocumentText } from '@tidynotebook/note-document';
import { openLocalStore, startDocument } from '@tidynotebook/storage-browser';
import {
  LocalStorageError,
  type LocalAcceptedFile,
  type LocalStore,
  type QueueEntry,
} from '@tidynotebook/sync';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { parkedSaves, type ParkedSave } from '../../lib/parked-saves.ts';
import {
  discardParked,
  keepParkedAsNote,
  noteStays,
  retryParked,
  type ParkedPlace,
} from './parked-actions.ts';

const save: ParkedSave = {
  recoveryId: 'recovery-one',
  fileId: 'note-one',
  mutationId: null,
  name: 'Plan',
  path: 'Plan.md',
  reason: 'The server refused this save.',
  managedQuota: false,
  noteIsGone: false,
  text: 'kept text',
  createdAt: '2026-12-23T18:00:00.000Z',
};

await test('a retry that stops at its version keeps the text and writes no draft', async () => {
  const calls: string[] = [];
  const done = (call: string) => () => {
    calls.push(call);
    return Promise.resolve();
  };
  const place: ParkedPlace = {
    accountId: 'me',
    workspaceId: 'area',
    store: {
      checkpoint: () => {
        calls.push('checkpoint');
        return Promise.reject(new LocalStorageError('quota', 'full'));
      },
      discardQueueEntry: done('discard'),
      dropDraft: done('drop draft'),
      listAcceptedFiles: () => Promise.resolve([]),
      listHeldPaths: () => Promise.resolve([]),
      parkedWork: () => Promise.resolve({ kind: 'text' }),
      removeRecovery: done('remove kept text'),
      trashFiles: () => Promise.resolve([]),
    },
  };
  await assert.rejects(
    retryParked(place, save),
    (failure: unknown) =>
      failure instanceof LocalStorageError && failure.kind === 'quota',
  );
  assert.deepEqual(calls, ['checkpoint']);
});

await test('only a retry keeps the refused name of the note', async () => {
  const names: unknown[] = [];
  const nothing = () => Promise.resolve();
  const place: ParkedPlace = {
    accountId: 'me',
    workspaceId: 'area',
    store: {
      checkpoint: () => Promise.resolve(null),
      discardQueueEntry: (_accountId, _mutationId, name) => {
        names.push(name);
        return Promise.resolve();
      },
      dropDraft: nothing,
      listAcceptedFiles: () => Promise.resolve([]),
      listHeldPaths: () => Promise.resolve([]),
      parkedWork: () => Promise.resolve({ kind: 'text' }),
      removeRecovery: nothing,
      trashFiles: () => Promise.resolve([]),
    },
  };
  const parked = { ...save, mutationId: 'mutation-one' };
  await retryParked(place, parked);
  await discardParked(place, parked);
  await keepParkedAsNote(place, parked);
  assert.deepEqual(names, ['keep', 'drop', 'drop']);
});

const live: LocalAcceptedFile = {
  serverOrigin: 'https://notes.example.test',
  accountId: 'me',
  workspaceId: 'area',
  fileId: 'note-one',
  path: 'Plan.md',
  kind: 'note',
  acceptedHeadRevisionId: 'head',
  acceptedHeadDigest: null,
  acceptedPath: 'Plan.md',
  localHeadRevisionId: 'head',
  deleted: false,
  updatedAt: '2026-12-23T18:00:00.000Z',
};
const refused = { ...save, mutationId: 'mutation-one' };
const kept = 'The refused save of Plan is discarded. The note keeps its text.';
const gone = 'The kept text of Plan is discarded.';

for (const [name, files, parked, words] of [
  ['of a live note', [live], refused, kept],
  [
    'of a note that this device moved to Trash',
    [{ ...live, deleted: true }],
    refused,
    gone,
  ],
  [
    'of a note that another device moved to Trash',
    [{ ...live, acceptedPath: null }],
    refused,
    gone,
  ],
  ['of a note with no file row', [], refused, gone],
  ['with no refused save', [live], save, gone],
] as const)
  await test(`Discard says that the note keeps its text only when it does: ${name}`, async () => {
    const nothing = () => Promise.resolve();
    const place: ParkedPlace = {
      accountId: 'me',
      workspaceId: 'area',
      store: {
        checkpoint: () => Promise.resolve(null),
        discardQueueEntry: nothing,
        dropDraft: nothing,
        listAcceptedFiles: () => Promise.resolve(files),
        listHeldPaths: () => Promise.resolve([]),
        parkedWork: () => Promise.resolve({ kind: 'text' }),
        removeRecovery: nothing,
        trashFiles: () => Promise.resolve([]),
      },
    };
    assert.equal(await noteStays(place, parked), words === kept);
    assert.equal(await discardParked(place, parked), words);
  });

await test('the kept text of a deleted note becomes a new note and leaves the list', async (t) => {
  const store = await openLocalStore('https://notes.example.test', {
    indexedDB: new IDBFactory(),
    IDBKeyRange,
  });
  t.after(() => store.close());
  const area = ['me', 'area'] as const;
  await store.saveDraft({
    accountId: 'me',
    workspaceId: 'area',
    workingCopyId: 'closed page',
    fileId: 'gone',
    baseRevisionId: null,
    text: 'Only here',
    path: 'Plan.md',
    deleted: false,
    sequence: 1,
  });
  await store.forgetPurgedFiles(...area, ['gone']);
  const [kept] = parkedSaves(await store.recover(...area));
  assert.ok(kept?.noteIsGone);

  const place = { store, accountId: 'me', workspaceId: 'area' };
  assert.equal(await noteStays(place, kept), false);
  assert.equal(await keepParkedAsNote(place, kept), 'Plan (recovered)');
  assert.deepEqual(await store.recover(...area), []);
  const [entry, ...others] = await store.pending(...area);
  assert.deepEqual(others, []);
  const [revision] = entry?.input.revisions ?? [];
  assert.ok(revision);
  assert.notEqual(revision.fileId, 'gone');
  assert.equal(await store.readRevisionText(...area, revision.id), 'Only here');
});

/** The note `Plan.md` that the server holds as `Text`. */
async function heldNote(t: TestContext) {
  const store = await openLocalStore('https://notes.example.test', {
    indexedDB: new IDBFactory(),
    IDBKeyRange,
  });
  t.after(() => store.close());
  const area = ['me', 'area'] as const;
  const served = startDocument('Text');
  await store.cacheServerNote(...area, {
    fileId: 'note',
    path: 'Plan.md',
    kind: 'note',
    revisionId: 'head',
    digest: await contentDigest('Text'),
    text: 'Text',
    document: served,
    epoch: 1,
  });
  return {
    place: { store, accountId: 'me', workspaceId: 'area' },
    /** The row of a save that the server refused. */
    park: async ([entry]: readonly QueueEntry[]) => {
      const [revision] = entry?.input.revisions ?? [];
      assert.ok(entry && revision);
      const { mutationId } = entry.input;
      const text = await store.readRevisionText(...area, revision.id);
      assert.ok(text !== null);
      await store.markConflict('me', mutationId, {
        errorCode: 'path_conflict',
        recovery: [
          {
            fileId: 'note',
            path: revision.path,
            text,
            reason: 'save_refused',
            code: 'path_conflict',
            mutationId,
          },
        ],
      });
      const [row] = parkedSaves(await store.recover(...area));
      assert.ok(row);
      return row;
    },
    /** Types `text` after the last words and keeps it in no version. */
    type: async (text: string) => {
      const editor = openBoundNote(served, text);
      editor.release();
      assert.ok(editor.startWork);
      await store.appendNoteWork(...area, 'note', 1, editor.startWork, 'copy');
    },
    /** Each save that waits, with its text. */
    waiting: async () => {
      const found: [string, boolean, string | null][] = [];
      for (const { state, input } of await store.pending(...area))
        for (const { id, path, deleted } of input.revisions)
          if (state !== 'conflict')
            found.push([
              path,
              deleted,
              await store.readRevisionText(...area, id),
            ]);
      return found;
    },
    rows: async () => (await store.recover(...area)).length,
  };
}

await test('Retry of a refused move to Trash moves the note to Trash and keeps its text', async (t) => {
  const { place, park, waiting, rows } = await heldNote(t);
  const { store } = place;
  const row = await park(await store.trashFiles('me', 'area', ['note']));
  await retryParked(place, row);
  assert.deepEqual(await waiting(), [['Plan.md', true, '']]);
  const document = await store.readNoteDocument('me', 'area', 'note');
  assert.ok(document);
  assert.equal(readDocumentText(document.bytes), 'Text');
  assert.equal(await rows(), 0);
});

await test('Retry of a refused name keeps the words that came after it', async (t) => {
  const { place, park, type, waiting, rows } = await heldNote(t);
  const { store } = place;
  const row = await park(
    await store.moveFiles('me', 'area', [{ fileId: 'note', toPath: 'New.md' }]),
  );
  assert.equal(row.text, 'Text');
  await type('Text and later words');
  await retryParked(place, row);
  assert.deepEqual(await waiting(), [
    ['New.md', false, 'Text and later words'],
  ]);
  assert.equal(await rows(), 0);
});

for (const [name, change] of [
  [
    'move to Trash',
    ({ store }: { store: LocalStore }) => store.trashFiles('me', 'area', ['note']),
  ],
  [
    'name',
    ({ store }: { store: LocalStore }) =>
      store.moveFiles('me', 'area', [{ fileId: 'note', toPath: 'New.md' }]),
  ],
] as const)
  await test(`a Retry of a refused ${name} that fails leaves no old text to write`, async (t) => {
    const { place, park, waiting, rows } = await heldNote(t);
    const row = await park(await change(place));
    const full = () => Promise.reject(new LocalStorageError('quota', 'full'));
    const failing = new Proxy(place.store, {
      get: (store, key) => {
        if (key === 'checkpoint' || key === 'trashFiles') return full;
        const value: unknown = Reflect.get(store, key);
        return typeof value === 'function' ? value.bind(store) : value;
      },
    });
    await assert.rejects(retryParked({ ...place, store: failing }, row));
    assert.deepEqual([await waiting(), await rows()], [[], 0]);
  });
