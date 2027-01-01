import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { contentDigest } from '@tidynotebook/core';
import {
  documentStateVector,
  encodeDocumentDelta,
  replaceDocumentText,
  startDocument,
} from '@tidynotebook/note-document';
import type { Draft, QueueEntry } from '@tidynotebook/sync';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { openLocalStore } from './index.ts';

const place = ['me', 'area'] as const;
const note = [...place, 'note'] as const;
const version = { kind: 'document', epoch: 1 } as const;

/** Changes the text of a document and answers the result and the work. */
function changed(document: Uint8Array, text: string) {
  const next = replaceDocumentText(document, text);
  assert.ok(next.ok);
  const work = encodeDocumentDelta(
    next.value.document,
    documentStateVector(document),
  );
  return { document: next.value.document, work };
}

const answerOf = <T>(request: IDBRequest<T>): Promise<T> =>
  new Promise((resolve, reject) => {
    request.onsuccess = () => {
      resolve(request.result);
    };
    request.onerror = () => {
      reject(request.error ?? new Error('The request failed.'));
    };
  });

/** The text that the device holds for the version whose exact text is `text`. */
async function heldText(indexedDB: IDBFactory, text: string): Promise<unknown> {
  const [found] = await indexedDB.databases();
  const database = await answerOf(indexedDB.open(found?.name ?? ''));
  const rows = await answerOf<{ digest: string; text: string }[]>(
    database.transaction('contents').objectStore('contents').getAll(),
  );
  database.close();
  const digest = await contentDigest(text);
  return rows.find((row) => row.digest === digest)?.text;
}

/** The answer of the server that accepts one version of one note. */
const accepted = (
  input: QueueEntry['input'],
  revisionId: string,
  digest: string,
) => ({
  mutationId: input.mutationId,
  revisionIds: [revisionId],
  cursor: '1',
  superseded: [],
  revisions: input.revisions.map((revision) => ({
    revisionId: revision.id,
    fileId: revision.fileId,
    parents: revision.parents,
    path: revision.path,
    deleted: revision.deleted,
    digest,
    size: 6,
    actorAccountId: 'me',
    serverTime: revision.clientTime,
    message: revision.message,
    epoch: 1,
    acceptedState: null,
    merged: false,
  })),
});

/** The note `Plan.md` that the server holds as `Text`, open on this device. */
async function openNote(t: TestContext) {
  const indexedDB = new IDBFactory();
  const store = await openLocalStore('https://notes.example.test', {
    indexedDB,
    IDBKeyRange,
  });
  t.after(() => store.close());
  const served = startDocument('Text');
  let mine = served;
  let sequence = 0;
  await store.cacheServerNote(...place, {
    fileId: 'note',
    path: 'Plan.md',
    kind: 'note',
    revisionId: 'head',
    digest: await contentDigest('Text'),
    text: 'Text',
    document: served,
    epoch: 1,
  });
  const draft = (text: string): Draft => ({
    accountId: 'me',
    workspaceId: 'area',
    workingCopyId: 'copy',
    fileId: 'note',
    baseRevisionId: 'head',
    text,
    path: 'Plan.md',
    deleted: false,
    sequence: (sequence += 1),
  });
  const type = async (text: string): Promise<Uint8Array> => {
    const next = changed(mine, text);
    mine = next.document;
    await store.appendNoteWork(...note, 1, next.work, 'copy');
    return next.work;
  };
  const save = async (text: string): Promise<QueueEntry> => {
    const entry = await store.checkpoint(draft(text), null, version);
    assert.ok(entry);
    return entry;
  };
  return {
    store,
    held: (text: string) => heldText(indexedDB, text),
    served,
    draft,
    type,
    save,
    /** Types `text` in a version that the server refuses. */
    refused: async (text: string) => {
      await type(text);
      const entry = await save(text);
      const { mutationId } = entry.input;
      await store.markConflict('me', mutationId, { errorCode: 'quota' });
      return mutationId;
    },
    /** Brings a version of the server through the feed. No work is Trash. */
    feed: async (
      revisionId: string,
      text: string,
      work: Uint8Array | null,
      path = 'Plan.md',
    ) => {
      const from = await store.readCursor(...place);
      const file = {
        fileId: 'note',
        path,
        fileKind: 'note' as const,
        deleted: work === null,
        revisionId,
        digest: await contentDigest(text),
        text: work === null ? '' : null,
        document:
          work === null
            ? null
            : { kind: 'update' as const, bytes: work, epoch: 1 },
      };
      assert.ok(
        await store.applyRemoteChanges(
          ...place,
          [{ file, purgedFileId: null }],
          revisionId,
          from,
        ),
      );
    },
    unversioned: async () => (await store.readCachedNote(...note))?.unversioned,
  };
}

