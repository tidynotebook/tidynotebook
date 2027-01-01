import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { contentDigest, type AcceptedChangeset } from '@tidynotebook/core';
import {
  documentStateVector,
  encodeDocumentDelta,
  readDocumentText,
  replaceDocumentText,
  startDocument,
} from '@tidynotebook/note-document';
import {
  createNote,
  isLocalStorageError,
  type Draft,
  type LocalChange,
  type LocalStore,
  type QueueEntry,
} from '@tidynotebook/sync';
import { IDBFactory, IDBKeyRange, IDBObjectStore } from 'fake-indexeddb';
import { createDatabase, defaultDatabaseName } from '../database.ts';
import { openLocalStore } from './index.ts';

const place = ['me', 'area'] as const;
const note = [...place, 'note'] as const;

/** A device that holds the note `Plan.md` with the text `Text`. */
async function device(t: TestContext) {
  const indexedDB = new IDBFactory();
  const open = async (): Promise<LocalStore> => {
    const store = await openLocalStore('https://notes.example.test', {
      indexedDB,
      IDBKeyRange,
    });
    t.after(() => store.close());
    return store;
  };
  const store = await open();
  const served = startDocument('Text');
  /** A screen reads the live note from the server. */
  const readFromServer = async (revisionId: string): Promise<void> =>
    store.cacheServerNote(...place, {
      fileId: 'note',
      path: 'Plan.md',
      kind: 'note',
      revisionId,
      digest: await contentDigest('Text'),
      text: 'Text',
      document: served,
      epoch: 1,
    });
  await readFromServer('head');
  let sequence = 0;
  let read = 0;
  const draft = (text: string, extra: Partial<Draft> = {}): Draft => ({
    accountId: 'me',
    workspaceId: 'area',
    workingCopyId: 'copy',
    fileId: 'note',
    baseRevisionId: 'head',
    text,
    path: 'Plan.md',
    deleted: false,
    sequence: (sequence += 1),
    ...extra,
  });
  /** Each key goes to the document at once. */
  const type = async (text: string): Promise<void> => {
    const held = await store.readNoteDocument(...note);
    assert.ok(held);
    const next = replaceDocumentText(held.bytes, text);
    assert.ok(next.ok);
    const work = encodeDocumentDelta(
      next.value.document,
      documentStateVector(held.bytes),
    );
    await store.appendNoteWork(...note, 1, work, 'copy');
  };
  const save = async (text: string, path = 'Plan.md') => {
    await type(text);
    const entry = await store.checkpoint(draft(text, { path }), null, {
      kind: 'document',
      epoch: 1,
    });
    assert.ok(entry);
    return entry;
  };
  /** What another device did, in the order of the feed. */
  const feedAll = async (
    steps: readonly (readonly [revisionId: string, deleted: boolean])[],
    path = 'Plan.md',
  ): Promise<void> => {
    const digest = await contentDigest('Text');
    const empty = await contentDigest('');
    const changes = steps.map(([revisionId, deleted]) => ({
      file: {
        fileId: 'note',
        path,
        fileKind: 'note' as const,
        deleted,
        revisionId,
        digest: deleted ? empty : digest,
        text: deleted ? '' : null,
        document: deleted
          ? null
          : {
              kind: 'update' as const,
              bytes: encodeDocumentDelta(
                served,
                documentStateVector(startDocument('')),
              ),
              epoch: 1,
            },
      },
      purgedFileId: null,
    }));
    const cursor = await store.readCursor(...place);
    const next = String((read += steps.length));
    assert.ok(await store.applyRemoteChanges(...place, changes, next, cursor));
  };
  /** Another device replaces the text, after all that this device sent. */
  const change = async (text: string, path: string): Promise<void> => {
    const held = await store.readNoteDocument(...note);
    assert.ok(held);
    const next = replaceDocumentText(held.bytes, text);
    assert.ok(next.ok);
    const file = {
      fileId: 'note',
      path,
      fileKind: 'note' as const,
      deleted: false,
      revisionId: `change-${String(read)}`,
      digest: await contentDigest(text),
      text: null,
      document: {
        kind: 'update' as const,
        bytes: encodeDocumentDelta(
          next.value.document,
          documentStateVector(startDocument('')),
        ),
        epoch: 1,
      },
    };
    const cursor = await store.readCursor(...place);
    assert.ok(
      await store.applyRemoteChanges(
        ...place,
        [{ file, purgedFileId: null }],
        String((read += 1)),
        cursor,
      ),
    );
  };
  /** Changes the row of the note to one that an earlier version wrote. */
  const asEarlier = async (row: {
    readonly deleted?: false;
    readonly isLeftOut?: false;
  }): Promise<void> => {
    const { db, tables } = createDatabase(defaultDatabaseName, {
      indexedDB,
      IDBKeyRange,
    });
    await db.open();
    assert.equal(await tables.acceptedFiles.toCollection().modify(row), 1);
    db.close();
  };
  /**
   * Keeps `text` in a draft that the document lacks, and renames the note as an
   * earlier version did it: the version of the new name has the text.
   */
  const renameEarlier = async (
    text: string,
    toPath = 'New.md',
  ): Promise<QueueEntry> => {
    await store.saveDraft(draft(text));
    const [entry] = await store.moveFiles(...place, [
      { fileId: 'note', toPath },
    ]);
    assert.ok(entry);
    const id = entry.input.revisions[0]?.id;
    const { db, tables } = createDatabase(defaultDatabaseName, {
      indexedDB,
      IDBKeyRange,
    });
    await db.open();
    const digest = await contentDigest(text);
    const versions = tables.checkpoints.filter((one) => one.revisionId === id);
    assert.equal(await versions.modify({ digest }), 1);
    const content = await tables.contents.toCollection().first();
    assert.ok(content);
    await tables.contents.put({ ...content, digest, text });
    db.close();
    return entry;
  };
  /** Changes each draft to one that an earlier version wrote. */
  const asEarlierDraft = async (): Promise<void> => {
    const { db, tables } = createDatabase(defaultDatabaseName, {
      indexedDB,
      IDBKeyRange,
    });
    await db.open();
    const all = tables.drafts.toCollection();
    assert.equal(await all.modify({ documentVector: null }), 1);
    db.close();
  };
  /**
   * A new name waits, another device moves the note to Trash, and the editor
   * writes its draft after that. Answers the save of the name.
   */
  const draftInTrash = async (): Promise<QueueEntry> => {
    const [rename] = await store.moveFiles(...place, [
      { fileId: 'note', toPath: 'New.md' },
    ]);
    const revision = rename?.input.revisions[0];
    assert.ok(rename && revision);
    await type('Text mine');
    const held = await store.readNoteDocument(...note);
    assert.ok(held);
    await feed('trash', true);
    await store.saveDraft(
      draft('Text mine', {
        baseRevisionId: revision.id,
        path: 'New.md',
        documentVector: documentStateVector(held.bytes),
      }),
    );
    assert.equal((await store.readCachedNote(...note))?.deleted, true);
    return rename;
  };
  /** Adds the damaged draft of another live note, with the mark of a deletion. */
  const damageDraft = async (): Promise<void> => {
    const { db, tables } = createDatabase(defaultDatabaseName, {
      indexedDB,
      IDBKeyRange,
    });
    await db.open();
    const [row] = await tables.drafts.toArray();
    const [file] = await tables.acceptedFiles.toArray();
    assert.ok(row && file);
    const other = { fileId: 'another', path: 'Another.md' };
    await tables.acceptedFiles.put({ ...file, ...other, deleted: false });
    await tables.drafts.put({
      ...row,
      ...other,
      workingCopyId: 'damaged',
      deleted: true,
      documentVector: documentStateVector(served),
      sequence: Number.NaN,
    });
    db.close();
  };
  /** Marks the draft of a live note, as an earlier version left it. */
  const markDraft = async (): Promise<void> => {
    const { db, tables } = createDatabase(defaultDatabaseName, {
      indexedDB,
      IDBKeyRange,
    });
    await db.open();
    const all = tables.drafts.toCollection();
    assert.equal(await all.modify({ deleted: true }), 1);
    db.close();
  };
  /** Makes one draft the newest of all. */
  const saveLast = async (workingCopyId: string): Promise<void> => {
    const { db, tables } = createDatabase(defaultDatabaseName, {
      indexedDB,
      IDBKeyRange,
    });
    await db.open();
    const savedAt = '2999-01-01T00:00:00.000Z';
    const one = tables.drafts.filter(
      (row) => row.workingCopyId === workingCopyId,
    );
    assert.equal(await one.modify({ savedAt }), 1);
    db.close();
  };
  /** Removes the versions of this device, as a clean up of old ones does. */
  const dropVersions = async (): Promise<void> => {
    const { db, tables } = createDatabase(defaultDatabaseName, {
      indexedDB,
      IDBKeyRange,
    });
    await db.open();
    await tables.checkpoints.clear();
    db.close();
  };
  /** Gives a version another parent, as no code does it. */
  const nameParent = async (
    revisionId: string,
    parentId: string,
  ): Promise<void> => {
    const { db, tables } = createDatabase(defaultDatabaseName, {
      indexedDB,
      IDBKeyRange,
    });
    await db.open();
    const versions = tables.checkpoints.filter(
      (one) => one.revisionId === revisionId,
    );
    assert.equal(await versions.modify({ parents: [parentId] }), 1);
    db.close();
  };
  /** A full download that names no note, because the note is in Trash. */
  const leaveOut = async (cursor: string): Promise<void> => {
    read = Number(cursor);
    const base = await store.readCursor(...place);
    await store.stageSnapshot(
      ...place,
      'token',
      [],
      cursor,
      base,
      'tab',
      [],
      2,
    );
    await store.activateSnapshot('token');
  };
  /** A full download that names the note, because another device restored it. */
  const bringBack = async (cursor: string): Promise<void> => {
    read = Number(cursor);
    const base = await store.readCursor(...place);
    const token = 'token';
    const revisionId = 'restored';
    await store.stageSnapshot(
      ...place,
      token,
      [revisionId],
      cursor,
      base,
      'tab',
      [],
      2,
    );
    await store.storeSnapshotRevision(...place, {
      token,
      revisionId,
      fileId: 'note',
      path: 'Plan.md',
      kind: 'note',
      deleted: false,
      digest: await contentDigest('Text'),
      text: 'Text',
      document: served,
      epoch: 1,
      serverTime: null,
    });
    await store.activateSnapshot(token);
  };
  /** Another device moves the note to Trash, or restores it. */
  const feed = (
    revisionId: string,
    deleted: boolean,
    path?: string,
  ): Promise<void> => feedAll([[revisionId, deleted]], path);
  return {
    store,
    open,
    readFromServer,
    draft,
    type,
    save,
    feed,
    feedAll,
    leaveOut,
    bringBack,
    change,
    asEarlier,
    asEarlierDraft,
    draftInTrash,
    markDraft,
    damageDraft,
    renameEarlier,
    nameParent,
    dropVersions,
    saveLast,
    /** The note is in Trash here, nothing goes out, and the words are there. */
    assertWaits: async (text: string, from = store): Promise<void> => {
      const cached = await from.readCachedNote(...note);
      assert.equal(cached?.deleted, true);
      assert.ok(cached.document);
      assert.equal(readDocumentText(cached.document.bytes), text);
      assert.deepEqual(await from.pending(...place), []);
      assert.deepEqual(await from.waitingWords(...place), [
        { fileId: 'note', sendsAtStart: false },
      ]);
      assert.deepEqual(await from.recover(...place), []);
    },
  };
}

