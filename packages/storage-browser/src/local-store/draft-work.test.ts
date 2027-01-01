import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { contentDigest, type AcceptedChangeset } from '@tidynotebook/core';
import {
  applyDocumentUpdate,
  documentStateVector,
  encodeDocumentDelta,
  readDocumentText,
  replaceDocumentText,
  startDocument,
} from '@tidynotebook/note-document';
import type {
  Draft,
  LocalCachedNote,
  LocalStore,
  QueueEntry,
} from '@tidynotebook/sync';
import { IDBFactory, IDBKeyRange, IDBObjectStore } from 'fake-indexeddb';
import { openLocalStore } from './index.ts';

const place = ['me', 'area'] as const;
const note = [...place, 'note'] as const;
const version = { kind: 'document', epoch: 1 } as const;

function edited(document: Uint8Array, text: string): Uint8Array {
  const next = replaceDocumentText(document, text);
  assert.ok(next.ok);
  return next.value.document;
}

/** A device with one note of the server. */
async function openDevice(t: TestContext, text = 'Tent.', hasDocument = true) {
  const store = await openLocalStore('https://notes.example.test', {
    indexedDB: new IDBFactory(),
    IDBKeyRange,
  });
  t.after(() => store.close());
  const served = startDocument(text);
  if (hasDocument)
    await store.cacheServerNote(...place, {
      fileId: 'note',
      path: 'Plan.md',
      kind: 'note',
      revisionId: 'head',
      digest: await contentDigest(text),
      text,
      document: served,
      epoch: 1,
    });
  return { store, served };
}

const draft = (text: string, sequence: number, more: Partial<Draft> = {}) => ({
  accountId: 'me',
  workspaceId: 'area',
  workingCopyId: 'copy',
  fileId: 'note',
  baseRevisionId: 'head',
  text,
  path: 'Plan.md',
  deleted: false,
  sequence,
  ...more,
});

/** The draft of an editor whose words the browser refused. */
const refused = (
  document: Uint8Array,
  sequence: number,
  more: Partial<Draft> = {},
): Draft =>
  draft(readDocumentText(document), sequence, {
    seenVector: documentStateVector(document),
    work: { epoch: 1, bytes: document },
    ...more,
  });

/** The draft of an editor whose words the document has. */
const written = (document: Uint8Array, sequence: number): Draft =>
  draft(readDocumentText(document), sequence, {
    documentVector: documentStateVector(document),
  });

const read = (store: LocalStore): Promise<LocalCachedNote | null> =>
  store.readCachedNote(...note);

const storedText = async (store: LocalStore): Promise<string | null> => {
  const document = await store.readNoteDocument(...note);
  return document === null ? null : readDocumentText(document.bytes);
};

/** Refuses each write to some tables, as a browser with no space does. */
function refuseWrites(
  t: TestContext,
  tables: readonly string[],
  isRefused: (row: Partial<Draft>) => boolean = () => true,
): () => void {
  // eslint-disable-next-line @typescript-eslint/unbound-method -- the call below gives it its store.
  const put = IDBObjectStore.prototype.put;
  const { mock } = t.mock.method(
    IDBObjectStore.prototype,
    'put',
    function (this: IDBObjectStore, row: Partial<Draft>, key?: IDBValidKey) {
      if (tables.includes(this.name) && isRefused(row))
        throw new DOMException('The device is full.', 'QuotaExceededError');
      return put.call(this, row, key);
    },
  );
  return () => mock.restore();
}

/** Brings a revision of another device through the feed. */
async function feed(
  store: LocalStore,
  document: Uint8Array,
  file: { path?: string; deleted?: boolean; revisionId?: string } = {},
): Promise<void> {
  const from = await store.readCursor(...place);
  const cursor = String(Number(from ?? '0') + 1);
  const text = readDocumentText(document);
  await store.applyRemoteChanges(
    ...place,
    [
      {
        file: {
          fileId: 'note',
          path: 'Plan.md',
          fileKind: 'note',
          deleted: false,
          revisionId: `head-${cursor}`,
          digest: await contentDigest(text),
          text,
          document: { kind: 'update', bytes: document, epoch: 1 },
          ...file,
        },
        purgedFileId: null,
      },
    ],
    cursor,
    from,
  );
}