await test('a version that comes back keeps its text, and later words stay unsent', async (t) => {
  const { store, type, save, draft, feed } = await openNote(t);
  const digest = await contentDigest('Text a');
  const work = await type('Text a');
  const { input } = await save('Text a');
  const id = input.revisions[0]?.id ?? '';
  await store.acknowledge('me', [accepted(input, id, digest)]);
  await type('Text ab');
  await store.saveDraft(draft('Text ab'));
  await feed(id, 'Text a', work);
  assert.equal(await store.readRevisionText(...place, id), 'Text a');
  assert.equal(
    (await store.readFileSaveSnapshot(...note)).hasUncheckpointedDraft,
    true,
  );
  const opened = await store.readCachedNote(...note);
  assert.deepEqual([opened?.text, opened?.stale], ['Text ab', false]);
});

await test('a move after a merge states the text of the server and leaves unsent words', async (t) => {
  const { store, served, type, save, draft, feed } = await openNote(t);
  await type('Text a');
  const { input } = await save('Text a');
  const id = input.revisions[0]?.id ?? '';
  const merged = await contentDigest('B Text a');
  await store.acknowledge('me', [accepted(input, id, merged)]);
  await feed(id, 'B Text a', changed(served, 'B Text').work);
  await type('Text ab');
  await store.saveDraft({ ...draft('B Text ab'), baseRevisionId: id });
  const [move] = await store.moveFiles(...place, [
    { fileId: 'note', toPath: 'New.md' },
  ]);
  const moved = move?.input.revisions[0]?.id ?? '';
  assert.equal(await store.readRevisionText(...place, moved), 'B Text a');
  assert.deepEqual(await store.waitingWords(...place), [
    { fileId: 'note', sendsAtStart: true },
  ]);
});

await test('an exact text replaces a wrong one of the same version', async (t) => {
  const { held, served, type, feed } = await openNote(t);
  await type('Text a');
  // The device never held this text, so it stores what its document reads.
  const { work } = changed(served, 'B Text');
  await feed('other', 'B Text', work);
  assert.equal(await held('B Text'), 'B Text a');
  await type('Text');
  await feed('again', 'B Text', work, 'Renamed.md');
  assert.equal(await held('B Text'), 'B Text');
});

for (const [name, other] of [
  ['no other change', null],
  ['another text elsewhere', { text: 'B Text', path: 'Plan.md' }],
  ['a rename elsewhere', { text: 'Text', path: 'Renamed.md' }],
] as const)
  for (const text of ['Text a', 'Te'])
    await test(`the note sends "${text}" again after Discard: ${name}`, async (t) => {
      const { store, served, refused, feed, unversioned } = await openNote(t);
      const mutationId = await refused(text);
      if (other !== null)
        await feed(
          'other',
          other.text,
          changed(served, other.text).work,
          other.path,
        );
      assert.equal(await unversioned(), false);
      await store.discardQueueEntry('me', mutationId, 'drop');
      assert.equal(await unversioned(), true);
    });

for (const name of ['this device', 'another device'])
  await test(`a restore after Discard finds the words when ${name} moved the note to Trash`, async (t) => {
    const { store, served, refused, feed, unversioned } = await openNote(t);
    const mutationId = await refused('Text a');
    if (name === 'this device') {
      const [trash] = await store.trashFiles(...place, ['note']);
      assert.ok(trash);
      const { input } = trash;
      const id = input.revisions[0]?.id ?? '';
      await store.acknowledge('me', [
        accepted(input, id, await contentDigest('')),
      ]);
      await store.discardQueueEntry('me', mutationId, 'drop');
    } else {
      await feed('trash', '', null);
      await store.discardQueueEntry('me', mutationId, 'drop');
      const { hasUncheckpointedDraft } = await store.readFileSaveSnapshot(
        ...note,
      );
      assert.equal(hasUncheckpointedDraft, false);
    }
    await feed('restored', 'Text', changed(served, 'Text').work);
    assert.equal(await unversioned(), true);
    assert.equal((await store.readCachedNote(...note))?.text, 'Text a');
    // The person gave the save up, so no start of the app sends the words.
    assert.deepEqual(await store.waitingWords(...place), [
      { fileId: 'note', sendsAtStart: false },
    ]);
  });

