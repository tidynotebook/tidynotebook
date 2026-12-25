/** A note that comes back from Trash on a device with no connection. */
import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { IDBFactory, IDBKeyRange, IDBObjectStore } from 'fake-indexeddb';
import { contentDigest } from '@tidynotebook/core';
import {
  documentStateVector,
  encodeDocumentDelta,
  readDocumentText,
  replaceDocumentText,
  startDocument,
} from '@tidynotebook/note-document';
import {
  isLocalStorageError,
  type Draft,
  type QueueEntry,
} from '@tidynotebook/sync';
import { openLocalStore } from './index.ts';

const place = ['me', 'area'] as const;
const note = [...place, 'note'] as const;

/** The note `Plan.md` with one text, which the server holds. */
async function heldNote(t: TestContext, text = 'Text') {
  const indexedDB = new IDBFactory();
  const open = async () => {
    const store = await openLocalStore('https://notes.example.test', {
      indexedDB,
      IDBKeyRange,
    });
    t.after(() => store.close());
    return store;
  };
  const store = await open();
  let mine = startDocument(text);
  let sequence = 0;
  let cursor = 0;
  await store.cacheServerNote(...place, {
    fileId: 'note',
    path: 'Plan.md',
    kind: 'note',
    revisionId: 'head',
    digest: await contentDigest(text),
    text,
    document: mine,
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
  const type = async (text: string): Promise<void> => {
    const next = replaceDocumentText(mine, text);
    assert.ok(next.ok);
    const { document } = next.value;
    const work = encodeDocumentDelta(document, documentStateVector(mine));
    mine = document;
    await store.appendNoteWork(...note, 1, work, 'copy');
  };
  const accept = async ({ input }: QueueEntry): Promise<void> => {
    const revisions = await Promise.all(
      input.revisions.map(async (revision) => ({
        revisionId: revision.id,
        fileId: revision.fileId,
        parents: revision.parents,
        path: revision.path,
        deleted: revision.deleted,
        digest: await contentDigest(
          (await store.readRevisionText(...place, revision.id)) ?? '',
        ),
        size: 1,
        actorAccountId: 'me',
        serverTime: revision.clientTime,
        message: revision.message,
        epoch: 1,
        acceptedState: null,
        merged: false,
      })),
    );
    await store.acknowledge('me', [
      {
        mutationId: input.mutationId,
        revisionIds: revisions.map(({ revisionId }) => revisionId),
        cursor: String((cursor += 1)),
        superseded: [],
        revisions,
      },
    ]);
  };
  const trash = async (): Promise<QueueEntry> => {
    const [entry] = await store.trashFiles(...place, ['note']);
    return entry ?? assert.fail('The note is not in Trash.');
  };
  const restore = async (): Promise<QueueEntry> =>
    (await store.restoreFile(...note)) ?? assert.fail('Nothing came back.');
  /** Types a text in the open note and saves it as a version. */
  const save = async (words: string, baseRevisionId: string) => {
    await type(words);
    const saved = await store.checkpoint(
      { ...draft(words), baseRevisionId },
      null,
      { kind: 'document', epoch: 1 },
    );
    return saved ?? assert.fail('The words are in no save.');
  };
  const refuse = ({ input }: QueueEntry, errorCode = 'quota') =>
    store.markConflict('me', input.mutationId, { errorCode });
  const shown = async (from = store) => {
    const files = await from.listLocalFiles(...place);
    const file = files.find(({ fileId }) => fileId === 'note');
    const opened = await from.readCachedNote(...note);
    return [file?.path, file?.deleted, opened?.text];
  };
  const waiting = async () =>
    (await store.pending(...place)).flatMap(({ input }) =>
      input.revisions.map(({ id, parents, path, deleted, restoredFrom }) => ({
        id,
        path,
        deleted,
        restoredFrom,
        parents,
        head: input.expectedHeads['note'],
      })),
    );
  return {
    store,
    open,
    draft,
    type,
    accept,
    trash,
    restore,
    save,
    refuse,
    shown,
    waiting,
  };
}

const idOf = ({ input }: QueueEntry): string =>
  input.revisions[0]?.id ?? assert.fail('The save has no version.');

const isStale = (failure: unknown): boolean =>
  isLocalStorageError(failure) && failure.kind === 'stale';

await test('a deleted note comes back with its text and stays after a restart', async (t) => {
  const { open, accept, trash, restore, shown, waiting } = await heldNote(t);
  const deletion = await trash();
  await accept(deletion);
  const back = await restore();
  assert.deepEqual(await waiting(), [
    {
      id: idOf(back),
      path: 'Plan.md',
      deleted: false,
      restoredFrom: idOf(deletion),
      parents: [idOf(deletion)],
      head: idOf(deletion),
    },
  ]);
  assert.deepEqual(await shown(), ['Plan.md', false, 'Text']);
  assert.deepEqual(await shown(await open()), ['Plan.md', false, 'Text']);
});

await test('a restore follows a deletion that still waits', async (t) => {
  const { accept, trash, restore, waiting } = await heldNote(t);
  const deletion = await trash();
  const back = await restore();
  assert.deepEqual(
    (await waiting()).map(({ id, head, restoredFrom }) => [
      id,
      head,
      restoredFrom,
    ]),
    [
      [idOf(deletion), 'head', null],
      [idOf(back), 'head', idOf(deletion)],
    ],
  );
  await accept(deletion);
  assert.deepEqual(
    (await waiting()).map(({ id, head }) => [id, head]),
    [[idOf(back), idOf(deletion)]],
  );
});

await test('the save state tells that the server does not have the restore', async (t) => {
  const { store, accept, trash, restore } = await heldNote(t);
  const awaits = async () =>
    (await store.readFileSaveSnapshot(...note)).awaitsRestore;
  assert.equal(await awaits(), false);
  const deletion = await trash();
  const back = await restore();
  assert.equal(await awaits(), true);
  await accept(deletion);
  assert.equal(await awaits(), true);
  await accept(back);
  assert.equal(await awaits(), false);
});

await test('words of before the deletion and after the restore both go', async (t) => {
  const { store, draft, type, accept, trash, restore, shown } =
    await heldNote(t);
  await type('Text before');
  await store.saveDraft(draft('Text before'));
  await trash();
  const back = await restore();
  assert.equal(
    await store.readRevisionText(...place, idOf(back)),
    'Text before',
  );
  await type('Text before and after');
  const later = await store.checkpoint(
    { ...draft('Text before and after'), baseRevisionId: idOf(back) },
    null,
    { kind: 'document', epoch: 1 },
  );
  assert.deepEqual(later?.input.revisions[0]?.parents, [idOf(back)]);
  for (const entry of await store.pending(...place)) await accept(entry);
  assert.deepEqual(await store.pending(...place), []);
  assert.deepEqual(await shown(), ['Plan.md', false, 'Text before and after']);
});

for (const action of ['a restore', 'a move'] as const)
  await test(`a page that only opens a note after ${action} writes no version`, async (t) => {
    const { store, draft, type, trash, restore, waiting } = await heldNote(t);
    let path = 'Plan.md';
    if (action === 'a move') {
      path = 'Moved.md';
      await store.moveFiles(...place, [{ fileId: 'note', toPath: path }]);
    } else {
      await trash();
      await restore();
    }
    const before = await waiting();
    const baseRevisionId = before.at(-1)?.id ?? null;
    const save = (text: string) =>
      store.checkpoint({ ...draft(text), path, baseRevisionId }, null, {
        kind: 'document',
        epoch: 1,
      });
    assert.equal(await save('Text'), null);
    assert.deepEqual(await waiting(), before);
    await type('Text and words');
    assert.notEqual(await save('Text and words'), null);
  });

await test('a restore that cannot write its save changes nothing', async (t) => {
  const { store, accept, trash, shown, waiting } = await heldNote(t);
  await accept(await trash());
  const versions = await store.listCheckpoints(...note);
  const add = t.mock.method(IDBObjectStore.prototype, 'add');
  // The restore adds its version first and its queued save after it.
  add.mock.mockImplementationOnce(() => {
    throw new DOMException('No space is left.', 'QuotaExceededError');
  }, 1);
  await assert.rejects(store.restoreFile(...note));
  assert.equal(add.mock.callCount(), 2);
  t.mock.restoreAll();
  assert.deepEqual((await shown()).slice(0, 2), ['Plan.md', true]);
  assert.deepEqual(await waiting(), []);
  assert.deepEqual(await store.listCheckpoints(...note), versions);
});

await test('a second restore writes nothing', async (t) => {
  const { store, accept, trash, restore, waiting } = await heldNote(t);
  await accept(await trash());
  const back = await restore();
  assert.equal(await store.restoreFile(...note), null);
  await accept(back);
  assert.equal(await store.restoreFile(...note), null);
  assert.deepEqual(await waiting(), []);
});

await test('two tabs that restore a note at the same time bring it back one time', async (t) => {
  const { store, open, accept, trash, shown, waiting } = await heldNote(t);
  await accept(await trash());
  const tab = await open();
  const answers = await Promise.all([
    store.restoreFile(...note),
    tab.restoreFile(...note),
  ]);
  assert.equal(answers.filter((entry) => entry !== null).length, 1);
  assert.equal((await waiting()).length, 1);
  assert.deepEqual(await shown(), ['Plan.md', false, 'Text']);
});

for (const isSent of [false, true])
  await test(`a restore ends the deletion that closed another tab, sent: ${isSent}`, async (t) => {
    const { store, draft, accept, trash, restore, waiting } = await heldNote(t);
    const deletion = await trash();
    if (isSent) await accept(deletion);
    await store.saveDraft({
      ...draft('Text of the tab'),
      workingCopyId: 'tab',
      knownPath: 'Plan.md',
    });
    const back = await restore();
    const wait = (await waiting()).find(({ id }) => id === idOf(back));
    assert.equal(wait?.restoredFrom, idOf(deletion));
    assert.deepEqual(wait.parents, [idOf(deletion)]);
    if (!isSent) await accept(deletion);
    await accept(back);
    const left = await store.readDraft(...place, 'tab');
    assert.equal(left?.text, 'Text of the tab');
  });

for (const [name, path, restored] of [
  ['keeps a newer name', 'Plan.md', 'New.md'],
  ['takes the name of that tab', 'Trip.md', 'Trip.md'],
] as const)
  await test(`a restore after the close of another tab ${name}`, async (t) => {
    const { store, draft, accept, trash, restore, shown } = await heldNote(t);
    const [renamed] = await store.moveFiles(...place, [
      { fileId: 'note', toPath: 'New.md' },
    ]);
    assert.ok(renamed);
    await accept(renamed);
    await trash();
    await store.saveDraft({
      ...draft('Text'),
      workingCopyId: 'tab',
      path,
      knownPath: 'Plan.md',
    });
    await restore();
    assert.deepEqual(await shown(), [restored, false, 'Text']);
  });

await test('a restore follows a deletion that another tab made meanwhile', async (t) => {
  const { store, open, accept, trash, shown, waiting } = await heldNote(t);
  await accept(await trash());
  const tab = await open();
  const digest = crypto.subtle.digest.bind(crypto.subtle);
  let isFirst = true;
  t.mock.method(
    crypto.subtle,
    'digest',
    async (...args: Parameters<typeof digest>) => {
      if (isFirst) {
        isFirst = false;
        await tab.restoreFile(...note);
        await tab.trashFiles(...place, ['note']);
      }
      return digest(...args);
    },
  );
  const back = await store.restoreFile(...note);
  assert.ok(back);
  const [, second] = await waiting();
  assert.equal(second?.deleted, true);
  assert.deepEqual(back.input.revisions[0]?.parents, [second.id]);
  assert.equal(back.input.revisions[0]?.restoredFrom, second.id);
  assert.deepEqual(await shown(), ['Plan.md', false, 'Text']);
});

for (const isDeletedForGood of [true, false])
  await test(`words stay when a Retry of a restore stops, and the note is deleted for good: ${isDeletedForGood}`, async (t) => {
    const { store, accept, trash, restore, save, refuse, shown } =
      await heldNote(t);
    await accept(await trash());
    const back = await restore();
    await refuse(back);
    const later = await save('Text and words', idOf(back));
    await refuse(later);
    await store.takeParked(...place, {
      mutationId: later.input.mutationId,
      fileId: 'note',
      recoveryId: 'none',
    });
    if (isDeletedForGood) {
      await store.forgetPurgedFiles(...place, ['note']);
      assert.deepEqual(
        (await store.recover(...place)).map(({ text }) => text),
        ['Text and words'],
      );
    } else {
      await restore();
      assert.deepEqual(await shown(), ['Plan.md', false, 'Text and words']);
    }
  });

await test('a restore takes a free name beside a note of this device', async (t) => {
  const { store, draft, trash, restore, shown } = await heldNote(t);
  await trash();
  await store.checkpoint(
    {
      ...draft('Other'),
      fileId: 'other',
      workingCopyId: 'other',
      baseRevisionId: null,
      path: 'plan.md',
    },
    null,
    'text',
  );
  await restore();
  assert.deepEqual(await shown(), ['Plan (restored).md', false, 'Text']);
});

await test('only the server restores a note whose text is not on this device', async (t) => {
  const { store } = await heldNote(t);
  const file = {
    fileId: 'elsewhere',
    path: 'Elsewhere.md',
    fileKind: 'note' as const,
    deleted: true,
    revisionId: 'deletion',
    digest: await contentDigest(''),
    text: '',
    document: {
      kind: 'update' as const,
      bytes: encodeDocumentDelta(
        startDocument(''),
        documentStateVector(startDocument('')),
      ),
      epoch: 1,
    },
  };
  const from = await store.readCursor(...place);
  await store.applyRemoteChanges(
    ...place,
    [{ file, purgedFileId: null }],
    '1',
    from,
  );
  await assert.rejects(store.restoreFile(...place, 'elsewhere'), isStale);
  await assert.rejects(store.restoreFile(...place, 'unknown'), isStale);
});

await test('another account and another workspace cannot restore the note', async (t) => {
  const { store, accept, trash, shown } = await heldNote(t);
  await accept(await trash());
  await assert.rejects(store.restoreFile('other', 'area', 'note'), isStale);
  await assert.rejects(store.restoreFile('me', 'other', 'note'), isStale);
  assert.deepEqual((await shown()).slice(0, 2), ['Plan.md', true]);
});

for (const [name, refuse] of [
  ['left the queue', (store, id) => store.discardQueueEntry('me', id)],
  [
    'is parked',
    (store, id) => store.markConflict('me', id, { errorCode: 'unseen_work' }),
  ],
] satisfies readonly [
  string,
  (
    store: Awaited<ReturnType<typeof heldNote>>['store'],
    id: string,
  ) => Promise<void>,
][])
  await test(`a restore is a usual save when its refused deletion ${name}`, async (t) => {
    const { store, trash, restore, shown, waiting } = await heldNote(t);
    const deletion = await trash();
    const back = await restore();
    await refuse(store, deletion.input.mutationId);
    assert.deepEqual((await waiting()).at(-1), {
      id: idOf(back),
      path: 'Plan.md',
      deleted: false,
      restoredFrom: null,
      parents: ['head'],
      head: 'head',
    });
    assert.deepEqual(await shown(), ['Plan.md', false, 'Text']);
    // The restore already took the deletion back, so nobody must decide on it.
    assert.deepEqual(await store.listLocalConflicts(...place), []);
  });

for (const action of ['Discard', 'Retry'] as const)
  for (const order of ['before', 'after'] as const)
    await test(`${action} works for words typed ${order} the refusal of a restore`, async (t) => {
      const { store, accept, trash, restore, save, refuse, shown, waiting } =
        await heldNote(t);
      const deletion = await trash();
      await accept(deletion);
      const back = await restore();
      if (order === 'after') await refuse(back);
      const later = await save('Text and words', idOf(back));
      if (order === 'before') await refuse(back);
      const next = (await waiting()).at(-1);
      assert.deepEqual(
        [next?.parents, next?.restoredFrom],
        [[idOf(deletion)], idOf(deletion)],
      );
      await refuse(later);
      const { mutationId } = later.input;
      assert.deepEqual(
        (await store.listLocalConflicts(...place)).map(
          (conflict) => conflict.mutationId,
        ),
        [mutationId],
      );
      if (action === 'Discard')
        await store.discardQueueEntry('me', mutationId, 'drop');
      else
        assert.deepEqual(
          await store.takeParked(...place, {
            mutationId,
            fileId: 'note',
            recoveryId: 'none',
          }),
          { kind: 'restore' },
        );
      assert.deepEqual((await shown()).slice(0, 2), ['Plan.md', true]);
      assert.deepEqual(await waiting(), []);
      await restore();
      assert.deepEqual(await shown(), ['Plan.md', false, 'Text and words']);
    });

await test('a refused save that was on its way stays a restore', async (t) => {
  const { store, accept, trash, restore, save, refuse, shown } =
    await heldNote(t);
  await accept(await trash());
  const back = await restore();
  const later = await save('Text and words', idOf(back));
  await store.markSending('me', later.input.mutationId, 'digest');
  await refuse(back);
  await refuse(later);
  await store.discardQueueEntry('me', later.input.mutationId, 'drop');
  assert.deepEqual((await shown()).slice(0, 2), ['Plan.md', true]);
});

for (const order of ['before', 'after'] as const)
  await test(`a rename ${order} the refusal of a restore brings the note back`, async (t) => {
    const { store, accept, trash, restore, refuse, shown, waiting } =
      await heldNote(t);
    const deletion = await trash();
    await accept(deletion);
    const back = await restore();
    const move = () =>
      store.moveFiles(...place, [{ fileId: 'note', toPath: 'Moved.md' }]);
    if (order === 'before') await move();
    await refuse(back);
    if (order === 'after') await move();
    assert.equal((await waiting()).at(-1)?.restoredFrom, idOf(deletion));
    assert.deepEqual(
      await store.takeParked(...place, {
        mutationId: back.input.mutationId,
        fileId: 'note',
        recoveryId: 'none',
      }),
      { kind: 'restore' },
    );
    assert.equal(await store.restoreFile(...note), null);
    assert.deepEqual(await shown(), ['Moved.md', false, 'Text']);
    assert.deepEqual(
      (await waiting()).map(({ path, restoredFrom }) => [path, restoredFrom]),
      [['Moved.md', idOf(deletion)]],
    );
  });

await test('an empty note comes back', async (t) => {
  const { accept, trash, restore, shown } = await heldNote(t, '');
  await accept(await trash());
  await restore();
  assert.deepEqual(await shown(), ['Plan.md', false, '']);
});

await test('a live note takes no choice to delete it for good', async (t) => {
  const { store, accept, trash, restore, refuse } = await heldNote(t);
  const choose = () =>
    store.setDeletedHere(...place, ['note', 'elsewhere'], true);
  assert.deepEqual(await choose(), ['elsewhere']);
  const deletion = await trash();
  assert.deepEqual(await choose(), ['elsewhere']);
  await accept(deletion);
  assert.deepEqual(await choose(), ['note', 'elsewhere']);
  const back = await restore();
  assert.deepEqual(await choose(), ['elsewhere']);
  await refuse(back);
  assert.deepEqual(await choose(), ['elsewhere']);
});

for (const action of ['Discard', 'Retry'] as const)
  await test(`${action} of a refused restore puts the note back in Trash`, async (t) => {
    const { store, accept, trash, restore, shown, waiting } = await heldNote(t);
    const deletion = await trash();
    await accept(deletion);
    const { mutationId } = (await restore()).input;
    await store.markConflict('me', mutationId, { errorCode: 'quota' });
    if (action === 'Discard')
      await store.discardQueueEntry('me', mutationId, 'drop');
    else
      assert.deepEqual(
        await store.takeParked(...place, {
          mutationId,
          fileId: 'note',
          recoveryId: 'none',
        }),
        { kind: 'restore' },
      );
    assert.deepEqual((await shown()).slice(0, 2), ['Plan.md', true]);
    assert.deepEqual(await waiting(), []);
    await restore();
    assert.deepEqual(await shown(), ['Plan.md', false, 'Text']);
  });

await test('a refused name of a restored note changes in place', async (t) => {
  const { store, trash, restore, shown, waiting } = await heldNote(t);
  await trash();
  assert.equal(await store.renameUnsentNote(...note, 'Plan 2.md'), false);
  await restore();
  assert.equal(await store.renameUnsentNote(...note, 'Plan 2.md'), true);
  assert.deepEqual(
    (await waiting()).map(({ path }) => path),
    ['Plan.md', 'Plan 2.md'],
  );
  assert.deepEqual(await shown(), ['Plan 2.md', false, 'Text']);
});

await test('a restored note that is deleted for good leaves this device', async (t) => {
  const { store, accept, type, trash, restore, waiting } = await heldNote(t);
  await accept(await trash());
  // An earlier try to delete the note for good got no clear answer.
  await store.setDeletedHere(...place, ['note'], true);
  await restore();
  await type('Text and later words');
  await store.forgetPurgedFiles(...place, ['note']);
  assert.deepEqual(await waiting(), []);
  assert.deepEqual(await store.listLocalFiles(...place), []);
  assert.deepEqual(
    (await store.recover(...place)).map(({ text }) => text),
    ['Text and later words'],
  );
});

await test('the document keeps its identity', async (t) => {
  const { store, accept, trash, restore } = await heldNote(t);
  const before = await store.readNoteDocument(...note);
  await accept(await trash());
  await restore();
  const after = await store.readNoteDocument(...note);
  assert.ok(before && after);
  assert.equal(readDocumentText(after.bytes), 'Text');
  assert.deepEqual(
    [after.epoch, documentStateVector(after.bytes)],
    [before.epoch, documentStateVector(before.bytes)],
  );
});