for (const [name, write] of [
  ['a save', (d) => d.save('Text mine')],
  [
    'two saves',
    async (d) => {
      await d.save('Text a');
      await d.save('Text mine');
    },
  ],
  ['keys that no version holds', (d) => d.type('Text mine')],
  [
    'a save and keys after it',
    async (d) => {
      await d.save('Text a');
      await d.type('Text mine');
      await d.store.saveDraft(d.draft('Text mine'));
    },
  ],
] satisfies readonly [
  string,
  (d: Awaited<ReturnType<typeof device>>) => Promise<unknown>,
][]) {
  await test(`${name}: the words wait in Trash, also after a reload`, async (t) => {
    const d = await device(t);
    await write(d);
    await d.feed('trash', true);
    await d.assertWaits('Text mine');
    await d.assertWaits('Text mine', await d.open());
  });

  await test(`${name}: a restore of this device sends the words one time`, async (t) => {
    const d = await device(t);
    await write(d);
    await d.feed('trash', true);
    await d.store.restoreFile(...note);
    const saves = await d.store.pending(...place);
    const revisions = saves.flatMap(({ input }) => input.revisions);
    assert.deepEqual(
      revisions.map(({ restoredFrom }) => restoredFrom),
      ['trash'],
    );
    const id = revisions[0]?.id ?? '';
    assert.equal(await d.store.readRevisionText(...place, id), 'Text mine');
    assert.deepEqual(await d.store.waitingWords(...place), []);
  });

  await test(`${name}: a restore of another device lets the words go`, async (t) => {
    const d = await device(t);
    await write(d);
    await d.feed('trash', true);
    const changes: LocalChange[] = [];
    d.store.subscribe((change) => changes.push(change));
    await d.feed('restored', false);
    assert.equal(changes.filter(({ restored }) => restored === true).length, 1);
    const cached = await d.store.readCachedNote(...note);
    assert.equal(cached?.text, 'Text mine');
    assert.equal(cached.deleted, false);
    assert.equal(cached.unversioned, true);
    assert.deepEqual(await d.store.waitingWords(...place), [
      { fileId: 'note', sendsAtStart: true },
    ]);
  });

  await test(`${name}: a permanent deletion moves the words to Needs attention`, async (t) => {
    const d = await device(t);
    await write(d);
    await d.feed('trash', true);
    await d.store.forgetPurgedFiles(...place, ['note']);
    assert.deepEqual(
      (await d.store.recover(...place)).map(({ text, reason }) => ({
        text,
        reason,
      })),
      [{ text: 'Text mine', reason: 'purged' }],
    );
  });
}

await test('a note with no words of this device has none in Trash', async (t) => {
  const d = await device(t);
  await d.feed('trash', true);
  assert.deepEqual(await d.store.waitingWords(...place), []);
  await d.feed('restored', false);
  assert.deepEqual(await d.store.waitingWords(...place), []);
});

await test('a save whose answer was lost waits for the server', async (t) => {
  const d = await device(t);
  const { input } = await d.save('Text mine');
  await d.store.markSending('me', input.mutationId, 'digest');
  await d.feed('trash', true);
  assert.equal((await d.store.pending(...place)).length, 1);
  assert.equal(await d.store.keepInTrash(...place, ['note'], false), true);
  await d.assertWaits('Text mine');
});

await test('a restore that the server refused goes back to Trash with its words', async (t) => {
  const d = await device(t);
  await d.type('Text mine');
  await d.feed('trash', true);
  await d.store.restoreFile(...note);
  await d.feed('trash-again', true);
  assert.equal((await d.store.pending(...place)).length, 1);
  assert.equal(await d.store.keepInTrash(...place, ['note'], false), true);
  await d.assertWaits('Text mine');
  await d.store.restoreFile(...note);
  const [entry] = await d.store.pending(...place);
  assert.equal(entry?.input.revisions[0]?.restoredFrom, 'trash-again');
});

await test('a note that this device reads as live leaves the list only when its deletion is not known here', async (t) => {
  const d = await device(t);
  await d.save('Text mine');
  assert.equal(await d.store.keepInTrash(...place, ['note'], false), false);
  assert.equal((await d.store.pending(...place)).length, 1);
  assert.equal(await d.store.keepInTrash(...place, ['note'], true), true);
  assert.deepEqual(await d.store.pending(...place), []);
  assert.deepEqual(await d.store.listAcceptedFiles(...place), []);
  assert.deepEqual(await d.store.waitingWords(...place), [
    { fileId: 'note', sendsAtStart: false },
  ]);

  await d.feed('restored', false);
  assert.equal((await d.store.readCachedNote(...note))?.text, 'Text mine');
  assert.deepEqual(await d.store.waitingWords(...place), [
    { fileId: 'note', sendsAtStart: true },
  ]);
});

await test('a restored note that a person opens before the feed arrives keeps the words', async (t) => {
  const d = await device(t);
  await d.save('Text mine');
  await d.store.keepInTrash(...place, ['note'], true);
  await d.type('Text mine more');
  await d.readFromServer('restored');
  assert.equal((await d.store.readCachedNote(...note))?.text, 'Text mine more');
  assert.deepEqual(await d.store.waitingWords(...place), [
    { fileId: 'note', sendsAtStart: true },
  ]);
});

await test('a restore of this device ends only the deletion that it names', async (t) => {
  const d = await device(t);
  await d.save('Text mine');
  await d.store.trashFiles(...place, ['note']);
  await d.store.restoreFile(...note);
  await d.feed('trash of another device', true);
  await d.store.keepInTrash(...place, ['note'], false);
  await d.assertWaits('Text mine');
});

await test('keys that arrive after the deletion wait too, and a draft does not hold the note in Trash', async (t) => {
  const d = await device(t);
  await d.save('Text mine');
  await d.feed('trash', true);
  await d.type('Text mine more');
  await d.store.saveDraft(d.draft('Text mine more'));
  await d.assertWaits('Text mine more');
  await d.feed('restored', false);
  const cached = await d.store.readCachedNote(...note);
  assert.equal(cached?.deleted, false);
  assert.equal(cached.text, 'Text mine more');
  assert.deepEqual(await d.store.waitingWords(...place), [
    { fileId: 'note', sendsAtStart: true },
  ]);
});