await test('a draft whose words only the draft holds goes to Needs attention with the move to Trash', async (t) => {
  const { store, draft, refused, feed } = await openNote(t);
  const mutationId = await refused('Text a');
  await store.saveDraft({ ...draft('Text b'), workingCopyId: 'other' });
  await feed('trash', '', null);
  await store.discardQueueEntry('me', mutationId, 'drop');
  const kept = await store.recover(...place);
  assert.deepEqual(
    kept.map(({ text, code }) => ({ text, code })),
    [{ text: 'Text b', code: 'in_trash' }],
  );
});

await test('Discard marks a note that the server never held', async (t) => {
  const { store, draft } = await openNote(t);
  const fresh = { ...draft('New'), fileId: 'fresh', baseRevisionId: null };
  const entry = await store.checkpoint(
    { ...fresh, workingCopyId: 'fresh', path: 'Fresh.md' },
    null,
    'text',
  );
  assert.ok(entry);
  const { mutationId } = entry.input;
  await store.markConflict('me', mutationId, { errorCode: 'quota' });
  await store.discardQueueEntry('me', mutationId, 'drop');
  const cached = await store.readCachedNote(...place, 'fresh');
  assert.equal(cached?.unversioned, true);
});

await test('Discard marks nothing when a later save holds the words', async (t) => {
  const { store, type, save, refused, unversioned } = await openNote(t);
  const mutationId = await refused('Te');
  await type('Te b');
  await save('Te b');
  await store.discardQueueEntry('me', mutationId, 'drop');
  assert.equal(await unversioned(), false);
});

for (const name of ['an earlier save waits', 'a later move waits'] as const)
  await test(`Discard marks the words when only ${name}`, async (t) => {
    const { store, type, save, refused, unversioned } = await openNote(t);
    if (name === 'an earlier save waits') {
      await type('Text a');
      await save('Text a');
    }
    const mutationId = await refused('Te');
    if (name === 'a later move waits')
      await store.moveFiles(...place, [{ fileId: 'note', toPath: 'New.md' }]);
    await store.discardQueueEntry('me', mutationId, 'drop');
    assert.equal(await unversioned(), true);
  });

await test('Discard of a refused name marks nothing', async (t) => {
  const { store, draft, unversioned } = await openNote(t);
  const taken = { ...draft('Text'), path: 'Taken.md' };
  const entry = await store.checkpoint(taken, null, version);
  assert.ok(entry);
  const { mutationId } = entry.input;
  await store.markConflict('me', mutationId, { errorCode: 'path_conflict' });
  await store.discardQueueEntry('me', mutationId, 'drop');
  assert.equal(await unversioned(), false);
});

await test('a caller that sends the change again gets no mark', async (t) => {
  const { store, refused, unversioned } = await openNote(t);
  const mutationId = await refused('Text a');
  await store.discardQueueEntry('me', mutationId);
  assert.equal(await unversioned(), false);
});

await test('only words that no version holds wait for the next start', async (t) => {
  const { store, type, save, refused } = await openNote(t);
  const waiting = () => store.waitingWords(...place);
  assert.deepEqual(await waiting(), []);
  await type('Text a');
  assert.deepEqual(await waiting(), [{ fileId: 'note', sendsAtStart: true }]);
  await save('Text a');
  assert.deepEqual(await waiting(), []);
  const mutationId = await refused('Text ab');
  await store.discardQueueEntry('me', mutationId, 'drop');
  assert.deepEqual(await waiting(), [{ fileId: 'note', sendsAtStart: false }]);
});

await test('words that a Discard left wait until the person types again', async (t) => {
  const { store, served, type, refused, feed } = await openNote(t);
  const waits = async () =>
    (await store.waitingWords(...place)).map((note) => note.sendsAtStart);
  const mutationId = await refused('Text a');
  await store.discardQueueEntry('me', mutationId, 'drop');
  await feed('other', 'B Text', changed(served, 'B Text').work);
  assert.deepEqual(await waits(), [false]);
  await type('Text ab');
  assert.deepEqual(await waits(), [true]);
  await feed('again', 'B Text C', changed(served, 'Text C').work);
  assert.deepEqual(await waits(), [true]);
});