/** The answer of the server that takes one save. */
function accepted(entry: QueueEntry, path = 'Plan.md'): AcceptedChangeset {
  const [revision] = entry.input.revisions;
  assert.ok(revision);
  return {
    mutationId: entry.input.mutationId,
    revisionIds: [revision.id],
    cursor: '1',
    superseded: [],
    revisions: [
      {
        revisionId: revision.id,
        fileId: 'note',
        parents: revision.parents,
        path,
        deleted: revision.deleted,
        digest: '',
        size: 0,
        actorAccountId: 'me',
        serverTime: revision.clientTime,
        message: null,
        epoch: 1,
        acceptedState: null,
        merged: false,
      },
    ],
  };
}

await test('refused words stay when another tab writes the same draft later', async (t) => {
  const { store, served } = await openDevice(t);
  await store.saveDraft(refused(edited(served, 'Tent. Stove.'), 2));
  const other = edited(served, 'Map. Tent.');
  await store.appendNoteWork(
    ...note,
    1,
    encodeDocumentDelta(other, documentStateVector(served)),
    'tab',
  );
  await store.saveDraft(written(other, 5));
  const cached = await read(store);
  assert.equal(cached?.text, 'Map. Tent. Stove.');
  assert.equal(cached.stale, false);
  assert.equal(await storedText(store), 'Map. Tent.');
  assert.ok(cached.document?.work);
  const joined = applyDocumentUpdate(
    cached.document.bytes,
    cached.document.work,
  );
  assert.ok(joined.ok);
  assert.equal(joined.value.text, 'Map. Tent. Stove.');
});

await test('refused words stay when their draft arrives after a newer one', async (t) => {
  const { store, served } = await openDevice(t);
  await store.saveDraft(written(served, 5));
  await store.saveDraft(refused(edited(served, 'Tent. Stove.'), 2));
  const cached = await read(store);
  assert.equal(cached?.text, 'Tent. Stove.');
  assert.equal(cached.sequence, 5);
});

await test('two tabs with refused words keep the words of both', async (t) => {
  const { store, served } = await openDevice(t);
  await store.saveDraft(refused(edited(served, 'Tent. Stove.'), 2));
  await store.saveDraft(refused(edited(served, 'Map. Tent.'), 3));
  assert.equal((await read(store))?.text, 'Map. Tent. Stove.');
});

await test('refused words of two drafts of one note join', async (t) => {
  const { store, served } = await openDevice(t);
  const other = { workingCopyId: 'other' };
  await store.saveDraft(refused(edited(served, 'Tent. Stove.'), 2, other));
  await store.saveDraft(refused(edited(served, 'Map. Tent.'), 3));
  assert.equal((await read(store))?.text, 'Map. Tent. Stove.');
});

await test('the next version has the refused words of another tab', async (t) => {
  const { store, served } = await openDevice(t);
  await store.saveDraft(refused(edited(served, 'Tent. Stove.'), 2));
  const entry = await store.checkpoint(written(served, 5), null, version);
  assert.ok(entry);
  assert.equal(await storedText(store), 'Tent. Stove.');
  const cached = await read(store);
  assert.equal(cached?.text, 'Tent. Stove.');
  assert.equal(cached.document?.work, undefined);
});

await test('refused words that another device has are there one time', async (t) => {
  const { store, served } = await openDevice(t);
  const mine = edited(served, 'Tent. Mine.');
  await store.saveDraft(refused(mine, 2));
  await feed(store, edited(mine, 'Tent. Mine. Yours.'));
  const cached = await read(store);
  assert.equal(cached?.text, 'Tent. Mine. Yours.');
  assert.equal(cached.stale, false);
  assert.equal(cached.document?.work, undefined);
});

