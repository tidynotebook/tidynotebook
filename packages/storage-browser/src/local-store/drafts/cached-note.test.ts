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
import {
  createNote,
  type Draft,
  type LocalStore,
  type QueueEntry,
} from '@tidynotebook/sync';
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
    feed: async (
      to: string,
      work: Uint8Array | null,
      cursor: string,
      path = 'Plan.md',
    ) => {
      const from = await store.readCursor('me', 'area');
      const applied = await store.applyRemoteChanges(
        'me',
        'area',
        [
          {
            file: {
              fileId: 'note',
              path,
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

/** The answer of a server that took the one revision of a save at `path`. */
function acceptedAt(entry: QueueEntry, path: string): AcceptedChangeset {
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
        fileId: revision.fileId,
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

/** A note whose head moved while a draft waited, and whose draft is gone. */
async function movedUnderDraft(
  t: TestContext,
  order: 'text' | 'together' | 'text first' | 'name first' = 'text',
) {
  const { store, served, change, draft, feed, read } = await openNote(t);
  const { document, work } = changed(served, 'A Text');
  const renamed = 'Work/Renamed.md';
  const save = async (text: string) => {
    const held = await store.readNoteDocument(...note);
    assert.ok(held);
    const documentVector = documentStateVector(held.bytes);
    await store.saveDraft({ ...draft(text, 1), documentVector });
  };
  await store.appendNoteWork(...note, 1, change('Text mine'), 'copy');
  await save('Text mine');
  if (order === 'name first') await feed('Text', null, '0', renamed);
  await feed(
    'A Text',
    work,
    '1',
    order === 'together' || order === 'name first' ? renamed : 'Plan.md',
  );
  // The open editor joined the work of the other device.
  await save('A Text mine');
  assert.deepEqual(await read(), ['A Text mine', true]);
  assert.equal(await store.readDraft('me', 'area', 'copy'), null);
  if (order === 'text first') await feed('A Text', null, '2', renamed);
  return { store, document, draft, feed, read };
}

/** The one revision that waits for the server, and the text it gives there. */
async function sentOver(store: LocalStore, document: Uint8Array) {
  const [entry, ...more] = await store.pending('me', 'area');
  assert.equal(more.length, 0);
  const revision = entry?.input.revisions[0];
  assert.ok(entry && revision?.content.kind === 'markdown');
  const { work } = revision.content.document;
  let text = readDocumentText(document);
  if (work.kind === 'update') {
    const joined = applyDocumentUpdate(document, work.update);
    assert.ok(joined.ok);
    text = joined.value.text;
  }
  const { parents, path, deleted } = revision;
  return { entry, sent: { parents, path, deleted, text } };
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
  // A move states no text work, so the words wait for the next version.
  assert.deepEqual((await sentOver(moved.store, moved.document)).sent, {
    parents: ['head-1'],
    path: 'Work/Plan.md',
    deleted: false,
    text: 'A Text',
  });
  assert.deepEqual(await moved.read(), ['A Text mine', true]);
  const trashed = await movedUnderDraft(t);
  const [entry] = await trashed.store.trashFiles('me', 'area', ['note']);
  assert.equal(entry?.input.revisions[0]?.deleted, true);
});

for (const order of ['together', 'text first', 'name first'] as const)
  await test(`a rename elsewhere stays when a draft waited: ${order}`, async (t) => {
    const { store, document, draft } = await movedUnderDraft(t, order);
    const path = 'Work/Renamed.md';
    const cached = await store.readCachedNote(...note);
    assert.deepEqual([cached?.path, cached?.text], [path, 'A Text mine']);
    assert.equal((await store.readFileSaveSnapshot(...note)).path, path);
    const [listed] = await store.listLocalFiles('me', 'area');
    assert.equal(listed?.path, path);
    // The old name is free for another note.
    assert.deepEqual(await store.listHeldPaths('me', 'area'), [
      { fileId: 'note', path },
    ]);
    const baseRevisionId = cached?.baseRevisionId ?? null;
    await store.checkpoint(
      { ...draft('A Text mine', 2), baseRevisionId, path },
      null,
      version,
    );
    const { sent } = await sentOver(store, document);
    const parents = [order === 'text first' ? 'head-2' : 'head-1'];
    const text = 'A Text mine';
    assert.deepEqual(sent, { parents, path, deleted: false, text });
  });

await test('a note takes its old name back when this device asks for it', async (t) => {
  const { store, draft } = await movedUnderDraft(t, 'together');
  const back = { ...draft('A Text mine', 2), baseRevisionId: 'head-1' };
  await store.saveDraft(back);
  assert.equal((await store.readCachedNote(...note))?.path, 'Plan.md');
  assert.equal((await store.readFileSaveSnapshot(...note)).path, 'Plan.md');
  const entry = await store.checkpoint(back, null, version);
  assert.equal(entry?.input.revisions[0]?.path, 'Plan.md');
});

await test('Trash and a restore keep a rename elsewhere', async (t) => {
  const { store, document, feed, read } = await movedUnderDraft(t, 'together');
  const path = 'Work/Renamed.md';
  await store.trashFiles('me', 'area', ['note']);
  const { entry, sent } = await sentOver(store, document);
  assert.deepEqual([sent.path, sent.deleted], [path, true]);
  await store.acknowledge('me', [acceptedAt(entry, path)]);
  await feed('A Text', null, '3', path);
  assert.deepEqual(await read(), ['A Text mine', true]);
  assert.equal((await store.readCachedNote(...note))?.path, path);
});

/** A version that the server placed at the name of another device. */
async function placedElsewhere(t: TestContext) {
  const { store, change, draft } = await openNote(t);
  const path = 'Work/Renamed.md';
  await store.appendNoteWork(...note, 1, change('Text a'), 'copy');
  const entry = await store.checkpoint(draft('Text a', 1), null, version);
  const revision = entry?.input.revisions[0];
  assert.ok(entry && revision);
  await store.acknowledge('me', [acceptedAt(entry, path)]);
  return { store, change, draft, path };
}

await test('a rename elsewhere stays when the person types on', async (t) => {
  const { store, change, draft, path } = await placedElsewhere(t);
  // The editor took the name of the server, and nothing is new.
  const same = { ...draft('Text a', 2), path };
  assert.equal(await store.checkpoint(same, null, version), null);
  const saved = await store.readFileSaveSnapshot(...note);
  assert.equal(saved.hasUncheckpointedDraft, false);
  // The older name with the same words is no unsaved work.
  await store.saveDraft(draft('Text a', 2));
  const older = await store.readFileSaveSnapshot(...note);
  assert.equal(older.hasUncheckpointedDraft, false);
  await store.appendNoteWork(...note, 1, change('Text ab'), 'copy');
  await store.saveDraft(draft('Text ab', 3));
  assert.equal((await store.readFileSaveSnapshot(...note)).path, path);
  assert.equal((await store.readCachedNote(...note))?.path, path);
  const next = await store.checkpoint(draft('Text ab', 3), null, version);
  assert.equal(next?.input.revisions[0]?.path, path);
});

await test('a save on an earlier version keeps the name that it had there', async (t) => {
  const { store, change, draft } = await placedElsewhere(t);
  await store.appendNoteWork(...note, 1, change('Text abc'), 'other');
  const early = { ...draft('Text abc', 1), workingCopyId: 'other' };
  // The server finds `Plan.md` on this head and sees that it was only carried.
  const entry = await store.checkpoint(early, null, version);
  assert.equal(entry?.input.revisions[0]?.path, 'Plan.md');
  assert.equal(entry.input.expectedHeads.note, 'head');
});

/** A placed version, words that follow it, and a newer head elsewhere. */
async function placedUnderNewerHead(t: TestContext, sameWords = false) {
  const { store, served, change, draft, feed } = await openNote(t);
  const path = 'Work/Renamed.md';
  await store.appendNoteWork(...note, 1, change('Text a'), 'copy');
  const entry = await store.checkpoint(draft('Text a', 1), null, version);
  assert.ok(entry);
  await store.appendNoteWork(...note, 1, change('Text ab'), 'copy');
  const held = await store.readNoteDocument(...note);
  assert.ok(held);
  const documentVector = documentStateVector(held.bytes);
  await store.saveDraft({ ...draft('Text ab', 2), documentVector });
  await store.acknowledge('me', [acceptedAt(entry, path)]);
  if (sameWords) await feed('Text ab', null, '1', path);
  else await feed('B Text a', changed(served, 'B Text').work, '1', path);
  return { store, change, draft, path };
}

await test('one rename elsewhere stays when the feed brings a newer head too', async (t) => {
  const typed = await placedUnderNewerHead(t);
  const { store, path } = typed;
  assert.equal((await store.readFileSaveSnapshot(...note)).path, path);
  assert.equal((await store.listLocalFiles('me', 'area'))[0]?.path, path);
  // The words of the draft wait after a crash of the tab.
  const cached = await store.readCachedNote(...note);
  assert.deepEqual([cached?.path, cached?.text], [path, 'B Text ab']);
  const next = await store.checkpoint(typed.draft('Text ab', 2), null, version);
  assert.equal(next?.input.revisions[0]?.path, path);
  const own = await placedUnderNewerHead(t);
  const mine = { ...own.draft('Text ab', 3), path: 'Mine.md' };
  const renamed = await own.store.checkpoint(mine, null, version);
  assert.equal(renamed?.input.revisions[0]?.path, 'Mine.md');
  const trashed = await placedUnderNewerHead(t);
  const [gone] = await trashed.store.trashFiles('me', 'area', ['note']);
  assert.equal(gone?.input.revisions[0]?.path, path);
  // The other device wrote the same words, so no draft leads any more.
  const same = await placedUnderNewerHead(t, true);
  await same.store.readCachedNote(...note);
  assert.equal(await same.store.readDraft('me', 'area', 'copy'), null);
  assert.equal((await same.store.readFileSaveSnapshot(...note)).path, path);
  const [listed] = await same.store.listLocalFiles('me', 'area');
  assert.equal(listed?.path, path);
});

await test('the file list has the name that the editor has', async (t) => {
  const { store, change, draft, path } = await placedElsewhere(t);
  await store.appendNoteWork(...note, 1, change('Text ab'), 'copy');
  await store.saveDraft(draft('Text ab', 2));
  assert.equal((await store.listLocalFiles('me', 'area'))[0]?.path, path);
  await store.saveDraft({ ...draft('Text ab', 3), path: 'Mine.md' });
  assert.equal((await store.listLocalFiles('me', 'area'))[0]?.path, 'Mine.md');
});

await test('a discarded name leaves the draft, and a retry keeps it', async (t) => {
  const refused = async () => {
    const opened = await openNote(t);
    const { store, change, draft } = opened;
    await store.appendNoteWork(...note, 1, change('Text a'), 'copy');
    const taken = { ...draft('Text a', 1), path: 'Taken.md' };
    const entry = await store.checkpoint(taken, null, version);
    assert.ok(entry);
    const { mutationId } = entry.input;
    await store.markConflict('me', mutationId, { errorCode: 'path_conflict' });
    return { ...opened, taken, mutationId };
  };
  const names = async (store: LocalStore) => [
    (await store.readCachedNote(...note))?.path,
    (await store.readFileSaveSnapshot(...note)).path,
    (await store.listLocalFiles('me', 'area'))[0]?.path,
  ];
  const dropped = await refused();
  await dropped.store.discardQueueEntry('me', dropped.mutationId, 'drop');
  assert.deepEqual(await names(dropped.store), [
    'Plan.md',
    'Plan.md',
    'Plan.md',
  ]);
  const later = await refused();
  await later.store.saveDraft({ ...later.taken, sequence: 2, path: 'New.md' });
  await later.store.discardQueueEntry('me', later.mutationId, 'drop');
  assert.deepEqual(await names(later.store), ['New.md', 'New.md', 'New.md']);
  // A later save still sends the name, so the draft agrees with it.
  const waits = await refused();
  await waits.store.appendNoteWork(...note, 1, waits.change('Text ab'), 'copy');
  const typed = { ...waits.taken, text: 'Text ab', sequence: 2 };
  assert.ok(await waits.store.checkpoint(typed, null, version));
  await waits.store.discardQueueEntry('me', waits.mutationId, 'drop');
  assert.deepEqual(await names(waits.store), [
    'Taken.md',
    'Taken.md',
    'Taken.md',
  ]);
  const kept = await refused();
  await kept.store.discardQueueEntry('me', kept.mutationId);
  assert.equal((await kept.store.readCachedNote(...note))?.path, 'Taken.md');
});

await test('Trash keeps a rename elsewhere while the person types', async (t) => {
  const { store, change, draft, path } = await placedElsewhere(t);
  await store.appendNoteWork(...note, 1, change('Text ab'), 'copy');
  await store.saveDraft(draft('Text ab', 2));
  const [entry] = await store.trashFiles('me', 'area', ['note']);
  assert.equal(entry?.input.revisions[0]?.path, path);
});

await test('an open with nothing new writes no version after a rename elsewhere', async (t) => {
  const { store, served, draft, feed, read } = await openNote(t);
  const path = 'Work/Renamed.md';
  await store.saveDraft(draft('Text mine', 1));
  await feed('A Text', changed(served, 'A Text').work, '1', path);
  await store.saveDraft(draft('A Text', 2));
  assert.deepEqual(await read(), ['A Text', false]);
  const opened = { ...draft('A Text', 3), baseRevisionId: 'head-1', path };
  assert.equal(await store.checkpoint(opened, null, version), null);
  const saved = await store.readFileSaveSnapshot(...note);
  assert.equal(saved.hasUncheckpointedDraft, false);
});

await test('the text that a person keeps does not undo a rename elsewhere', async (t) => {
  const { store, draft, feed } = await openNote(t);
  await store.saveDraft(draft('Text mine', 1));
  await feed('A Text', null, '1', 'Work/Renamed.md');
  assert.equal((await store.readCachedNote(...note))?.stale, true);
  await store.rebaseDraft('me', 'area', 'copy');
  const kept = await store.readCachedNote(...note);
  assert.deepEqual([kept?.path, kept?.text], ['Work/Renamed.md', 'Text mine']);
});

await test('a rename of this device stays while it waits', async (t) => {
  const own = async () => {
    const opened = await openNote(t);
    await opened.store.appendNoteWork(
      ...note,
      1,
      opened.change('Text a'),
      'copy',
    );
    return {
      ...opened,
      mine: { ...opened.draft('Text a', 1), path: 'Mine.md' },
    };
  };
  const pathNow = async (store: LocalStore) => [
    (await store.readCachedNote(...note))?.path,
    (await store.readFileSaveSnapshot(...note)).path,
    (await store.listLocalFiles('me', 'area'))[0]?.path,
  ];
  const stays = ['Mine.md', 'Mine.md', 'Mine.md'];
  const renamed = 'Work/Renamed.md';
  const drafted = await own();
  await drafted.store.saveDraft(drafted.mine);
  await drafted.feed('Text', null, '1', renamed);
  assert.deepEqual(await pathNow(drafted.store), stays);
  const queued = await own();
  const entry = await queued.store.checkpoint(queued.mine, null, version);
  assert.ok(entry);
  await queued.feed('Text', null, '1', renamed);
  assert.deepEqual(await pathNow(queued.store), stays);
  // A retry drops the parked save and writes its name and text again.
  await queued.store.discardQueueEntry('me', entry.input.mutationId);
  const again = await queued.store.checkpoint(
    { ...queued.mine, workingCopyId: 'again', baseRevisionId: 'head-1' },
    null,
    version,
  );
  assert.equal(again?.input.revisions[0]?.path, 'Mine.md');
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

for (const [name, theirs, seesAll, isStale] of [
  ['asks when another device added text', 'Text live', false, true],
  ['opens when its editor had that text', 'Text live', true, false],
  ['opens when no other device added text', 'Text', false, false],
] as const)
  await test(`a note with a new name and text that it could not store ${name}`, async (t) => {
    const { store, served, draft, change, feed } = await openNote(t);
    const work = change(theirs);
    const joined = applyDocumentUpdate(served, work);
    assert.ok(joined.ok);
    await store.saveDraft({
      ...draft('Mine', 1),
      seenVector: documentStateVector(seesAll ? joined.value.document : served),
    });
    if (theirs !== 'Text') await feed(theirs, work, '0');
    const [rename] = await store.moveFiles('me', 'area', [
      { fileId: 'note', toPath: 'New.md' },
    ]);
    assert.ok(rename);
    await store.acknowledge('me', [acceptedAt(rename, 'New.md')]);
    const cached = await store.readCachedNote(...note);
    assert.equal(cached?.stale, isStale);
    assert.equal(cached.text, 'Mine');
    assert.equal(cached.acceptedText, isStale ? theirs : null);
  });

/** A note with a new name, a draft that could not reach it and text of another device. */
async function keptApart(t: TestContext, states: Partial<Draft> = {}) {
  const opened = await openNote(t, '二つのテント');
  const { store, served, draft, change, feed } = opened;
  await store.saveDraft({
    ...draft('二つのテントとストーブ', 1),
    seenVector: documentStateVector(served),
    ...states,
  });
  await feed('水と二つのテント', change('水と二つのテント'), '0');
  const [rename] = await store.moveFiles('me', 'area', [
    { fileId: 'note', toPath: 'New.md' },
  ]);
  assert.ok(rename);
  await store.acknowledge('me', [acceptedAt(rename, 'New.md')]);
  return opened;
}

for (const isKept of [true, false])
  await test(`the choice of two texts ends with ${isKept ? 'the text of this device' : 'the saved version'}`, async (t) => {
    const { store, change, feed } = await keptApart(t);
    if (isKept) await store.rebaseDraft('me', 'area', 'copy');
    else {
      const expected = await store.readDraft('me', 'area', 'copy');
      assert.ok(expected);
      await store.dropDraft('me', 'area', 'copy', {
        expected,
        recoveryId: 'kept',
        text: '二つのテントとストーブ',
      });
    }
    const cached = await store.readCachedNote(...note);
    assert.equal(cached?.stale, false);
    assert.equal(
      cached.text,
      isKept ? '二つのテントとストーブ' : '水と二つのテント',
    );
    assert.equal(cached.path, 'New.md');
    const kept = await store.recover('me', 'area');
    assert.deepEqual(
      kept.map(({ text }) => text),
      isKept ? [] : ['二つのテントとストーブ'],
    );
    if (!isKept) return;
    await feed('水と地図と二つのテント', change('水と地図と二つのテント'), '1');
    assert.equal((await store.readCachedNote(...note))?.stale, true);
  });

await test('the choice shows the text of the document, also when no version has it', async (t) => {
  const { store, change } = await keptApart(t);
  const work = change('水と二つのテント。地図');
  await store.appendNoteWork('me', 'area', 'note', 1, work, 'tab');
  const cached = await store.readCachedNote(...note);
  assert.equal(cached?.stale, true);
  assert.equal(cached.draftText, '二つのテントとストーブ');
  assert.equal(cached.acceptedText, '水と二つのテント。地図');
});

await test('a text that arrives after the choice asks again, also with no new version', async (t) => {
  const { store, change } = await keptApart(t);
  await store.rebaseDraft('me', 'area', 'copy');
  const work = change('水と地図と二つのテント');
  await store.appendNoteWork('me', 'area', 'note', 1, work, 'tab');
  const cached = await store.readCachedNote(...note);
  assert.equal(cached?.stale, true);
  assert.equal(cached.acceptedText, '水と地図と二つのテント');
});

await test('an open that wrote its words and not its draft asks nothing at the next open', async (t) => {
  const { store, served, draft, change } = await openNote(t);
  const seenVector = documentStateVector(served);
  await store.saveDraft({ ...draft('Text mine', 1), seenVector });
  await store.mergeNoteWork(...note, 1, change('Text mine'));
  const cached = await store.readCachedNote(...note);
  assert.equal(cached?.stale, false);
  assert.equal(cached.text, 'Text mine');
});

for (const [name, seenVector] of [
  ['an empty', new Uint8Array()],
  ['a cut', new Uint8Array([3, 200, 200])],
] as const)
  await test(`a draft with ${name} state of its editor opens, and asks for the text that it lacks`, async (t) => {
    const { store } = await keptApart(t, { seenVector });
    const cached = await store.readCachedNote(...note);
    assert.equal(cached?.stale, true);
    assert.equal(cached.text, '二つのテントとストーブ');
  });

await test('a draft that the document holds asks nothing', async (t) => {
  const served = startDocument('');
  const { store } = await keptApart(t, {
    documentVector: documentStateVector(served),
  });
  const cached = await store.readCachedNote(...note);
  assert.equal(cached?.stale, false);
  assert.equal(cached.text, '水と二つのテント');
});

await test('a note in Trash asks nothing', async (t) => {
  const { store } = await keptApart(t);
  await store.trashFiles('me', 'area', ['note']);
  const cached = await store.readCachedNote(...note);
  assert.equal(cached?.deleted, true);
  assert.equal(cached.stale, false);
});

/** A note whose new name waits while a second tab keeps words that it could not store. */
async function secondTab(t: TestContext) {
  const opened = await openNote(t);
  const { store, served, draft } = opened;
  const [rename] = await store.moveFiles('me', 'area', [
    { fileId: 'note', toPath: 'New.md' },
  ]);
  assert.ok(rename);
  await store.saveDraft({
    ...draft('Text mine', 1),
    workingCopyId: 'tab',
    knownPath: 'Plan.md',
    seenVector: documentStateVector(served),
  });
  await store.acknowledge('me', [acceptedAt(rename, 'New.md')]);
  return opened;
}

await test('the words of a second tab stay on the screen after the new name', async (t) => {
  const { store } = await secondTab(t);
  const cached = await store.readCachedNote(...note);
  assert.equal(cached?.stale, false);
  assert.equal(cached.workingCopyId, 'tab');
  assert.equal(cached.text, 'Text mine');
  assert.equal(cached.path, 'New.md');
});

await test('the words of a second tab become a version with the new name', async (t) => {
  const { store, served, draft, change } = await secondTab(t);
  const cached = await store.readCachedNote(...note);
  assert.ok(cached);
  const work = change(cached.text);
  await store.appendNoteWork(...note, 1, work, 'tab');
  const { path, baseRevisionId } = cached;
  await store.checkpoint(
    {
      ...draft(cached.text, 2),
      workingCopyId: 'tab',
      path,
      baseRevisionId,
    },
    null,
    version,
  );
  const { sent } = await sentOver(store, served);
  assert.equal(sent.text, 'Text mine');
  assert.equal(sent.path, 'New.md');
});

await test('the words of a second tab open under the name that another device gave', async (t) => {
  const { store, change, draft } = await openNote(t);
  const path = 'Work/Renamed.md';
  await store.appendNoteWork(...note, 1, change('Text a'), 'copy');
  const entry = await store.checkpoint(draft('Text a', 1), null, version);
  const held = await store.readNoteDocument(...note);
  assert.ok(entry && held);
  await store.saveDraft({
    ...draft('Text a mine', 1),
    workingCopyId: 'tab',
    knownPath: 'Plan.md',
    seenVector: documentStateVector(held.bytes),
  });
  await store.acknowledge('me', [acceptedAt(entry, path)]);
  const cached = await store.readCachedNote(...note);
  assert.equal(cached?.text, 'Text a mine');
  assert.equal(cached.path, path);
});

await test('a second tab that lacks later text asks, and does not remove it', async (t) => {
  const { store, change } = await secondTab(t);
  await store.appendNoteWork(...note, 1, change('Text later'), 'copy');
  const cached = await store.readCachedNote(...note);
  assert.equal(cached?.stale, true);
  assert.equal(cached.acceptedText, 'Text later');
  assert.equal(cached.draftText, 'Text mine');
});