await test('the whole document of an editor waits for the next start, and live work of another device does not', async (t) => {
  const { store, served } = await openNote(t);
  const waiting = () => store.waitingWords(...place);
  const far = changed(served, 'B Text');
  await store.mergeNoteWork(...note, 1, far.document);
  assert.deepEqual(await waiting(), []);
  const own = changed(far.document, 'B Text a').document;
  await store.mergeNoteWork(...note, 1, own, true);
  assert.deepEqual(await waiting(), [{ fileId: 'note', sendsAtStart: true }]);
});

await test('the whole document of an editor ends the wait after a Discard', async (t) => {
  const { store, served, refused } = await openNote(t);
  const waits = async () =>
    (await store.waitingWords(...place)).map((held) => held.sendsAtStart);
  const mutationId = await refused('Text a');
  await store.discardQueueEntry('me', mutationId, 'drop');
  await store.mergeNoteWork(...note, 1, changed(served, 'B Text').document);
  assert.deepEqual(await waits(), [false]);
  const held = await store.readNoteDocument(...note);
  assert.ok(held);
  const own = changed(held.bytes, 'B Text ab').document;
  await store.mergeNoteWork(...note, 1, own, true);
  assert.deepEqual(await waits(), [true]);
});

await test('a Discard does not hold back words that its save never carried', async (t) => {
  const { store, served, type, refused, feed } = await openNote(t);
  const mutationId = await refused('Text a');
  await type('Text ab');
  await feed('other', 'B Text', changed(served, 'B Text').work);
  await store.discardQueueEntry('me', mutationId, 'drop');
  assert.deepEqual(await store.waitingWords(...place), [
    { fileId: 'note', sendsAtStart: true },
  ]);
});

for (const [name, expected] of [
  ['this device', []],
  ['another device', [{ fileId: 'note', sendsAtStart: false }]],
] as const)
  await test(`no start sends the words of a note that ${name} moved to Trash`, async (t) => {
    const { store, type, refused, feed } = await openNote(t);
    await refused('Te');
    await type('Text a');
    if (name === 'this device') await store.trashFiles(...place, ['note']);
    else await feed('trash', '', null);
    assert.deepEqual(await store.waitingWords(...place), expected);
  });

await test('words that the server has already stop waiting at the next version', async (t) => {
  const { store, type, draft, feed } = await openNote(t);
  const work = await type('Text a');
  await feed('head-2', 'Text a', work);
  assert.equal((await store.waitingWords(...place)).length, 1);
  const last = { ...draft('Text a'), baseRevisionId: 'head-2' };
  assert.equal(await store.checkpoint(last, null, version), null);
  assert.deepEqual(await store.waitingWords(...place), []);
});

await test('a second Discard still holds back the words of the first', async (t) => {
  const { store, refused } = await openNote(t);
  const first = await refused('Te');
  const second = await refused('Te b');
  await store.discardQueueEntry('me', second, 'drop');
  await store.discardQueueEntry('me', first, 'drop');
  assert.deepEqual(await store.waitingWords(...place), [
    { fileId: 'note', sendsAtStart: false },
  ]);
});

await test('many keys after a Discard go into the document and still wait for the next start', async (t) => {
  const { store, type, refused } = await openNote(t);
  const mutationId = await refused('Text a');
  await store.discardQueueEntry('me', mutationId, 'drop');
  for (let count = 1; count <= 64; count += 1)
    await type(`Text a${'b'.repeat(count)}`);
  assert.deepEqual(await store.waitingWords(...place), [
    { fileId: 'note', sendsAtStart: true },
  ]);
});

await test('words of a note that the server never held wait for the next start', async (t) => {
  const { store, draft } = await openNote(t);
  const fresh = { ...draft('New'), fileId: 'fresh', baseRevisionId: null };
  await store.checkpoint(
    { ...fresh, workingCopyId: 'fresh', path: 'Fresh.md' },
    null,
    'text',
  );
  const document = await store.readNoteDocument(...place, 'fresh');
  assert.ok(document);
  const { work } = changed(document.bytes, 'New words');
  await store.appendNoteWork(...place, 'fresh', 1, work, 'fresh');
  assert.deepEqual(await store.waitingWords(...place), [
    { fileId: 'fresh', sendsAtStart: true },
  ]);
});