await test('refused words join the new words of another device with no question', async (t) => {
  const { store, served } = await openDevice(t);
  await store.saveDraft(refused(edited(served, 'Tent. Mine.'), 2));
  await feed(store, edited(served, 'Yours. Tent.'));
  const cached = await read(store);
  assert.equal(cached?.stale, false);
  assert.equal(cached.text, 'Yours. Tent. Mine.');
});

await test('text that a refused write removed does not come back', async (t) => {
  const { store, served } = await openDevice(t, 'Tent. Old.');
  await store.saveDraft(refused(edited(served, 'Tent.'), 2));
  await feed(store, edited(served, 'New. Tent. Old.'));
  assert.equal((await read(store))?.text, 'New. Tent.');
  await store.moveFiles(...place, [{ fileId: 'note', toPath: 'List.md' }]);
  assert.equal(await storedText(store), 'New. Tent.');
});

await test('a note opens with refused words after a head with the same text as the draft', async (t) => {
  const { store, served } = await openDevice(t);
  await store.saveDraft(refused(edited(served, 'Tent. Stove.'), 2));
  await store.saveDraft(written(served, 5));
  await feed(store, served);
  assert.equal((await read(store))?.text, 'Tent. Stove.');
  assert.equal((await read(store))?.text, 'Tent. Stove.');
});

await test('refused words that arrive during a version stay after its answer', async (t) => {
  const { store, served } = await openDevice(t);
  const next = edited(served, 'Map. Tent.');
  await store.mergeNoteWork(...note, 1, next);
  const entry = await store.checkpoint(written(next, 5), null, version);
  assert.ok(entry);
  await store.saveDraft(refused(edited(served, 'Tent. Stove.'), 2));
  await store.acknowledge('me', [accepted(entry)]);
  assert.equal((await read(store))?.text, 'Map. Tent. Stove.');
});

await test('refused words stay when the answer to a version comes after the feed', async (t) => {
  const { store, served } = await openDevice(t);
  const next = edited(served, 'Map. Tent.');
  await store.mergeNoteWork(...note, 1, next);
  const entry = await store.checkpoint(written(next, 5), null, version);
  const revisionId = entry?.input.revisions[0]?.id;
  assert.ok(entry && revisionId);
  await feed(store, next, { revisionId });
  await store.saveDraft(refused(edited(served, 'Tent. Stove.'), 2));
  await store.acknowledge('me', [accepted(entry)]);
  assert.equal((await read(store))?.text, 'Map. Tent. Stove.');
});

for (const [name, text] of [
  ['has', 'Map. Tent.'],
  ['does not have', 'Tent.'],
] as const)
  await test(`refused words with no space stay when a version ${name} new text`, async (t) => {
    const { store, served } = await openDevice(t);
    const next = edited(served, text);
    if (next !== served) await store.mergeNoteWork(...note, 1, next);
    await store.saveDraft(refused(edited(served, 'Tent. Stove.'), 2));
    let isFirst = true;
    refuseWrites(t, ['documents'], () => {
      const isRefused = isFirst;
      isFirst = false;
      return isRefused;
    });
    await store.checkpoint(written(next, 5), null, version);
    assert.equal(isFirst, false);
    assert.equal(
      (await read(store))?.text,
      text.replace('Tent.', 'Tent. Stove.'),
    );
  });

await test('refused words that a newer text of another tab lacks stay out of its text', async (t) => {
  const { store, served } = await openDevice(t);
  const other = { workingCopyId: 'other' };
  await store.saveDraft(refused(edited(served, 'Tent. Stove.'), 2, other));
  await store.saveDraft(
    refused(edited(served, 'Map. Tent.'), 3, { work: null }),
  );
  const cached = await read(store);
  assert.equal(cached?.text, 'Map. Tent.');
  assert.equal(cached.document?.work, undefined);
});