await test('a deletion and a restore in one part of the feed keep the words', async (t) => {
  const d = await device(t);
  await d.save('Text mine');
  const changes: LocalChange[] = [];
  d.store.subscribe((change) => changes.push(change));
  await d.feedAll([
    ['trash', true],
    ['restored', false],
  ]);
  assert.equal(changes.filter(({ restored }) => restored === true).length, 1);
  assert.equal((await d.store.readCachedNote(...note))?.text, 'Text mine');
  assert.deepEqual(await d.store.waitingWords(...place), [
    { fileId: 'note', sendsAtStart: true },
  ]);
});

/** The server took one save, and the note is where the server then has it. */
const answer = (
  { input }: QueueEntry,
  cursor: string,
  deleted: boolean,
  servedPath?: string,
): AcceptedChangeset => ({
  mutationId: input.mutationId,
  revisionIds: input.revisions.map(({ id }) => id),
  cursor,
  revisions: input.revisions.map(({ id, fileId, parents, path }) => ({
    revisionId: id,
    fileId,
    parents,
    path: servedPath ?? path,
    deleted,
    digest: '',
    size: 0,
    actorAccountId: 'me',
    serverTime: '2026-12-26T10:00:00.000Z',
    message: null,
    epoch: 1,
    acceptedState: null,
    merged: false,
  })),
  superseded: [],
});

const names = (entries: readonly QueueEntry[]) =>
  entries.flatMap(({ input }) => input.revisions.map(({ path }) => path));

await test('a new name still goes to the server when the note is in Trash', async (t) => {
  const d = await device(t);
  await d.save('Text a');
  await d.store.moveFiles(...place, [{ fileId: 'note', toPath: 'New.md' }]);
  await d.save('Text mine', 'New.md');
  await d.feed('trash', true);
  const [rename, ...others] = await d.store.pending(...place);
  assert.ok(rename);
  assert.deepEqual(others, []);
  assert.deepEqual(names([rename]), ['New.md']);
  assert.deepEqual(rename.input.revisions[0]?.parents, ['head']);
  const trashed = await d.store.readCachedNote(...note);
  assert.equal(trashed?.deleted, true);
  assert.equal(trashed.path, 'New.md');

  await d.store.acknowledge('me', [answer(rename, '9', true)]);
  await d.assertWaits('Text mine');
  await d.feed(rename.input.revisions[0]?.id ?? '', true, 'New.md');
  await d.assertWaits('Text mine');
  await d.feed('restored', false, 'New.md');
  const back = await d.store.readCachedNote(...note);
  assert.equal(back?.path, 'New.md');
  assert.equal(back.text, 'Text mine');
});

await test('a restore of this device goes after a new name that waits', async (t) => {
  const d = await device(t);
  await d.store.moveFiles(...place, [{ fileId: 'note', toPath: 'New.md' }]);
  await d.feed('trash', true);
  await d.store.restoreFile(...note);
  const revisions = (await d.store.pending(...place)).flatMap(
    ({ input }) => input.revisions,
  );
  assert.deepEqual(
    revisions.map(({ path }) => path),
    ['New.md', 'New.md'],
  );
  assert.equal(revisions[1]?.restoredFrom, revisions[0]?.id);
  assert.equal((await d.store.readCachedNote(...note))?.deleted, false);
});

for (const isAnswerFirst of [true, false])
  await test(`a new name that meets a restore elsewhere lets the words go, ${isAnswerFirst ? 'answer' : 'feed'} first`, async (t) => {
    const d = await device(t);
    await d.save('Text mine');
    await d.store.moveFiles(...place, [{ fileId: 'note', toPath: 'New.md' }]);
    await d.feed('trash', true);
    const changes: LocalChange[] = [];
    d.store.subscribe((change) => changes.push(change));
    const [rename] = await d.store.pending(...place);
    assert.ok(rename);
    if (isAnswerFirst)
      await d.store.acknowledge('me', [answer(rename, '9', false)]);
    else await d.feed('restored', false);
    assert.equal(changes.filter(({ restored }) => restored === true).length, 1);
    const back = await d.store.readCachedNote(...note);
    assert.equal(back?.deleted, false);
    assert.equal(back.path, 'New.md');
    assert.deepEqual(await d.store.waitingWords(...place), [
      { fileId: 'note', sendsAtStart: true },
    ]);
  });

for (const isAnswerFirst of [true, false])
  await test(`a draft written in Trash does not hide the note that another device restores, ${isAnswerFirst ? 'answer' : 'feed'} first`, async (t) => {
    const d = await device(t);
    const rename = await d.draftInTrash();
    if (!isAnswerFirst) await d.feed('restored', false);
    await d.store.acknowledge('me', [answer(rename, '9', false)]);
    const back = await d.store.readCachedNote(...note);
    assert.equal(back?.deleted, false);
    assert.equal(back.path, 'New.md');
    assert.equal(back.text, 'Text mine');
    const [listed] = await d.store.listLocalFiles(...place);
    assert.equal(listed?.deleted, false);
    assert.deepEqual(await d.store.waitingWords(...place), [
      { fileId: 'note', sendsAtStart: true },
    ]);
  });

await test('a note that an earlier version hid behind its draft comes back at the start', async (t) => {
  const d = await device(t);
  const rename = await d.draftInTrash();
  await d.store.acknowledge('me', [answer(rename, '9', false)]);
  await d.markDraft();
  const updated = await d.open();
  assert.equal((await updated.readCachedNote(...note))?.deleted, true);

  const changes: LocalChange[] = [];
  updated.subscribe((change) => changes.push(change));
  const cursor = await updated.readCursor(...place);
  assert.ok(cursor !== null);
  await updated.applyRemoteChanges(...place, [], cursor, cursor);
  const back = await updated.readCachedNote(...note);
  assert.equal(back?.deleted, false);
  assert.equal(back.text, 'Text mine');
  assert.equal(changes.filter(({ restored }) => restored === true).length, 1);
  assert.deepEqual(await updated.waitingWords(...place), [
    { fileId: 'note', sendsAtStart: true },
  ]);
});

await test('a damaged draft does not hold back the lost words of another note', async (t) => {
  const d = await device(t);
  await d.store.saveDraft(d.draft('Lost words'));
  await d.markDraft();
  await d.damageDraft();
  const updated = await d.open();
  const cursor = await updated.readCursor(...place);
  await updated.applyRemoteChanges(...place, [], '0', cursor);
  const kept = await updated.recover(...place);
  assert.deepEqual(
    kept.map(({ text }) => text),
    ['Lost words'],
  );
});

await test('the late answer to a deletion leaves no draft on the note that another device restored', async (t) => {
  const d = await device(t);
  await d.type('Text mine');
  const held = await d.store.readNoteDocument(...note);
  assert.ok(held);
  const documentVector = documentStateVector(held.bytes);
  await d.store.saveDraft(d.draft('Text mine', { documentVector }));
  const [deletion] = await d.store.trashFiles(...place, ['note']);
  assert.ok(deletion);
  await d.store.markSending('me', deletion.input.mutationId, 'digest');
  await d.bringBack('9');
  await d.store.acknowledge('me', [answer(deletion, '7', true)]);
  await d.feed('renamed', false, 'Other.md');
  const [listed] = await d.store.listLocalFiles(...place);
  assert.equal(listed?.path, 'Other.md');
  assert.equal(listed.deleted, false);
});

await test('a deletion that waits stays after a start, with the draft of an editor', async (t) => {
  const d = await device(t);
  await d.type('Text mine');
  const held = await d.store.readNoteDocument(...note);
  assert.ok(held);
  const documentVector = documentStateVector(held.bytes);
  await d.store.saveDraft(d.draft('Text mine', { documentVector }));
  await d.store.trashFiles(...place, ['note']);
  await d.store.saveDraft(d.draft('Text mine', { documentVector }));
  const updated = await d.open();
  const cursor = await updated.readCursor(...place);
  await updated.applyRemoteChanges(...place, [], '0', cursor);
  for (const store of [d.store, updated]) {
    assert.equal((await store.readCachedNote(...note))?.deleted, true);
    const [listed] = await store.listLocalFiles(...place);
    assert.equal(listed?.deleted, true);
  }
  assert.equal((await updated.pending(...place)).length, 1);
});

await test('a name that another device gave a note before Trash stays with a restore here', async (t) => {
  const d = await device(t);
  await d.save('Text mine');
  await d.feed('trash', true, 'Other.md');
  assert.equal((await d.store.readCachedNote(...note))?.path, 'Other.md');
  await d.store.restoreFile(...note);
  assert.deepEqual(names(await d.store.pending(...place)), ['Other.md']);
});

await test('a name that another device gave a note stays when the server refuses the save', async (t) => {
  const d = await device(t);
  const { input } = await d.save('Text mine');
  await d.store.markSending('me', input.mutationId, 'digest');
  await d.feed('trash', true, 'Other.md');
  await d.store.keepInTrash(...place, ['note'], false);
  await d.assertWaits('Text mine');
  await d.store.restoreFile(...note);
  assert.deepEqual(names(await d.store.pending(...place)), ['Other.md']);
});