await test('words that go away again wait while the save of them does', async (t) => {
  const { store, type, save, draft } = await openNote(t);
  await type('Text ab');
  await save('Text ab');
  await type('Text');
  const other = { ...draft('Text'), workingCopyId: 'other' };
  assert.equal(await store.checkpoint(other, null, version), null);
  assert.equal((await store.waitingWords(...place)).length, 1);
});

await test('a Discard of a later move still holds back the words of the first', async (t) => {
  const { store, refused } = await openNote(t);
  const words = await refused('Te');
  await store.moveFiles(...place, [{ fileId: 'note', toPath: 'New.md' }]);
  const move = (await store.pending(...place)).at(-1)?.input.mutationId ?? '';
  await store.discardQueueEntry('me', words, 'drop');
  await store.discardQueueEntry('me', move, 'drop');
  assert.deepEqual(await store.waitingWords(...place), [
    { fileId: 'note', sendsAtStart: false },
  ]);
});

for (const typesAgain of [false, true])
  await test(`a new copy from the server ${typesAgain ? 'lets the words of the person go' : 'still holds back the words of a Discard'}`, async (t) => {
    const { store, served, type, refused } = await openNote(t);
    const mutationId = await refused('Text a');
    await store.discardQueueEntry('me', mutationId, 'drop');
    if (typesAgain) await type('Text ab');
    const { document } = changed(served, 'B Text');
    const from = await store.readCursor(...place);
    await store.stageSnapshot(
      ...place,
      'token',
      ['other'],
      '9',
      from,
      'engine',
      [],
      undefined,
      [],
    );
    await store.storeSnapshotRevisions(...place, [
      {
        token: 'token',
        revisionId: 'other',
        fileId: 'note',
        path: 'Plan.md',
        kind: 'note',
        deleted: false,
        digest: await contentDigest('B Text'),
        text: 'B Text',
        document,
        epoch: 1,
        serverTime: '2026-10-03T12:00:00.000Z',
      },
    ]);
    await store.activateSnapshot('token');
    assert.deepEqual(await store.waitingWords(...place), [
      { fileId: 'note', sendsAtStart: typesAgain },
    ]);
  });

for (const marked of [false, true])
  await test(`a deletion during a version with nothing new gets a version: ${marked ? 'words wait' : 'no word waits'}`, async (t) => {
    // The deletion must arrive between two steps of the version, and only one
    // of these moments is between its read and its write.
    for (let moment = 0; moment < 40; moment += 1) {
      const { store, served, draft } = await openNote(t);
      const append = (text: string) =>
        store.appendNoteWork(...note, 1, changed(served, text).work, 'other');
      if (marked) await append('Text');
      const saving = store.checkpoint(draft('Text'), null, version);
      for (let step = 0; step < moment; step += 1) await Promise.resolve();
      const deletion = append('Te');
      const entry = await saving;
      await deletion;
      const waits = await store.waitingWords(...place);
      assert.ok(
        entry !== null || waits.length === 1,
        `lost at moment ${String(moment)}`,
      );
    }
  });

await test('a deletion during a second version of the same words gets a version', async (t) => {
  const { store, type, save, draft } = await openNote(t);
  await type('Text a');
  await save('Text a');
  const second = store.checkpoint(draft('Text a'), null, version);
  const deletion = type('Te');
  const entry = await second;
  await deletion;
  const { id } = entry?.input.revisions[0] ?? {};
  assert.ok(id);
  assert.equal(await store.readRevisionText(...place, id), 'Te');
});

for (const fileId of ['note', 'fresh'])
  await test(`a move of the ${fileId} note leaves its unsaved words to the next version`, async (t) => {
    const { store, draft } = await openNote(t);
    const words = {
      ...draft('Other words'),
      fileId,
      workingCopyId: 'tab',
      ...(fileId === 'fresh' && { baseRevisionId: null }),
    };
    await store.saveDraft(words);
    await store.moveFiles(...place, [{ fileId, toPath: 'New.md' }]);
    const held = await store.readFileSaveSnapshot(...place, fileId);
    assert.equal(held.hasUncheckpointedDraft, true);
    assert.equal(
      (await store.readCachedNote(...place, fileId))?.text,
      'Other words',
    );
    const saved = await store.checkpoint(
      { ...words, path: 'New.md', sequence: words.sequence + 1 },
      null,
      'text',
    );
    const content = saved?.input.revisions[0]?.content;
    assert.ok(content?.kind === 'markdown');
    assert.notEqual(content.document.work.kind, 'none');
  });
