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
import type { Draft, LocalChange, LocalStore } from '@tidynotebook/sync';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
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
  const save = async (text: string) => {
    await type(text);
    const entry = await store.checkpoint(draft(text), null, {
      kind: 'document',
      epoch: 1,
    });
    assert.ok(entry);
    return entry;
  };
  /** What another device did, in the order of the feed. */
  const feedAll = async (
    steps: readonly (readonly [revisionId: string, deleted: boolean])[],
  ): Promise<void> => {
    const digest = await contentDigest('Text');
    const empty = await contentDigest('');
    const changes = steps.map(([revisionId, deleted]) => ({
      file: {
        fileId: 'note',
        path: 'Plan.md',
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
    const last = steps.at(-1)?.[0] ?? '';
    assert.ok(await store.applyRemoteChanges(...place, changes, last, cursor));
  };
  /** Another device moves the note to Trash, or restores it. */
  const feed = (revisionId: string, deleted: boolean): Promise<void> =>
    feedAll([[revisionId, deleted]]);
  return {
    store,
    open,
    readFromServer,
    draft,
    type,
    save,
    feed,
    feedAll,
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