await test('a deletion and a restore of this device keep the name that another device gave the note', async (t) => {
  const d = await device(t);
  await d.store.trashFiles(...place, ['note']);
  await d.store.restoreFile(...note);
  const [deletion] = await d.store.pending(...place);
  assert.ok(deletion);
  await d.store.acknowledge('me', [answer(deletion, '9', true, 'Other.md')]);
  // The server finds the older name at the head that the restore names, so it
  // reads no new name in it.
  const [restore] = await d.store.pending(...place);
  assert.deepEqual(names(restore ? [restore] : []), ['Plan.md']);
  assert.deepEqual(restore?.input.expectedHeads, { note: 'head' });
});

await test('a restore after the answer to a deletion takes the name that another device gave the note', async (t) => {
  const d = await device(t);
  await d.store.trashFiles(...place, ['note']);
  const [deletion] = await d.store.pending(...place);
  assert.ok(deletion);
  await d.store.acknowledge('me', [answer(deletion, '9', true, 'Other.md')]);
  await d.store.restoreFile(...note);
  assert.deepEqual(names(await d.store.pending(...place)), ['Other.md']);
});

await test('a name that another device gave a note in Trash stays after a second deletion here', async (t) => {
  const d = await device(t);
  await d.save('Text mine');
  const [deletion] = await d.store.trashFiles(...place, ['note']);
  assert.ok(deletion);
  for (const { input } of await d.store.pending(...place))
    if (input.mutationId !== deletion.input.mutationId)
      await d.store.discardQueueEntry('me', input.mutationId);
  await d.store.acknowledge('me', [answer(deletion, '9', true)]);
  await d.store.restoreFile(...note);
  await d.feed('trash', true, 'Other.md');
  await d.store.trashFiles(...place, ['note']);
  await d.store.keepInTrash(...place, ['note'], false);
  assert.deepEqual(await d.store.pending(...place), []);
  await d.store.restoreFile(...note);
  assert.deepEqual(names(await d.store.pending(...place)), ['Other.md']);
});

await test('the last of two new names of this device stays when another device moves the note to Trash', async (t) => {
  const d = await device(t);
  for (const toPath of ['Second.md', 'Third.md'])
    await d.store.moveFiles(...place, [{ fileId: 'note', toPath }]);
  await d.feed('trash', true, 'Other.md');
  assert.equal((await d.store.readCachedNote(...note))?.path, 'Third.md');
  await d.store.restoreFile(...note);
  assert.deepEqual(names(await d.store.pending(...place)), [
    'Second.md',
    'Third.md',
    'Third.md',
  ]);
});

for (const [name, answers] of [
  ['before the answer to its deletion', async () => {}],
  [
    'after the answer to its deletion',
    async (d, deletion) =>
      d.store.acknowledge('me', [answer(deletion, '9', true, 'New.md')]),
  ],
  [
    'after an answer with no version on this device',
    async (d, deletion) => {
      await d.dropVersions();
      await d.store.acknowledge('me', [answer(deletion, '9', true, 'New.md')]);
    },
  ],
] satisfies readonly [
  string,
  (
    d: Awaited<ReturnType<typeof device>>,
    deletion: QueueEntry,
  ) => Promise<void>,
][])
  for (const waits of [false, true])
    await test(`a note that came back ${waits ? 'here and elsewhere' : 'elsewhere'} with a new name keeps it in a restore ${name}`, async (t) => {
      const d = await device(t);
      if (waits) await d.save('Text mine');
      await d.feed('trash', true, 'Old.md');
      if (waits) {
        const [trashed] = await d.store.listAcceptedFiles(...place);
        assert.equal(trashed?.trashPath, 'Old.md');
        await d.store.restoreFile(...note);
      }
      await d.change('Text live', 'New.md');
      for (const { input } of await d.store.pending(...place))
        await d.store.discardQueueEntry('me', input.mutationId);
      const [file] = await d.store.listAcceptedFiles(...place);
      assert.equal(file?.trashPath, undefined);
      const [deletion] = await d.store.trashFiles(...place, ['note']);
      assert.ok(deletion);
      await answers(d, deletion);
      await d.store.restoreFile(...note);
      const [last] = names(await d.store.pending(...place)).toReversed();
      assert.equal(last, 'New.md');
    });

await test('a new name of this device stays when the feed brings an older deletion after it', async (t) => {
  const d = await device(t);
  const [rename] = await d.store.moveFiles(...place, [
    { fileId: 'note', toPath: 'New.md' },
  ]);
  assert.ok(rename);
  await d.store.acknowledge('me', [answer(rename, '9', true)]);
  await d.store.restoreFile(...note);
  await d.store.trashFiles(...place, ['note']);
  await d.feed('trash', true);
  await d.feed(rename.input.revisions[0]?.id ?? '', true, 'New.md');
  await d.store.restoreFile(...note);
  assert.deepEqual(names(await d.store.pending(...place)), [
    'New.md',
    'New.md',
    'New.md',
  ]);
});

for (const isDeleted of [true, false])
  await test(`a name that another device gave a note ${isDeleted ? 'before Trash ' : ''}stays when the answer to an earlier name comes late`, async (t) => {
    const d = await device(t);
    await d.store.moveFiles(...place, [{ fileId: 'note', toPath: 'New.md' }]);
    const [rename] = await d.store.pending(...place);
    assert.ok(rename);
    await d.store.markSending('me', rename.input.mutationId, 'digest');
    await d.store.saveDraft(d.draft('Text mine', { path: 'New.md' }));
    await d.feed('elsewhere', isDeleted, 'Other.md');
    await d.store.acknowledge('me', [answer(rename, '1', false)]);
    if (isDeleted) await d.store.restoreFile(...note);
    assert.equal((await d.store.readCachedNote(...note))?.path, 'Other.md');
  });

await test('a refused save after an earlier name keeps the name that another device gave the note', async (t) => {
  const d = await device(t);
  await d.store.moveFiles(...place, [{ fileId: 'note', toPath: 'New.md' }]);
  const [rename] = await d.store.pending(...place);
  assert.ok(rename);
  await d.store.markSending('me', rename.input.mutationId, 'digest');
  await d.save('Text mine', 'New.md');
  await d.feed('trash', true, 'Other.md');
  await d.store.acknowledge('me', [answer(rename, '1', false)]);
  await d.store.keepInTrash(...place, ['note'], false);
  await d.assertWaits('Text mine');
  await d.store.restoreFile(...note);
  assert.deepEqual(names(await d.store.pending(...place)), ['Other.md']);
});

await test('a restore with the newer name states no new name when the answer to its deletion comes late', async (t) => {
  const d = await device(t);
  await d.store.trashFiles(...place, ['note']);
  const [deletion] = await d.store.pending(...place);
  const id = deletion?.input.revisions[0]?.id;
  assert.ok(deletion && id);
  await d.store.markSending('me', deletion.input.mutationId, 'digest');
  await d.feed(id, true, 'Other.md');
  await d.store.restoreFile(...note);
  await d.store.acknowledge('me', [answer(deletion, '1', true, 'Other.md')]);
  const [restore] = await d.store.pending(...place);
  assert.deepEqual(names(restore ? [restore] : []), ['Other.md']);
  assert.deepEqual(restore?.input.expectedHeads, { note: id });
});

for (const isDeletion of [true, false])
  await test(`a full download with no note takes it off the list when the answer to ${isDeletion ? 'its deletion' : 'a save'} comes late`, async (t) => {
    const d = await device(t);
    if (isDeletion) await d.store.trashFiles(...place, ['note']);
    else await d.save('Text mine');
    const [entry] = await d.store.pending(...place);
    assert.ok(entry);
    await d.store.markSending('me', entry.input.mutationId, 'digest');
    await d.leaveOut('9');
    assert.equal((await d.store.listAcceptedFiles(...place)).length, 1);
    await d.store.acknowledge('me', [answer(entry, '7', isDeletion)]);
    assert.deepEqual(await d.store.listAcceptedFiles(...place), []);
    assert.deepEqual(await d.store.waitingWords(...place), []);
    await d.feed('restored', false);
    assert.equal((await d.store.readCachedNote(...note))?.deleted, false);
  });

await test('a full download with no note takes a new note off the list when the answer to its first save comes late', async (t) => {
  const d = await device(t);
  const checkpoint = await d.store.checkpoint(
    d.draft('New text', {
      fileId: 'new',
      workingCopyId: 'new copy',
      baseRevisionId: null,
      path: 'New.md',
    }),
    null,
    'text',
  );
  assert.ok(checkpoint);
  await d.store.markSending('me', checkpoint.input.mutationId, 'digest');
  await d.leaveOut('9');
  const listed = async () =>
    (await d.store.listAcceptedFiles(...place)).map(({ fileId }) => fileId);
  assert.deepEqual(await listed(), ['new']);
  await d.store.acknowledge('me', [answer(checkpoint, '7', false)]);
  assert.deepEqual(await listed(), []);
});

