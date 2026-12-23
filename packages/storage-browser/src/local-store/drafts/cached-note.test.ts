import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { contentDigest } from '@tidynotebook/core';
import {
  applyDocumentUpdate,
  documentStateVector,
  encodeDocumentDelta,
  readDocumentText,
  replaceDocumentText,
  startDocument,
} from '@tidynotebook/note-document';
import { createNote, type Draft } from '@tidynotebook/sync';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { openLocalStore } from '../index.ts';

const note = ['me', 'area', 'note'] as const;
const version = { kind: 'document', epoch: 1 } as const;

/** Changes the text of a document and answers the result and the work. */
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

/** A note that the server holds as `text`, with an editor that changes it. */
async function openNote(t: TestContext, text = 'Text', head = text) {
  const indexedDB = new IDBFactory();
  const open = () =>
    openLocalStore('https://notes.example.test', { indexedDB, IDBKeyRange });
  const store = await open();
  t.after(() => store.close());
  const served = startDocument(text);
  let document = served;
  await store.cacheServerNote('me', 'area', {
    fileId: 'note',
    path: 'Plan.md',
    kind: 'note',
    revisionId: 'head',
    digest: await contentDigest(head),
    text: head,
    document: served,
    epoch: 1,
  });
  return {
    open,
    store,
    served,
    /** Changes the text of the editor and answers the work of the change. */
    change: (to: string): Uint8Array => {
      const next = changed(document, to);
      document = next.document;
      return next.work;
    },
    draft: (draftText: string, sequence: number): Draft => ({
      accountId: 'me',
      workspaceId: 'area',
      workingCopyId: 'copy',
      fileId: 'note',
      baseRevisionId: 'head',
      text: draftText,
      path: 'Plan.md',
      deleted: false,
      sequence,
    }),
    read: async () => {
      const cached = await store.readCachedNote(...note);
      return [cached?.text, cached?.unversioned];
    },
    /** Brings a revision of another device through the feed. */
    feed: async (to: string, work: Uint8Array | null, cursor: string) => {
      const from = await store.readCursor('me', 'area');
      const applied = await store.applyRemoteChanges(
        'me',
        'area',
        [
          {
            file: {
              fileId: 'note',
              path: 'Plan.md',
              fileKind: 'note',
              deleted: false,
              revisionId: `head-${cursor}`,
              digest: await contentDigest(to),
              text: to,
              document:
                work === null
                  ? null
                  : { kind: 'update', bytes: work, epoch: 1 },
            },
            purgedFileId: null,
          },
        ],
        cursor,
        from,
      );
      assert.ok(applied);
    },
  };
}

await test('work with no draft opens as work that no version holds', async (t) => {
  const { store, change, draft, read } = await openNote(t);
  assert.deepEqual(await read(), ['Text', false]);
  await store.keepNoteWork(...note, 1, [change('Text a')], 'copy', false);
  assert.deepEqual(await read(), ['Text a', true]);
  await store.checkpoint(draft('Text a', 1), null, version);
  assert.deepEqual(await read(), ['Text a', false]);
  // A state vector does not count a deletion, so it cannot give the answer.
  await store.appendNoteWork(...note, 1, change('Text'), 'copy');
  assert.deepEqual(await read(), ['Text', true]);
});

await test('a version with no vector keeps the keys that follow it', async (t) => {
  const { store, change, draft, read } = await openNote(t);
  await store.appendNoteWork(...note, 1, change('Text a'), 'copy');
  await store.checkpoint(draft('Text ab', 2), null, version);
  await store.appendNoteWork(...note, 1, change('Text ab'), 'copy');
  assert.deepEqual(await read(), ['Text ab', true]);
});

await test('a version with nothing new keeps the keys that follow it', async (t) => {
  const { store, change, draft, read } = await openNote(t);
  await store.appendNoteWork(...note, 1, change('Text a'), 'copy');
  await store.checkpoint(draft('Text a', 2), null, version);
  // A key is in the editor and not in the document yet.
  await store.checkpoint(draft('Text ab', 3), null, version);
  await store.appendNoteWork(...note, 1, change('Text ab'), 'copy');
  await store.appendNoteWork(...note, 1, change('Text abc'), 'copy');
  assert.deepEqual(await read(), ['Text abc', true]);
});

for (const [name, work] of [
  ['a version with nothing new', 'Text'],
  ['a written version', 'Text a'],
] as const)
  await test(`${name} keeps the draft of work that the store never took`, async (t) => {
    const { store, change, draft, read } = await openNote(t);
    await store.appendNoteWork(...note, 1, change(work), 'copy');
    // The open of the note wrote this text to its document, and that write
    // failed. The editor goes on and states the document that it holds.
    const held = await store.readNoteDocument(...note);
    assert.ok(held);
    const editor = changed(held.bytes, `${work} and my words`).document;
    const stated = {
      ...draft(`${work} and my words`, 2),
      documentVector: documentStateVector(editor),
    };
    await store.saveDraft(stated);
    await store.checkpoint(stated, null, version);
    assert.equal((await read())[0], `${work} and my words`);
  });