await test('a restore on a full browser keeps the name of another device', async (t) => {
  const { store, served } = await openDevice(t);
  await store.saveDraft(refused(edited(served, 'Tent. Stove.'), 2));
  await feed(store, served, { path: 'Elsewhere.md' });
  const hasSpace = refuseWrites(t, ['documents']);
  const [trashed] = await store.trashFiles(...place, ['note']);
  hasSpace();
  refuseWrites(t, ['recovery']);
  const revisionId = trashed?.input.revisions[0]?.id;
  assert.ok(trashed && revisionId);
  const answer = { ...accepted(trashed, 'Elsewhere.md'), cursor: '2' };
  await store.acknowledge('me', [answer]);
  await feed(store, served, {
    path: 'Elsewhere.md',
    deleted: true,
    revisionId,
  });
  const restored = await store.restoreFile(...note);
  assert.equal(restored?.input.revisions[0]?.path, 'Elsewhere.md');
});

await test('Trash of another device keeps the refused words in the note', async (t) => {
  const { store, served } = await openDevice(t);
  await store.saveDraft(refused(edited(served, 'Tent. Stove.'), 2));
  await store.saveDraft(written(served, 5));
  await feed(store, served, { deleted: true });
  assert.equal(await storedText(store), 'Tent. Stove.');
});

await test('Trash of this device takes the refused words with the note', async (t) => {
  const { store, served } = await openDevice(t);
  await store.saveDraft(refused(edited(served, 'Tent. Stove.'), 2));
  await store.trashFiles(...place, ['note']);
  assert.equal(await storedText(store), 'Tent. Stove.');
});

await test('a restore brings a note back with words that the browser refused after its deletion', async (t) => {
  const { store, served } = await openDevice(t);
  await feed(store, served, { deleted: true });
  await store.saveDraft(refused(edited(served, 'Tent. Stove.'), 2));
  const entry = await store.restoreFile(...note);
  assert.equal(entry?.input.revisions[0]?.deleted, false);
  assert.equal((await read(store))?.text, 'Tent. Stove.');
});

await test('a full browser keeps the text of a draft when its work has no space', async (t) => {
  const { store, served } = await openDevice(t);
  const first = edited(served, 'Tent. Stove.');
  await store.saveDraft(refused(first, 2));
  const hasSpace = refuseWrites(
    t,
    ['drafts'],
    (row) => row.sequence === 3 && row.work !== null,
  );
  await store.saveDraft(refused(edited(first, 'Tent. Stove. Map.'), 3));
  hasSpace();
  const cached = await read(store);
  assert.equal(cached?.text, 'Tent. Stove. Map.');
  assert.equal(cached.document?.work, undefined);
});

await test('a full browser that refuses a draft without its work says so', async (t) => {
  const { store, served } = await openDevice(t);
  refuseWrites(t, ['drafts']);
  await assert.rejects(
    store.saveDraft(refused(edited(served, 'Tent. Stove.'), 2)),
    { kind: 'quota' },
  );
});

await test('a full browser keeps the refused words for the next time', async (t) => {
  const { store, served } = await openDevice(t);
  await store.saveDraft(refused(edited(served, 'Tent. Stove.'), 2));
  const hasSpace = refuseWrites(t, ['documents']);
  await store.moveFiles(...place, [{ fileId: 'note', toPath: 'List.md' }]);
  hasSpace();
  const cached = await read(store);
  assert.equal(cached?.text, 'Tent. Stove.');
  assert.equal(cached.path, 'List.md');
  assert.ok(cached.document?.work);
});

await test('refused words of another generation stay as text', async (t) => {
  const { store, served } = await openDevice(t);
  const mine = edited(served, 'Tent. Stove.');
  await store.saveDraft(refused(mine, 2, { work: { epoch: 2, bytes: mine } }));
  const cached = await read(store);
  assert.equal(cached?.text, 'Tent. Stove.');
  assert.equal(cached.document?.work, undefined);
});

await test('damaged work does not stop the open of a note', async (t) => {
  const { store, served } = await openDevice(t);
  const mine = edited(served, 'Tent. Stove.');
  const bytes = new Uint8Array([9, 200, 200]);
  await store.saveDraft(refused(mine, 2, { work: { epoch: 1, bytes } }));
  assert.equal((await read(store))?.text, 'Tent. Stove.');
  await store.saveDraft(refused(mine, 3));
  assert.equal((await read(store))?.text, 'Tent. Stove.');
});