await test('a note leaves the list when this device cannot know the deletion that a restore meets', async (t) => {
  const d = await device(t);
  await d.save('Text mine');
  await d.feed('trash', true);
  await d.store.restoreFile(...note);
  assert.equal(await d.store.keepInTrash(...place, ['note'], false), true);
  assert.deepEqual(await d.store.pending(...place), []);
  assert.deepEqual(await d.store.listAcceptedFiles(...place), []);
  assert.deepEqual(await d.store.waitingWords(...place), [
    { fileId: 'note', sendsAtStart: false },
  ]);
  await assert.rejects(
    d.store.restoreFile(...note),
    (failure) => isLocalStorageError(failure) && failure.kind === 'stale',
  );
  await d.feed('restored', false);
  assert.equal((await d.store.readCachedNote(...note))?.text, 'Text mine');
  assert.deepEqual(await d.store.waitingWords(...place), [
    { fileId: 'note', sendsAtStart: true },
  ]);
});

for (const [name, isKnown] of [
  ['a deletion', true],
  ['a deletion that this device cannot know', false],
] as const)
  await test(`${name} keeps the words that did not reach the document`, async (t) => {
    const d = await device(t);
    await d.type('Text mine');
    await d.feed('trash', true);
    await d.store.restoreFile(...note);
    await d.store.saveDraft(d.draft('Text mine and more'));
    if (isKnown) await d.feed('trash-again', true);
    await d.store.keepInTrash(...place, ['note'], false);
    assert.deepEqual(
      (await d.store.recover(...place)).map(({ text }) => text),
      ['Text mine and more'],
    );
    assert.deepEqual(await d.store.pending(...place), []);
    const document = await d.store.readNoteDocument(...note);
    assert.equal(document && readDocumentText(document.bytes), 'Text mine');
  });

await test('a late answer that puts the note in Trash keeps the words that did not reach the document', async (t) => {
  const d = await device(t);
  await d.store.moveFiles(...place, [{ fileId: 'note', toPath: 'New.md' }]);
  const [rename] = await d.store.pending(...place);
  assert.ok(rename);
  await d.store.markSending('me', rename.input.mutationId, 'digest');
  await d.store.saveDraft(d.draft('Text mine', { path: 'New.md' }));
  await d.feed('trash', true, 'New.md');
  await d.store.acknowledge('me', [answer(rename, '1', false)]);
  assert.deepEqual(
    (await d.store.recover(...place)).map(({ text }) => text),
    ['Text mine'],
  );
  assert.equal(await d.store.readDraft(...place, 'copy'), null);
});

await test('words that did not reach the document take the name that the server gave their note', async (t) => {
  const d = await device(t);
  const { input } = await d.save('Text mine');
  await d.store.saveDraft(d.draft('Text mine and more'));
  await d.store.markSending('me', input.mutationId, 'digest');
  await d.feed('trash', true, 'Other.md');
  await d.feed('restored', false, 'Other.md');
  await d.feed(input.revisions[0]?.id ?? '', false, 'Other.md');
  const [entry] = await d.store.pending(...place);
  assert.ok(entry);
  await d.store.acknowledge('me', [answer(entry, '1', false, 'Other.md')]);
  const cached = await d.store.readCachedNote(...note);
  assert.equal(cached?.text, 'Text mine and more');
  assert.equal(cached.path, 'Other.md');
});

await test('a late answer to a deletion does not hold the note on the list after a later deletion elsewhere', async (t) => {
  const d = await device(t);
  await d.store.trashFiles(...place, ['note']);
  const [deletion] = await d.store.pending(...place);
  const id = deletion?.input.revisions[0]?.id;
  assert.ok(deletion && id);
  await d.store.markSending('me', deletion.input.mutationId, 'digest');
  await d.feed(id, true);
  await d.feed('restored', false);
  await d.type('Text mine');
  await d.store.saveDraft(d.draft('Text mine'));
  await d.feed('trash-again', true);
  await d.store.acknowledge('me', [answer(deletion, '1', true)]);
  const [file] = await d.store.listAcceptedFiles(...place);
  assert.equal(file?.deleted, true);
  await d.assertWaits('Text mine');
});

await test('a new name keeps the words that did not reach the document after a change elsewhere', async (t) => {
  const d = await device(t);
  await d.store.saveDraft(d.draft('Text mine'));
  await d.feed('renamed', false, 'Other.md');
  await d.store.moveFiles(...place, [{ fileId: 'note', toPath: 'New.md' }]);
  const [rename] = await d.store.pending(...place);
  assert.ok(rename);
  await d.store.acknowledge('me', [answer(rename, '9', false)]);
  await d.feed(rename.input.revisions[0]?.id ?? '', false, 'New.md');
  const kept = await d.store.readDraft(...place, 'copy');
  assert.equal(kept?.text, 'Text mine');
});

await test('words that the person gave up stay when the note comes back from Trash', async (t) => {
  const d = await device(t);
  const { input } = await d.save('Text mine');
  await d.store.saveDraft(d.draft('Text mine'));
  await d.store.markConflict('me', input.mutationId, { errorCode: 'quota' });
  await d.store.discardQueueEntry('me', input.mutationId, 'drop');
  await d.feed('trash', true);
  await d.feed('restored', false);
  assert.deepEqual(await d.store.waitingWords(...place), [
    { fileId: 'note', sendsAtStart: false },
  ]);
});

await test('a note that an earlier version left in the list goes to Trash with its words', async (t) => {
  const d = await device(t);
  await d.type('Text mine');
  await d.feed('trash', true);
  await d.asEarlier({ deleted: false });
  const updated = await d.open();
  assert.equal((await updated.readCachedNote(...note))?.deleted, false);

  const changes: LocalChange[] = [];
  updated.subscribe((change) => changes.push(change));
  const cursor = await updated.readCursor(...place);
  assert.ok(cursor !== null);
  await updated.applyRemoteChanges(...place, [], cursor, cursor);
  await d.assertWaits('Text mine', updated);
  assert.ok(changes.some(({ kind }) => kind === 'file'));
  await updated.restoreFile(...note);
  const [entry] = await updated.pending(...place);
  assert.equal(entry?.input.revisions[0]?.restoredFrom, 'trash');
});

await test('a restore that waits keeps the note in the list', async (t) => {
  const d = await device(t);
  await d.type('Text mine');
  await d.feed('trash', true);
  await d.store.restoreFile(...note);
  await d.feedAll([]);
  assert.equal((await d.store.readCachedNote(...note))?.deleted, false);
  assert.equal((await d.store.pending(...place)).length, 1);
});

await test('the late answer to a deletion takes a note off the list that an earlier version downloaded without it', async (t) => {
  const d = await device(t);
  await d.store.trashFiles(...place, ['note']);
  const [deletion] = await d.store.pending(...place);
  assert.ok(deletion);
  await d.leaveOut('5');
  await d.asEarlier({ isLeftOut: false });
  await d.store.acknowledge('me', [answer(deletion, '4', true)]);
  assert.deepEqual(await d.store.listAcceptedFiles(...place), []);
});

await test('a save in Needs attention does not hold a note of Trash in the list', async (t) => {
  const d = await device(t);
  const { input } = await d.save('Text a');
  await d.store.markConflict('me', input.mutationId, {
    errorCode: 'in_trash',
    recovery: [
      {
        fileId: 'note',
        path: 'Plan.md',
        text: 'Text a',
        reason: 'save_refused',
        code: 'in_trash',
        noteRefusal: null,
        mutationId: input.mutationId,
      },
    ],
  });
  await d.save('Text a b');
  await d.leaveOut('5');
  await d.store.keepInTrash(...place, ['note'], true);
  assert.deepEqual(await d.store.listAcceptedFiles(...place), []);
  assert.deepEqual(await d.store.pending(...place), []);
  assert.deepEqual(
    (await d.store.recover(...place)).map(({ text }) => text),
    ['Text a'],
  );
  await d.feed('restored', false);
  assert.equal((await d.store.readCachedNote(...note))?.text, 'Text a b');
});

for (const [name, follow] of [
  [
    'the answer and then the feed',
    async (d, rename, id) => {
      await d.store.acknowledge('me', [answer(rename, '9', false)]);
      await d.feed(id, false, 'New.md');
    },
  ],
  [
    'the feed and then the answer',
    async (d, rename, id) => {
      await d.store.markSending('me', rename.input.mutationId, 'digest');
      await d.feed(id, false, 'New.md');
      await d.store.acknowledge('me', [answer(rename, '1', false)]);
    },
  ],
] satisfies readonly [
  string,
  (
    d: Awaited<ReturnType<typeof device>>,
    rename: QueueEntry,
    id: string,
  ) => Promise<void>,
][])
  await test(`a new name of an earlier version keeps the words of a draft: ${name}`, async (t) => {
    const d = await device(t);
    const rename = await d.renameEarlier('Text mine');
    await follow(d, rename, rename.input.revisions[0]?.id ?? '');
    assert.equal((await d.store.readCachedNote(...note))?.text, 'Text mine');
    const draft = await d.store.readDraft(...place, 'copy');
    assert.equal(draft?.text, 'Text mine');
  });