await test('a head that is newer than the document is no work of this device', async (t) => {
  const { store, change, draft, feed, read, served } = await openNote(t);
  await feed('Text of another device', null, '1');
  assert.deepEqual(await read(), ['Text', false]);
  // A key of this device goes up as that key alone, so the text of the other
  // device stays when the server joins it.
  await store.keepNoteWork(...note, 1, [change('Text a')], 'copy', false);
  assert.deepEqual(await read(), ['Text a', true]);
  const entry = await store.checkpoint(draft('Text a', 1), null, version);
  const content = entry?.input.revisions[0]?.content;
  assert.ok(content?.kind === 'markdown');
  assert.ok(content.document.work.kind === 'update');
  const other = changed(served, 'Text of another device').document;
  const joined = applyDocumentUpdate(other, content.document.work.update);
  assert.ok(joined.ok);
  assert.match(joined.value.text, /of another device/);
});

/** A note whose head moved while a draft waited, and whose draft is gone. */
async function movedUnderDraft(t: TestContext) {
  const { store, served, change, draft, feed, read } = await openNote(t);
  const save = async (text: string) => {
    const held = await store.readNoteDocument(...note);
    assert.ok(held);
    const documentVector = documentStateVector(held.bytes);
    await store.saveDraft({ ...draft(text, 1), documentVector });
  };
  await store.appendNoteWork(...note, 1, change('Text mine'), 'copy');
  await save('Text mine');
  await feed('A Text', changed(served, 'A Text').work, '1');
  // The open editor joined the work of the other device.
  await save('A Text mine');
  assert.deepEqual(await read(), ['A Text mine', true]);
  assert.equal(await store.readDraft('me', 'area', 'copy'), null);
  return { store, draft, read };
}

await test('a note whose head moved while a draft waited stays readable', async (t) => {
  const { store, draft, read } = await movedUnderDraft(t);
  assert.deepEqual(await read(), ['A Text mine', true]);
  await store.checkpoint(
    { ...draft('A Text mine', 2), baseRevisionId: 'head-1' },
    null,
    version,
  );
  const [entry] = await store.pending('me', 'area');
  assert.deepEqual(entry?.input.revisions[0]?.parents, ['head-1']);
  assert.deepEqual(await read(), ['A Text mine', false]);
});

await test('a note whose head moved while a draft waited can move and go to Trash', async (t) => {
  const moved = await movedUnderDraft(t);
  await moved.store.moveFiles('me', 'area', [
    { fileId: 'note', toPath: 'Work/Plan.md' },
  ]);
  assert.deepEqual((await moved.read())[0], 'A Text mine');
  const trashed = await movedUnderDraft(t);
  const [entry] = await trashed.store.trashFiles('me', 'area', ['note']);
  assert.equal(entry?.input.revisions[0]?.deleted, true);
});

await test('a head in another form than its document is no work', async (t) => {
  const forms = ['One\r\nTwo\r\n', '\uFEFFOne\nTwo\n', 'One\rTwo'];
  for (const head of forms) {
    const { read } = await openNote(t, 'One\nTwo\n', head);
    assert.deepEqual(await read(), ['One\nTwo\n', false]);
  }
});

await test('work of another device never counts, and keeps the work of this one', async (t) => {
  const { store, change, served, feed, read } = await openNote(t);
  const live = changed(served, 'Live Text');
  await store.mergeNoteWork(...note, 1, live.work);
  assert.deepEqual(await read(), ['Live Text', false]);
  await store.appendNoteWork(...note, 1, change('Tex'), 'copy');
  await store.mergeNoteWork(
    ...note,
    1,
    changed(live.document, 'Live Text!').work,
  );
  assert.deepEqual(await read(), ['Live Tex!', true]);
  await feed('Live Text', live.work, '1');
  assert.deepEqual(await read(), ['Live Tex!', true]);
});

await test('a page that ends aborts the version that would block its last keys', async (t) => {
  const { store, change, draft, read } = await openNote(t);
  await store.appendNoteWork(...note, 1, change('Text a'), 'copy');
  const running = store.checkpoint(draft('Text a', 1), null, version);
  await new Promise((resolve) => setImmediate(resolve));
  const kept = store.keepNoteWork(
    ...note,
    1,
    [change('Text ab')],
    'copy',
    true,
  );
  await assert.rejects(running, { kind: 'aborted' });
  await kept;
  assert.deepEqual(await read(), ['Text ab', true]);
  await store.checkpoint(draft('Text ab', 2), null, version);
  assert.deepEqual(await read(), ['Text ab', false]);
});