await test('work past the bound of one update is not kept', async (t) => {
  const { store } = await openDevice(t);
  const large = startDocument('x'.repeat(2 * 1024 * 1024 + 1));
  const keepsWork: boolean[] = [];
  refuseWrites(t, ['drafts'], (row) => {
    keepsWork.push(row.work !== null);
    return false;
  });
  await store.saveDraft(refused(large, 2));
  assert.deepEqual(keepsWork, [false]);
  const cached = await read(store);
  assert.equal(cached?.text.length, 2 * 1024 * 1024 + 1);
  assert.equal(cached.document?.work, undefined);
});

await test('a new note with no document keeps the text of its draft one time', async (t) => {
  const { store } = await openDevice(t, '', false);
  const mine = startDocument('Tent.');
  await store.saveDraft(refused(mine, 2, { baseRevisionId: null }));
  const cached = await read(store);
  assert.equal(cached?.text, 'Tent.');
  await store.mergeNoteWork(...note, 1, startDocument('Tent.'));
  await store.checkpoint(
    draft('Tent.', 4, { baseRevisionId: null }),
    null,
    version,
  );
  assert.equal(await storedText(store), 'Tent.');
});

await test('the person who keeps the text of the draft gets no refused words after it', async (t) => {
  const { store, served } = await openDevice(t);
  await store.saveDraft(refused(edited(served, 'Tent. Stove.'), 2));
  await store.rebaseDraft(...place, 'copy');
  assert.equal((await read(store))?.document?.work, undefined);
});

for (const [name, text, isAsked] of [
  ['lacks text of the note', 'Tent. Mine.', true],
  ['only adds text', 'Tent. Yours. Mine.', false],
] as const)
  await test(`a draft of an earlier release that ${name} ${isAsked ? 'asks' : 'does not ask'}`, async (t) => {
    const { store, served } = await openDevice(t);
    await store.mergeNoteWork(...note, 1, edited(served, 'Tent. Yours.'));
    await store.saveDraft(draft(text, 2));
    const cached = await read(store);
    assert.equal(cached?.stale, isAsked);
    assert.equal(cached.text, text);
    assert.equal(cached.acceptedText, isAsked ? 'Tent. Yours.' : null);
  });

await test('a full browser does not write the words of two tabs two times', async (t) => {
  const { store, served } = await openDevice(t);
  await store.saveDraft(refused(edited(served, 'Tent. Stove.'), 2));
  const other = edited(served, 'Map. Tent.');
  await store.saveDraft(refused(other, 3));
  const last = refused(edited(other, 'Map. Tent. Rope.'), 4);
  let isFirst = true;
  refuseWrites(t, ['drafts'], () => {
    const isRefused = isFirst;
    isFirst = false;
    return isRefused;
  });
  await assert.rejects(store.saveDraft(last), { kind: 'quota' });
  assert.equal((await read(store))?.text, 'Map. Tent. Stove.');
  await store.saveDraft(last);
  const text = (await read(store))?.text ?? '';
  assert.deepEqual(text.split(' ').toSorted(), [
    'Map.',
    'Rope.',
    'Stove.',
    'Tent.',
  ]);
});

await test('a draft with only text keeps the refused words of another tab', async (t) => {
  const { store, served } = await openDevice(t);
  await store.saveDraft(refused(edited(served, 'Tent. Stove.'), 2));
  const other = edited(served, 'Map. Tent.');
  await store.saveDraft(refused(other, 3, { work: null }));
  await store.mergeNoteWork(...note, 1, other);
  await store.checkpoint(written(other, 4), null, version);
  assert.equal(await storedText(store), 'Map. Tent. Stove.');
});

await test('work of an earlier generation does not stop a draft with only text', async (t) => {
  const { store, served } = await openDevice(t);
  const old = startDocument('Old.');
  await store.saveDraft(refused(old, 2, { work: { epoch: 0, bytes: old } }));
  const isLarge = (row: Partial<Draft>) => row.work?.epoch === 1;
  refuseWrites(t, ['drafts'], isLarge);
  await store.saveDraft(refused(edited(served, 'Tent. Stove.'), 3));
  assert.equal((await read(store))?.text, 'Tent. Stove.');
});