await test('a new name of an earlier version keeps the words of a draft in Trash', async (t) => {
  const d = await device(t);
  const rename = await d.renameEarlier('Text mine');
  await d.feed('trash', true);
  await d.store.acknowledge('me', [answer(rename, '9', true)]);
  assert.equal((await d.store.readCachedNote(...note))?.deleted, true);
  assert.deepEqual(
    (await d.store.recover(...place)).map(({ text }) => text),
    ['Text mine'],
  );
});

await test('two new names of an earlier version keep the words of a draft', async (t) => {
  for (const isTrashed of [false, true]) {
    const d = await device(t);
    const first = await d.renameEarlier('Text mine');
    const second = await d.renameEarlier('Text mine', 'Newer.md');
    if (isTrashed) await d.feed('trash', true);
    await d.store.acknowledge('me', [
      answer(first, '8', isTrashed),
      answer(second, '9', isTrashed),
    ]);
    if (isTrashed) {
      const copies = await d.store.recover(...place);
      assert.deepEqual(
        copies.map(({ text }) => text),
        ['Text mine'],
      );
    } else {
      await d.feed(second.input.revisions[0]?.id ?? '', false, 'Newer.md');
      const opened = await d.store.readCachedNote(...note);
      assert.equal(opened?.text, 'Text mine');
    }
  }
});

await test('a new name of an earlier version keeps no draft that the note holds', async (t) => {
  const d = await device(t);
  await d.type('Text mine');
  const rename = await d.renameEarlier('Text mine');
  await d.change('Text mine and more', 'Plan.md');
  await d.store.acknowledge('me', [answer(rename, '1', false)]);
  assert.equal(await d.store.readDraft(...place, 'copy'), null);
  const opened = await d.store.readCachedNote(...note);
  assert.equal(opened?.stale, false);
  assert.equal(opened.text, 'Text mine and more');
});

await test(
  'two versions that name each other do not stop the feed',
  { timeout: 10_000 },
  async (t) => {
    const d = await device(t);
    const first = await d.renameEarlier('Text mine');
    const second = await d.renameEarlier('Text mine', 'Newer.md');
    const [firstId, secondId] = [first, second].map(
      ({ input }) => input.revisions[0]?.id ?? '',
    );
    await d.nameParent(firstId ?? '', secondId ?? '');
    await d.feed('trash', true);
    assert.equal((await d.store.readCachedNote(...note))?.deleted, true);
  },
);

for (const isRenamed of [false, true])
  await test(`a draft with nothing new goes when another device changes the note${isRenamed ? ' and this one names it' : ''}`, async (t) => {
    const d = await device(t);
    const save = await d.save('Text one');
    await d.store.saveDraft(d.draft('Text one two'));
    await d.store.saveDraft(d.draft('Text one'));
    const [rename] = isRenamed
      ? await d.store.moveFiles(...place, [
          { fileId: 'note', toPath: 'New.md' },
        ])
      : [];
    await d.change('Text live', rename ? 'New.md' : 'Plan.md');
    await d.store.acknowledge('me', [answer(save, '1', false)]);
    if (rename) await d.store.acknowledge('me', [answer(rename, '1', false)]);
    assert.equal(await d.store.readDraft(...place, 'copy'), null);
    const opened = await d.store.readCachedNote(...note);
    assert.equal(opened?.stale, false);
    assert.equal(opened.text, 'Text live');
  });

await test('the first draft of a note made with text goes when another device changes the note', async (t) => {
  const d = await device(t);
  await d.store.forgetPurgedFiles(...place, ['note']);
  await createNote(d.store, d.draft('Text one', { baseRevisionId: null }));
  const [made] = await d.store.pending(...place);
  assert.ok(made);
  await d.store.acknowledge('me', [answer(made, '1', false)]);
  await d.asEarlierDraft();
  await d.change('Text live', 'Plan.md');
  await d.change('Text again', 'Plan.md');
  const opened = await d.store.readCachedNote(...note);
  assert.equal(opened?.stale, false);
  assert.equal(opened.text, 'Text again');
});

await test('a read of the feed does not fail when the look for notes of Trash fails', async (t) => {
  const d = await device(t);
  await d.type('Text mine');
  await d.feed('trash', true);
  await d.asEarlier({ deleted: false });
  const updated = await d.open();
  const cursor = await updated.readCursor(...place);
  assert.ok(cursor !== null);
  const failing = t.mock.method(IDBObjectStore.prototype, 'openCursor', () => {
    throw new Error('No read.');
  });
  assert.ok(await updated.applyRemoteChanges(...place, [], cursor, cursor));
  assert.equal((await updated.readCachedNote(...note))?.deleted, false);
  assert.ok(failing.mock.callCount() > 0);
  failing.mock.restore();
  assert.ok(await updated.applyRemoteChanges(...place, [], cursor, cursor));
  await d.assertWaits('Text mine', updated);
});

await test('a note stays in the list when a server that was restored gives its cursors again', async (t) => {
  const d = await device(t);
  const from = await d.store.readCursor(...place);
  assert.ok(await d.store.applyRemoteChanges(...place, [], '100', from));
  const save = await d.save('Text mine');
  await d.store.acknowledge('me', [answer(save, '61', false)]);
  const cached = await d.store.readCachedNote(...note);
  assert.equal(cached?.deleted, false);
  assert.equal(cached.text, 'Text mine');
  const [file] = await d.store.listAcceptedFiles(...place);
  assert.equal(file?.deleted, false);
});

await test('a new note that was never sent stays in the list at the start', async (t) => {
  const d = await device(t);
  const draft = d.draft('Text new', {
    fileId: 'new',
    workingCopyId: 'new',
    baseRevisionId: null,
    path: 'New.md',
  });
  await d.store.checkpoint(draft, null, 'text');
  const started = await d.open();
  const cursor = await started.readCursor(...place);
  await started.applyRemoteChanges(...place, [], cursor ?? '1', cursor);
  const cached = await started.readCachedNote(...place, 'new');
  assert.equal(cached?.deleted, false);
  assert.equal((await started.pending(...place)).length, 1);
});

await test('a page with changes does not look for notes of Trash', async (t) => {
  const d = await device(t);
  await d.feed('trash', true);
  await d.asEarlier({ deleted: false });
  const updated = await d.open();
  const isListed = async () =>
    (await updated.listAcceptedFiles(...place)).some(
      ({ fileId, deleted }) => fileId === 'note' && !deleted,
    );
  const purge = { file: null, purgedFileId: 'other' };
  await updated.applyRemoteChanges(...place, [purge], '2', '1');
  assert.equal(await isListed(), true);
  await updated.applyRemoteChanges(...place, [], '2', '2');
  assert.equal(await isListed(), false);
});

await test('a read of the feed fails when the look for notes of Trash has another fault', async (t) => {
  const d = await device(t);
  await d.feed('trash', true);
  await d.asEarlier({ deleted: false });
  const updated = await d.open();
  updated.subscribe(({ kind }) => {
    if (kind === 'file') throw new TypeError('A fault of the code.');
  });
  await assert.rejects(
    updated.applyRemoteChanges(...place, [], '1', '1'),
    TypeError,
  );
});

/** The deletion of a note whose newest words the browser did not store. */
async function deletedWithLostWords(
  d: Awaited<ReturnType<typeof device>>,
  ...drafts: readonly Draft[]
): Promise<QueueEntry> {
  for (const draft of drafts.length > 0 ? drafts : [d.draft('Text mine')])
    await d.store.saveDraft(draft);
  const [deletion] = await d.store.trashFiles(...place, ['note']);
  assert.ok(deletion);
  return deletion;
}

const entriesOf = async (store: LocalStore) =>
  (await store.recover(...place)).map(({ text, reason, code, path }) => ({
    text,
    reason,
    code,
    path,
  }));

const inTrash = (text: string) => ({
  text,
  reason: 'save_refused',
  code: 'in_trash',
  path: 'Plan.md',
});

const draftsLeft = async (store: LocalStore, ...copies: string[]) => {
  const drafts = await Promise.all(
    copies.map((copy) => store.readDraft(...place, copy)),
  );
  return drafts.filter((draft) => draft !== null).map(({ text }) => text);
};