await test('a page that ends leaves no row for a note that is gone', async (t) => {
  const { open, store, change, read, served } = await openNote(t);
  const key = change('Text a');
  const work = [key];
  await assert.rejects(store.keepNoteWork(...note, 2, work, 'copy', false), {
    kind: 'stale',
  });
  assert.deepEqual(await read(), ['Text', false]);
  await store.clearPrivateData('me');
  await assert.rejects(store.keepNoteWork(...note, 1, work, 'copy', false), {
    kind: 'stale',
  });
  await assert.rejects(store.appendNoteWork(...note, 1, key, 'copy'), {
    kind: 'stale',
  });
  assert.equal(await store.readNoteDocument(...note), null);

  // The page ended before its own check, so the next open removes the row.
  const ended = store.keepNoteWork(...note, 1, work, 'copy', false);
  void ended.catch(() => {});
  await store.close();
  const next = await open();
  t.after(() => next.close());
  await new Promise((resolve) => setTimeout(resolve, 30));
  assert.equal(await next.readNoteDocument(...note), null);
  assert.deepEqual(readDocumentText(served), 'Text');
});

await test('a row of a note that is gone refuses no work of another note', async (t) => {
  const { store, change, read } = await openNote(t);
  const work = [change('Text a')];
  const [gone, kept] = await Promise.allSettled([
    store.keepNoteWork('me', 'area', 'gone', 1, work, 'copy', false),
    store.keepNoteWork(...note, 1, work, 'copy', false),
  ]);
  assert.equal(gone.status, 'rejected');
  assert.equal(kept.status, 'fulfilled');
  assert.deepEqual(await read(), ['Text a', true]);
});

await test('work with no draft stays after a sign-out and an end of access', async (t) => {
  const { store, change, read, served } = await openNote(t);
  await store.keepNoteWork(...note, 1, [change('Text a')], 'copy', false);
  // Live work folds the row, so only the document states the work.
  await store.mergeNoteWork(...note, 1, changed(served, 'Live Text').work);
  const [copy] = await store.workspaceAccessCopies('me', 'area');
  assert.equal(copy?.text, 'Live Text a');
  assert.deepEqual(await store.clearIdleAccounts(null), ['me']);
  assert.deepEqual(await read(), ['Live Text a', true]);

  const idle = await openNote(t);
  assert.deepEqual(await idle.store.clearIdleAccounts(null), []);
});

/** A note that this device made and the server does not hold yet. */
async function newNote(t: TestContext, text: string) {
  const store = await openLocalStore('https://notes.example.test', {
    indexedDB: new IDBFactory(),
    IDBKeyRange,
  });
  t.after(() => store.close());
  const draft: Draft = {
    accountId: 'me',
    workspaceId: 'area',
    workingCopyId: 'copy',
    fileId: 'note',
    baseRevisionId: null,
    text,
    path: 'New note.md',
    deleted: false,
    sequence: 1,
  };
  await createNote(store, draft);
  return {
    store,
    draft,
    /** Writes the keys of an editor that has written no draft yet. */
    type: async (to: string) => {
      const held = await store.readNoteDocument(...note);
      assert.ok(held);
      const { work } = changed(held.bytes, to);
      await store.appendNoteWork(...note, held.epoch, work, 'copy');
    },
    text: async () => (await store.readCachedNote(...note))?.text,
  };
}

for (const [name, start] of [
  ['an empty new note', ''],
  ['a new note from a template', '# Plan\n'],
] as const)
  await test(`${name} opens with the keys that no draft holds`, async (t) => {
    const { type, text } = await newNote(t, start);
    assert.equal(await text(), start);
    await type(`${start}First words`);
    assert.equal(await text(), `${start}First words`);
    await type(`${start}First`);
    assert.equal(await text(), `${start}First`);
  });

await test('a first draft with no vector of an earlier release opens with the keys that follow it', async (t) => {
  const { store, draft, type, text } = await newNote(t, '# Plan\n');
  await store.saveDraft(draft);
  await type('# Plan\nFirst words');
  assert.equal(await text(), '# Plan\nFirst words');
});

await test('a newer draft of a new note wins when the document lacks its text', async (t) => {
  const { store, draft, type, text } = await newNote(t, '');
  await type('First');
  await store.saveDraft({ ...draft, text: 'First words', sequence: 2 });
  assert.equal(await text(), 'First words');
});

for (const [name, start, shown] of [
  ['a template draft stays', '# Plan\n', '# Plan\n'],
  ['an empty draft gives way', '', 'Other'],
] as const)
  await test(`${name} when another document replaces that of a new note`, async (t) => {
    const { store, text } = await newNote(t, start);
    const applied = await store.applyRemoteChanges(
      'me',
      'area',
      [
        {
          file: {
            fileId: 'note',
            path: 'New note.md',
            fileKind: 'note',
            deleted: false,
            revisionId: 'other',
            digest: await contentDigest('Other'),
            text: 'Other',
            document: {
              kind: 'document',
              bytes: startDocument('Other'),
              epoch: 2,
            },
          },
          purgedFileId: null,
        },
      ],
      '1',
      await store.readCursor('me', 'area'),
    );
    assert.ok(applied);
    const held = await store.readNoteDocument(...note);
    assert.equal(held && readDocumentText(held.bytes), 'Other');
    assert.equal(await text(), shown);
  });