await test('a full browser says that it left out the words of an older draft', async (t) => {
  const { store, served } = await openDevice(t);
  await store.saveDraft(written(served, 5));
  refuseWrites(t, ['drafts'], (row) => row.work !== null);
  await assert.rejects(
    store.saveDraft(refused(edited(served, 'Tent. Stove.'), 2)),
    { kind: 'quota' },
  );
  await store.saveDraft(refused(served, 2));
});

await test('refused words that join the note are words that the server does not have', async (t) => {
  const { store, served } = await openDevice(t);
  const mine = edited(served, 'Tent. Stove.');
  await store.saveDraft(refused(mine, 2));
  await store.moveFiles(...place, [{ fileId: 'note', toPath: 'List.md' }]);
  assert.equal((await read(store))?.unversioned, true);
  const row = await store.readDraft(...place, 'copy');
  assert.deepEqual(row?.documentVector, documentStateVector(mine));
});

await test('a failure that is not a lack of space stops the join of refused words', async (t) => {
  const { store, served } = await openDevice(t);
  await store.saveDraft(refused(edited(served, 'Tent. Stove.'), 2));
  // eslint-disable-next-line @typescript-eslint/unbound-method -- the call below gives it its store.
  const put = IDBObjectStore.prototype.put;
  let isFirst = true;
  t.mock.method(
    IDBObjectStore.prototype,
    'put',
    function (this: IDBObjectStore, row: unknown, key?: IDBValidKey) {
      if (isFirst && this.name === 'documents') {
        isFirst = false;
        throw new DOMException('The database is damaged.', 'UnknownError');
      }
      return put.call(this, row, key);
    },
  );
  await assert.rejects(
    store.moveFiles(...place, [{ fileId: 'note', toPath: 'List.md' }]),
  );
  assert.equal(isFirst, false);
});

/** A full download that does not have the note. */
async function downloadWithout(store: LocalStore): Promise<void> {
  const cursor = await store.readCursor(...place);
  await store.stageSnapshot(...place, 'token', [], '9', cursor, 'tab', [], 2);
  await store.activateSnapshot('token');
}

/** A draft with the text of one tab and the refused words of another one. */
async function openTwoTabs(t: TestContext) {
  const device = await openDevice(t);
  const { store, served } = device;
  await store.saveDraft(refused(edited(served, 'Tent. Stove.'), 2));
  const other = edited(served, 'Map. Tent.');
  await store.mergeNoteWork(...note, 1, other, true);
  await store.saveDraft(written(other, 5));
  return device;
}

await test('the copies after a loss of access have the refused words', async (t) => {
  const { store } = await openTwoTabs(t);
  const copies = await store.workspaceAccessCopies(...place);
  assert.ok(copies.some(({ text }) => text === 'Map. Tent. Stove.'));
});

await test('the copies after a loss of access have refused words beside the text of the server', async (t) => {
  const { store, served } = await openDevice(t);
  await store.saveDraft(refused(edited(served, 'Tent. Stove.'), 2));
  await store.saveDraft(written(served, 5));
  const copies = await store.workspaceAccessCopies(...place);
  assert.deepEqual(
    copies.map(({ text }) => text),
    ['Tent. Stove.'],
  );
});

await test('a permanent deletion keeps the refused words of each tab', async (t) => {
  const { store } = await openTwoTabs(t);
  await store.forgetPurgedFiles(...place, ['note']);
  const [kept] = await store.recover(...place);
  assert.equal(kept?.text, 'Map. Tent. Stove.');
});

await test('a full download without the note keeps the refused words of each tab', async (t) => {
  const { store } = await openTwoTabs(t);
  await downloadWithout(store);
  const [kept] = await store.recover(...place);
  assert.equal(kept?.text, 'Map. Tent. Stove.');
  assert.equal(await storedText(store), 'Map. Tent.');
});