/** The browser refuses each copy for Needs attention until `restore`. */
const refuseCopies = (t: TestContext) => {
  // eslint-disable-next-line @typescript-eslint/unbound-method -- the call below gives it its store.
  const put = IDBObjectStore.prototype.put;
  return t.mock.method(
    IDBObjectStore.prototype,
    'put',
    function (this: IDBObjectStore, ...row: Parameters<typeof put>) {
      if (this.name === 'recovery')
        throw new DOMException('The device is full.', 'QuotaExceededError');
      return put.apply(this, row);
    },
  ).mock;
};

await test('words that no document took go to Needs attention when the server takes the deletion', async (t) => {
  const d = await device(t);
  const changes: LocalChange[] = [];
  const deletion = await deletedWithLostWords(d);
  assert.deepEqual(await entriesOf(d.store), []);
  d.store.subscribe((change) => changes.push(change));
  await d.store.acknowledge('me', [answer(deletion, '1', true)]);
  assert.deepEqual(await entriesOf(d.store), [inTrash('Text mine')]);
  assert.deepEqual(await draftsLeft(d.store, 'copy'), []);
  assert.ok(changes.some(({ kind }) => kind === 'conflict'));
  await d.feed(deletion.input.revisions[0]?.id ?? '', true);
  await d.feed('restored', false);
  const cached = await d.store.readCachedNote(...note);
  assert.equal(cached?.text, 'Text');
  assert.equal(cached.stale, false);
  assert.equal((await entriesOf(d.store)).length, 1);
});

await test('the words of two tabs go to Needs attention one time each', async (t) => {
  const d = await device(t);
  const deletion = await deletedWithLostWords(
    d,
    d.draft('Text mine'),
    d.draft('Text mine', { workingCopyId: 'tab' }),
    d.draft('Text other', { workingCopyId: 'third' }),
  );
  await d.store.acknowledge('me', [answer(deletion, '1', true)]);
  const [entry, ...others] = await entriesOf(d.store);
  assert.deepEqual(others, []);
  assert.deepEqual(entry?.text.split('\n\n---\n\n').toSorted(), [
    'Text mine',
    'Text other',
  ]);
  assert.deepEqual(await draftsLeft(d.store, 'copy', 'tab', 'third'), []);
});

for (const [name, prepare] of [
  ['the text of the document', (d) => d.store.saveDraft(d.draft('Text'))],
  ['no text', (d) => d.store.saveDraft(d.draft(' '))],
  [
    'the text of an older version',
    async (d) => {
      await d.save('Other words');
      await d.save('Text');
      await d.store.saveDraft(d.draft('Other words'));
    },
  ],
] satisfies readonly [
  string,
  (d: Awaited<ReturnType<typeof device>>) => Promise<unknown>,
][])
  await test(`a deleted draft with ${name} makes no entry`, async (t) => {
    const d = await device(t);
    await prepare(d);
    await d.store.trashFiles(...place, ['note']);
    const entries = await d.store.pending(...place);
    await d.store.acknowledge(
      'me',
      entries.map((entry, index) =>
        answer(entry, String(index + 1), index === entries.length - 1),
      ),
    );
    assert.deepEqual(await d.store.pending(...place), []);
    assert.deepEqual(await entriesOf(d.store), []);
    assert.deepEqual(await draftsLeft(d.store, 'copy'), []);
  });

for (const again of ['the next answer', 'the next start'] as const)
  await test(`a full browser keeps the words of a deletion until ${again}`, async (t) => {
    const d = await device(t);
    const deletion = await deletedWithLostWords(d);
    await d.store.checkpoint(
      d.draft('Other', {
        fileId: 'other',
        workingCopyId: 'other',
        baseRevisionId: null,
        path: 'Other.md',
      }),
      null,
      'text',
    );
    const refused = refuseCopies(t);
    await d.store.acknowledge('me', [answer(deletion, '1', true)]);
    assert.ok(refused.callCount() > 0);
    const [other, ...waiting] = await d.store.pending(...place);
    assert.ok(other);
    assert.deepEqual(waiting, []);
    assert.equal(other.input.revisions[0]?.fileId, 'other');
    assert.deepEqual(await entriesOf(d.store), []);
    assert.deepEqual(await draftsLeft(d.store, 'copy'), ['Text mine']);
    await d.feed(deletion.input.revisions[0]?.id ?? '', true);
    assert.deepEqual(await draftsLeft(d.store, 'copy'), ['Text mine']);

    const store = again === 'the next start' ? await d.open() : d.store;
    const tryAgain = async (): Promise<void> => {
      if (again === 'the next answer')
        return store.acknowledge('me', [answer(other, '2', false)]);
      const cursor = await store.readCursor(...place);
      assert.ok(
        await store.applyRemoteChanges(...place, [], cursor ?? '1', cursor),
      );
    };
    if (again === 'the next start') {
      await tryAgain();
      assert.deepEqual(await entriesOf(store), []);
      assert.deepEqual(await draftsLeft(store, 'copy'), ['Text mine']);
    }
    refused.restore();
    await tryAgain();
    assert.deepEqual(await entriesOf(store), [inTrash('Text mine')]);
    assert.deepEqual(await draftsLeft(store, 'copy'), []);
    await tryAgain();
    const started = await d.open();
    const cursor = await started.readCursor(...place);
    await started.applyRemoteChanges(...place, [], cursor ?? '1', cursor);
    assert.equal((await entriesOf(started)).length, 1);
  });

await test('a draft that waits for space does not hide a note that another device restores', async (t) => {
  const d = await device(t);
  const deletion = await deletedWithLostWords(d);
  const refused = refuseCopies(t);
  await d.store.acknowledge('me', [answer(deletion, '1', true, 'Other.md')]);
  await d.feed(deletion.input.revisions[0]?.id ?? '', true, 'Other.md');
  await d.feed('restored', false, 'New.md');
  const cached = await d.store.readCachedNote(...note);
  assert.equal(cached?.deleted, false);
  assert.equal(cached.text, 'Text');
  assert.equal(cached.path, 'New.md');
  refused.restore();
  const started = await d.open();
  const cursor = await started.readCursor(...place);
  await started.applyRemoteChanges(...place, [], cursor ?? '1', cursor);
  assert.deepEqual(await entriesOf(started), [
    { text: 'Text mine', reason: 'stale_draft', code: null, path: 'New.md' },
  ]);
  assert.equal((await started.readCachedNote(...note))?.text, 'Text');
});

await test('a restore before the answer brings the words back and makes no entry', async (t) => {
  const d = await device(t);
  const deletion = await deletedWithLostWords(d);
  await d.store.restoreFile(...note);
  await d.store.acknowledge('me', [answer(deletion, '1', true)]);
  const cached = await d.store.readCachedNote(...note);
  assert.equal(cached?.deleted, false);
  assert.equal(cached.text, 'Text mine');
  assert.deepEqual(await entriesOf(d.store), []);
});

await test('the feed before the answer makes one entry', async (t) => {
  const d = await device(t);
  const deletion = await deletedWithLostWords(d);
  await d.store.markSending('me', deletion.input.mutationId, 'digest');
  await d.feed(deletion.input.revisions[0]?.id ?? '', true);
  await d.feedAll([]);
  assert.deepEqual(await entriesOf(d.store), []);
  assert.deepEqual(await draftsLeft(d.store, 'copy'), ['Text mine']);
  await d.store.acknowledge('me', [answer(deletion, '1', true)]);
  assert.deepEqual(await entriesOf(d.store), [inTrash('Text mine')]);
  assert.deepEqual(await draftsLeft(d.store, 'copy'), []);
});

await test('a full download before the answer keeps the words one time', async (t) => {
  const d = await device(t);
  const deletion = await deletedWithLostWords(d);
  await d.leaveOut('5');
  await d.store.acknowledge('me', [answer(deletion, '4', true)]);
  assert.deepEqual(
    (await entriesOf(d.store)).map(({ text }) => text),
    ['Text mine'],
  );
  assert.deepEqual(await draftsLeft(d.store, 'copy'), []);
});

await test('a refused deletion gives the draft back to the live note', async (t) => {
  const d = await device(t);
  const { input } = await deletedWithLostWords(d);
  await d.store.discardQueueEntry('me', input.mutationId);
  const cached = await d.store.readCachedNote(...note);
  assert.equal(cached?.deleted, false);
  assert.equal(cached.text, 'Text mine');
  assert.equal(cached.stale, false);
  assert.deepEqual(await entriesOf(d.store), []);
});

await test('a refused deletion of a note that changed asks which version stays', async (t) => {
  const d = await device(t);
  const { input } = await deletedWithLostWords(d);
  await d.change('Text elsewhere', 'Plan.md');
  await d.store.discardQueueEntry('me', input.mutationId);
  const cached = await d.store.readCachedNote(...note);
  assert.equal(cached?.deleted, false);
  assert.equal(cached.stale, true);
  assert.equal(cached.draftText, 'Text mine');
  assert.equal(cached.acceptedText, 'Text elsewhere');
});