for (const [name, forget] of [
  [
    'a permanent deletion',
    (store: LocalStore) => store.forgetPurgedFiles(...place, ['note']),
  ],
  ['a full download without the note', downloadWithout],
] as const)
  await test(`a browser that refuses the document takes ${name}`, async (t) => {
    const { store, served } = await openDevice(t);
    await store.saveDraft(refused(edited(served, 'Tent. Stove.'), 2));
    refuseWrites(t, ['documents']);
    await forget(store);
    const [kept] = await store.recover(...place);
    assert.equal(kept?.text, 'Tent. Stove.');
  });

for (const [name, text, isAsked] of [
  ['has', 'Tent. Old. Mine.', false],
  ['lacks a removal of', 'Tent. Mine.', true],
] as const)
  await test(`a document that ${name} a draft with only text ${isAsked ? 'asks' : 'does not ask'}`, async (t) => {
    const { store, served } = await openDevice(t, 'Tent. Old.');
    const added = edited(served, 'Tent. Old. Mine.');
    const mine = edited(added, text);
    await store.saveDraft(refused(mine, 2, { work: null }));
    await store.mergeNoteWork(
      ...note,
      1,
      edited(added, 'Yours. Tent. Old. Mine.'),
    );
    const cached = await read(store);
    assert.equal(cached?.stale, isAsked);
    assert.equal(cached.text, isAsked ? text : 'Yours. Tent. Old. Mine.');
  });

await test('an older draft of a new note with no document adds no second text', async (t) => {
  const { store } = await openDevice(t, '', false);
  await store.saveDraft(draft('Tent. Map.', 5, { baseRevisionId: null }));
  const older = refused(startDocument('Tent.'), 2, { baseRevisionId: null });
  await store.saveDraft(older);
  assert.equal((await read(store))?.text, 'Tent. Map.');
  await store.mergeNoteWork(...note, 1, startDocument('Tent. Map.'));
  await store.checkpoint(
    draft('Tent. Map.', 6, { baseRevisionId: null }),
    null,
    version,
  );
  assert.equal(await storedText(store), 'Tent. Map.');
});

for (const isOlder of [false, true])
  await test(`a full browser does not leave out a removal of ${isOlder ? 'an older' : 'the held'} draft`, async (t) => {
    const { store, served } = await openDevice(t, 'Tent. Old.');
    const drafts = [
      refused(edited(served, 'Tent.'), 2),
      refused(served, 3),
    ] as const;
    const [first, second] = isOlder ? drafts.toReversed() : drafts;
    assert.ok(first && second);
    await store.saveDraft(first);
    let isFirst = true;
    refuseWrites(t, ['drafts'], () => {
      const isRefused = isFirst;
      isFirst = false;
      return isRefused;
    });
    await assert.rejects(store.saveDraft(second), { kind: 'quota' });
    await store.saveDraft(second);
    assert.equal((await read(store))?.text, 'Tent.');
  });

/** A draft that removed text, with damaged work, beside a draft that joins. */
async function openDamaged(t: TestContext) {
  const device = await openDevice(t, 'Tent. Stove.');
  const { store, served } = device;
  await store.saveDraft(refused(served, 1, { workingCopyId: 'other' }));
  const bytes = new Uint8Array([9, 200, 200]);
  await store.saveDraft(
    refused(edited(served, 'Tent.'), 2, { work: { epoch: 1, bytes } }),
  );
  return device;
}

await test('damaged work is not in the note because the work of another draft is', async (t) => {
  const { store } = await openDamaged(t);
  assert.equal((await read(store))?.text, 'Tent.');
});

await test('a draft with damaged work keeps its text when the work of another draft joins', async (t) => {
  const { store } = await openDamaged(t);
  await store.moveFiles(...place, [{ fileId: 'note', toPath: 'List.md' }]);
  assert.equal((await read(store))?.text, 'Tent.');
});

await test('an older draft that arrives while a note opens keeps its work', async (t) => {
  const { store, served } = await openDevice(t);
  await store.saveDraft(written(served, 3));
  await Promise.all([
    read(store),
    store.saveDraft(refused(edited(served, 'Tent. Stove.'), 2)),
  ]);
  assert.equal((await read(store))?.text, 'Tent. Stove.');
});