for (const isChoice of [true, false])
  await test(`a permanent deletion ${isChoice ? 'of the person makes no' : 'elsewhere makes one'} entry for words that wait`, async (t) => {
    const d = await device(t);
    const deletion = await deletedWithLostWords(d);
    const refused = refuseCopies(t);
    await d.store.acknowledge('me', [answer(deletion, '1', true)]);
    await d.feed(deletion.input.revisions[0]?.id ?? '', true);
    refused.restore();
    if (isChoice)
      assert.deepEqual(await d.store.setDeletedHere(...place, ['note'], true), [
        'note',
      ]);
    await d.store.forgetPurgedFiles(...place, ['note']);
    const started = await d.open();
    for (const store of [d.store, started]) {
      const cursor = await store.readCursor(...place);
      await store.applyRemoteChanges(...place, [], cursor ?? '1', cursor);
    }
    assert.deepEqual(
      (await entriesOf(started)).map(({ text, reason }) => [text, reason]),
      isChoice ? [] : [['Text mine', 'purged']],
    );
    assert.deepEqual(await draftsLeft(started, 'copy'), []);
  });

await test('a late write of another tab makes no second entry', async (t) => {
  const d = await device(t);
  const deletion = await deletedWithLostWords(d);
  await d.store.acknowledge('me', [answer(deletion, '1', true)]);
  await d.store.saveDraft(d.draft('Text mine', { workingCopyId: 'tab' }));
  const started = await d.open();
  const cursor = await started.readCursor(...place);
  await started.applyRemoteChanges(...place, [], cursor ?? '1', cursor);
  assert.deepEqual(await entriesOf(started), [inTrash('Text mine')]);
  assert.deepEqual(await draftsLeft(started, 'tab'), []);
});

/** Reads a page of the feed with no change, as each rest of the sync does. */
const readOn = async (store: LocalStore): Promise<void> => {
  const cursor = await store.readCursor(...place);
  assert.ok(
    await store.applyRemoteChanges(...place, [], cursor ?? '1', cursor),
  );
};

const staleDraft = (path: string) => ({
  text: 'Text mine',
  reason: 'stale_draft',
  code: null,
  path,
});

/** A note that another device restored while its lost words wait for space. */
async function restoredWithLostWords(t: TestContext) {
  const d = await device(t);
  const deletion = await deletedWithLostWords(d);
  const refused = refuseCopies(t);
  await d.store.acknowledge('me', [answer(deletion, '1', true)]);
  await d.feed(deletion.input.revisions[0]?.id ?? '', true);
  return { ...d, refused };
}

await test('lost words go to Needs attention when another device restores the note', async (t) => {
  const { store, feed, refused } = await restoredWithLostWords(t);
  refused.restore();
  await feed('restored', false);
  assert.deepEqual(await entriesOf(store), [staleDraft('Plan.md')]);
  assert.deepEqual(await draftsLeft(store, 'copy'), []);
});

for (const isStart of [false, true])
  await test(`a new name does not hide lost words that wait${isStart ? ', also after a start' : ''}`, async (t) => {
    const d = await restoredWithLostWords(t);
    await d.feed('restored', false);
    const store = isStart ? await d.open() : d.store;
    const [rename] = await store.moveFiles(...place, [
      { fileId: 'note', toPath: 'New.md' },
    ]);
    assert.ok(rename);
    const assertLive = async (): Promise<void> => {
      const cached = await store.readCachedNote(...note);
      assert.equal(cached?.deleted, false);
      assert.equal(cached.stale, false);
      assert.equal(cached.text, 'Text');
      assert.equal(cached.path, 'New.md');
      const [listed] = await store.listLocalFiles(...place);
      assert.equal(listed?.deleted, false);
      assert.equal(listed.path, 'New.md');
    };
    await assertLive();
    await readOn(store);
    assert.deepEqual(await draftsLeft(store, 'copy'), ['Text mine']);
    d.refused.restore();
    await store.acknowledge('me', [answer(rename, '9', false, 'New.md')]);
    await assertLive();
    assert.deepEqual(await entriesOf(store), [staleDraft('New.md')]);
    assert.deepEqual(await draftsLeft(store, 'copy'), []);
  });

await test('lost words that wait do not hide the words of a live draft', async (t) => {
  const d = await restoredWithLostWords(t);
  await d.feed('restored', false);
  await d.store.saveDraft(
    d.draft('Text new', { workingCopyId: 'tab', baseRevisionId: 'restored' }),
  );
  await d.saveLast('copy');
  const cached = await d.store.readCachedNote(...note);
  assert.equal(cached?.text, 'Text new');
  assert.equal(cached.deleted, false);
});

await test('the next read of the feed tries a refused copy again', async (t) => {
  const { store, refused } = await restoredWithLostWords(t);
  await readOn(store);
  assert.deepEqual(await entriesOf(store), []);
  refused.restore();
  await readOn(store);
  assert.deepEqual(await entriesOf(store), [inTrash('Text mine')]);
});

await test('a copy that is too large does not hold back the words of another note', async (t) => {
  const d = await device(t);
  const small = { fileId: 'other', workingCopyId: 'other', path: 'Other.md' };
  await d.store.checkpoint(
    d.draft('Other', { ...small, baseRevisionId: null }),
    null,
    'text',
  );
  const [first] = await d.store.pending(...place);
  assert.ok(first);
  await d.store.acknowledge('me', [answer(first, '1', false, 'Other.md')]);
  await d.store.saveDraft(d.draft('A long text'.repeat(9)));
  await d.store.saveDraft(d.draft('Other mine', small));
  await d.store.trashFiles(...place, ['note', 'other']);
  // eslint-disable-next-line @typescript-eslint/unbound-method -- the call below gives it its store.
  const put = IDBObjectStore.prototype.put;
  t.mock.method(
    IDBObjectStore.prototype,
    'put',
    function (this: IDBObjectStore, ...row: Parameters<typeof put>) {
      if (this.name === 'recovery' && JSON.stringify(row[0]).includes('long'))
        throw new DOMException('The device is full.', 'QuotaExceededError');
      return put.apply(this, row);
    },
  );
  const deletions = await d.store.pending(...place);
  await d.store.acknowledge(
    'me',
    deletions.map((entry, index) => answer(entry, String(index + 2), true)),
  );
  assert.deepEqual(
    (await entriesOf(d.store)).map(({ text }) => text),
    ['Other mine'],
  );
  assert.deepEqual(await draftsLeft(d.store, 'copy', 'other'), [
    'A long text'.repeat(9),
  ]);
});

/** The state of a document with words that the stored document lacks. */
async function unheldVector(d: Awaited<ReturnType<typeof device>>) {
  const held = await d.store.readNoteDocument(...note);
  assert.ok(held);
  const next = replaceDocumentText(held.bytes, 'Text mine');
  assert.ok(next.ok);
  return documentStateVector(next.value.document);
}

await test('a draft whose state the document lacks keeps its words in a deletion', async (t) => {
  const d = await device(t);
  const documentVector = await unheldVector(d);
  const deletion = await deletedWithLostWords(
    d,
    d.draft('Text mine', { documentVector }),
  );
  await d.store.acknowledge('me', [answer(deletion, '1', true)]);
  assert.deepEqual(await entriesOf(d.store), [inTrash('Text mine')]);
  assert.deepEqual(await draftsLeft(d.store, 'copy'), []);
});

await test('a permanent deletion elsewhere keeps a draft whose state the document lacks', async (t) => {
  const d = await device(t);
  const documentVector = await unheldVector(d);
  await d.feed('trash', true);
  await d.store.saveDraft(d.draft('Text mine', { documentVector }));
  await d.store.forgetPurgedFiles(...place, ['note']);
  assert.deepEqual(
    (await entriesOf(d.store)).map(({ text }) => text),
    ['Text mine'],
  );
});

await test('a move of lost words leaves a deleted draft that the document holds', async (t) => {
  const { store, draft, refused } = await restoredWithLostWords(t);
  const held = await store.readNoteDocument(...note);
  assert.ok(held);
  await store.saveDraft(
    draft('Text good', {
      workingCopyId: 'tab',
      documentVector: documentStateVector(held.bytes),
    }),
  );
  refused.restore();
  await readOn(store);
  assert.deepEqual(await entriesOf(store), [inTrash('Text mine')]);
  assert.deepEqual(await draftsLeft(store, 'copy', 'tab'), ['Text good']);
});

await test('a deletion that waits for the server keeps each draft', async (t) => {
  const d = await device(t);
  await d.type('Text good');
  const held = await d.store.readNoteDocument(...note);
  assert.ok(held);
  await deletedWithLostWords(
    d,
    d.draft('Text good', {
      workingCopyId: 'tab',
      documentVector: documentStateVector(held.bytes),
    }),
    d.draft('Text mine'),
  );
  const started = await d.open();
  await readOn(started);
  assert.deepEqual(await entriesOf(started), []);
  assert.deepEqual(await draftsLeft(started, 'copy', 'tab'), [
    'Text mine',
    'Text good',
  ]);
});
