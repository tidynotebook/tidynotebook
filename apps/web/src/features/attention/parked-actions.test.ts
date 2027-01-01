import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { contentDigest } from '@tidynotebook/core';
import { openBoundNote } from '@tidynotebook/editor';
import {
  openLocalStore,
  readDocumentText,
  startDocument,
} from '@tidynotebook/storage-browser';
import {
  LocalStorageError,
  type LocalAcceptedFile,
  type LocalStore,
  type QueueEntry,
} from '@tidynotebook/sync';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { parkedSaves, type ParkedSave } from '../../lib/parked-saves.ts';
import { findWaitingWork } from '../../lib/waiting-words.ts';
import {
  discardParked,
  keepParkedAsNote,
  noteStays,
  retryParked,
  retryWords,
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
      removeRecovery: done('remove kept text'),
      takeParked: () => Promise.resolve({ kind: 'text' }),
      restoreFile: () => Promise.resolve(null),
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

await test('Discard and Save as new note give up the refused name of the note', async () => {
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
      removeRecovery: nothing,
      takeParked: () => Promise.resolve({ kind: 'text' }),
      restoreFile: () => Promise.resolve(null),
      trashFiles: () => Promise.resolve([]),
    },
  };
  const parked = { ...save, mutationId: 'mutation-one' };
  await discardParked(place, parked);
  await keepParkedAsNote(place, parked);
  assert.deepEqual(names, ['drop', 'drop']);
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
        removeRecovery: nothing,
        takeParked: () => Promise.resolve({ kind: 'text' }),
        restoreFile: () => Promise.resolve(null),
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
  /** Types `text` after the last words and keeps it in no version. */
  const type = async (text: string) => {
    const held = await store.readNoteDocument(...area, 'note');
    const editor = openBoundNote(held?.bytes ?? served, text);
    editor.release();
    assert.ok(editor.startWork);
    await store.appendNoteWork(...area, 'note', 1, editor.startWork, 'copy');
  };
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
    type,
    /** The version that the open editor writes of `text`. */
    save: async (text: string) => {
      await type(text);
      const entry = await store.checkpoint(
        {
          accountId: 'me',
          workspaceId: 'area',
          workingCopyId: 'copy',
          fileId: 'note',
          baseRevisionId: 'head',
          text,
          path: 'Plan.md',
          deleted: false,
          sequence: 1,
        },
        null,
        { kind: 'document', epoch: 1 },
      );
      assert.ok(entry);
      return [entry];
    },
    /** The words of the document of the note. */
    words: async () => {
      const document = await store.readNoteDocument(...area, 'note');
      assert.ok(document);
      return readDocumentText(document.bytes);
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

await test('Retry of a refused restore brings the note back with its text', async (t) => {
  const { place, park, waiting, rows } = await heldNote(t);
  const { store } = place;
  await store.trashFiles('me', 'area', ['note']);
  const back = await store.restoreFile('me', 'area', 'note');
  const row = await park(back === null ? [] : [back]);
  await retryParked(place, row);
  assert.deepEqual(await waiting(), [
    ['Plan.md', true, ''],
    ['Plan.md', false, 'Text'],
  ]);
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

type HeldNote = Awaited<ReturnType<typeof heldNote>>;

/** Each kind of parked save whose work the note holds. */
const parkedKinds: readonly [
  string,
  (note: HeldNote) => Promise<readonly QueueEntry[]>,
][] = [
  [
    'move to Trash',
    ({ place }) => place.store.trashFiles('me', 'area', ['note']),
  ],
  [
    'name',
    ({ place }) =>
      place.store.moveFiles('me', 'area', [
        { fileId: 'note', toPath: 'New.md' },
      ]),
  ],
  ['save of words', ({ save }) => save('Text one')],
];

/** A store of an app that stops after its first `writes` writes. */
function stopsAfter(store: LocalStore, writes: number): LocalStore {
  let left = writes;
  const isWrite = (key: string | symbol): boolean =>
    [
      'checkpoint',
      'discardQueueEntry',
      'dropDraft',
      'removeRecovery',
      'restoreFile',
      'takeParked',
      'trashFiles',
    ].includes(String(key));
  return new Proxy(store, {
    get: (target, key) => {
      const value: unknown = Reflect.get(target, key);
      if (typeof value !== 'function') return value;
      if (!isWrite(key)) return value.bind(target);
      return (...args: unknown[]): unknown => {
        left -= 1;
        return left < 0
          ? Promise.reject(new LocalStorageError('quota', 'full'))
          : value.apply(target, args);
      };
    },
  });
}

for (const [name, change] of parkedKinds)
  for (const writes of [0, 1, 2])
    await test(`a Retry of a refused ${name} that stops after ${writes} writes loses no later words`, async (t) => {
      const note = await heldNote(t);
      const { place, park, type, waiting, words } = note;
      const { store } = place;
      const row = await park(await change(note));
      const later = `${row.text === 'Text one' ? 'Text one' : 'Text'} and later words`;
      await type(later);
      const stopping = { ...place, store: stopsAfter(store, writes) };
      await retryParked(stopping, row).catch(() => null);
      assert.equal(await words(), later);

      // The person presses Retry again while the row is on the screen.
      await retryParked(place, row);
      assert.equal(await words(), later);
      for (const [, deleted, text] of await waiting())
        assert.equal(text, deleted ? '' : later);
      const isSent = (await waiting()).length > 0;
      const marked = await store.waitingWords('me', 'area');
      assert.ok(isSent || marked.some(({ sendsAtStart }) => sendsAtStart));
    });

for (const [name, change] of parkedKinds)
  await test(`a second press of Retry of a refused ${name} writes nothing`, async (t) => {
    const note = await heldNote(t);
    const { place, park, type, waiting, words, rows } = note;
    const row = await park(await change(note));
    const later = `${row.text === 'Text one' ? 'Text one' : 'Text'} and later words`;
    await type(later);
    const answers = await Promise.all([
      retryParked(place, row),
      retryParked(place, row),
    ]);
    assert.deepEqual(answers.toSorted(), ['gone', 'queued']);
    assert.equal(await retryParked(place, row), 'gone');
    assert.equal(await words(), later);
    assert.equal((await waiting()).length, 1);
    assert.equal(await rows(), 0);
  });

await test('a Retry of words that the note lacks keeps them until they are saved', async (t) => {
  const note = await heldNote(t);
  const { place, park, waiting, words, rows } = note;
  const { store } = place;
  const row = await park(await note.save('Text one'));
  // The server gives the note a new generation without the refused words.
  await store.applyRemoteChanges(
    'me',
    'area',
    [
      {
        file: {
          fileId: 'note',
          path: 'Plan.md',
          fileKind: 'note',
          deleted: false,
          revisionId: 'restored',
          digest: await contentDigest('Restored'),
          text: 'Restored',
          document: {
            kind: 'document',
            bytes: startDocument('Restored'),
            epoch: 2,
          },
        },
        purgedFileId: null,
      },
    ],
    '1',
    null,
  );
  assert.equal(await words(), 'Restored');
  const stopping = { ...place, store: stopsAfter(store, 1) };
  await assert.rejects(retryParked(stopping, row));
  assert.equal(await rows(), 1);

  assert.equal(await retryParked(place, row), 'gone');
  assert.deepEqual([await words(), await rows()], ['Restored', 1]);
  assert.equal(await keepParkedAsNote(place, row), 'Plan (recovered)');
  assert.deepEqual(
    (await waiting()).map(([, , text]) => text),
    ['Text one'],
  );
  assert.equal(await rows(), 0);
});

/** Brings the move to Trash of another device through the feed. */
const trashFromFeed = async (store: LocalStore): Promise<void> => {
  const file = {
    fileId: 'note',
    path: 'Plan.md',
    fileKind: 'note' as const,
    deleted: true,
    revisionId: 'trash',
    digest: await contentDigest(''),
    text: '',
    document: null,
  };
  const changes = [{ file, purgedFileId: null }];
  assert.ok(await store.applyRemoteChanges('me', 'area', changes, '9', null));
};

for (const [name, trash] of [
  [
    'the move to Trash waits in the queue',
    async (store: LocalStore) => {
      await store.trashFiles('me', 'area', ['note']);
    },
  ],
  [
    'the server has the move to Trash',
    async (store: LocalStore) => {
      const [entry] = await store.trashFiles('me', 'area', ['note']);
      assert.ok(entry);
      const { mutationId, revisions } = entry.input;
      await store.acknowledge('me', [
        {
          mutationId,
          revisionIds: revisions.map(({ id }) => id),
          cursor: '1',
          superseded: [],
          revisions: revisions.map((revision) => ({
            revisionId: revision.id,
            fileId: revision.fileId,
            parents: revision.parents,
            path: revision.path,
            deleted: true,
            digest: '',
            size: 0,
            actorAccountId: 'me',
            serverTime: revision.clientTime,
            message: null,
            epoch: 1,
            acceptedState: null,
            merged: false,
          })),
        },
      ]);
    },
  ],
] as const)
  await test(`Retry of refused words changes nothing while the note is in Trash: ${name}`, async (t) => {
    const { place, park, save, rows } = await heldNote(t);
    const { store } = place;
    const row = await park(await save('Text one'));
    await trash(store);
    const before = await store.pending('me', 'area');

    assert.deepEqual(await retryWords(place, row), {
      problem: 'The note is in Trash. Restore it, or select Save as new note.',
      done: '',
    });
    assert.deepEqual(await store.pending('me', 'area'), before);
    assert.equal(await rows(), 1);
    const noOpenNote = { save: async () => {}, unwritten: () => false };
    assert.equal(
      await findWaitingWork(store, place, false, noOpenNote),
      'unsent',
    );

    assert.equal(await keepParkedAsNote(place, row), 'Plan (recovered)');
    const last = (await store.pending('me', 'area')).at(-1)?.input.revisions[0];
    assert.ok(last);
    assert.notEqual(last.fileId, 'note');
    assert.equal(
      await store.readRevisionText('me', 'area', last.id),
      'Text one',
    );
    assert.equal(await rows(), 0);
  });

for (const [what, typed, sent] of [
  ['the words', 'Text one', ['Plan.md', false, 'Text one']],
  ['the name', null, ['New.md', false, 'Text']],
] as const)
  await test(`Retry sends ${what} of a note that another device moved to Trash only after a restore`, async (t) => {
    const { place, park, save, waiting, rows } = await heldNote(t);
    const { store } = place;
    const row = await park(
      typed === null
        ? await store.moveFiles('me', 'area', [
            { fileId: 'note', toPath: 'New.md' },
          ])
        : await save(typed),
    );
    await trashFromFeed(store);
    assert.deepEqual(await retryWords(place, row), {
      problem: 'The note is in Trash. Restore it, or select Save as new note.',
      done: '',
    });
    assert.equal(await rows(), 1);

    await store.restoreFile('me', 'area', 'note');
    assert.deepEqual(await retryWords(place, row), {
      problem: null,
      done: `The save of ${row.name} is queued again.`,
    });
    const saves = await waiting();
    assert.deepEqual(saves.at(-1), sent);
    const [restore] = await store.pending('me', 'area');
    assert.equal(restore?.input.revisions[0]?.restoredFrom, 'trash');
    assert.equal(await rows(), 0);
  });

await test('Retry of kept text with no save says that the note is in Trash', async (t) => {
  const { place, park, save } = await heldNote(t);
  const { store } = place;
  const row = await park(await save('Text one'));
  await trashFromFeed(store);
  const kept = { ...row, mutationId: null };
  assert.equal(await retryParked(place, kept), 'trashed');
});

await test('Retry of refused words sends them while the restore of the note waits', async (t) => {
  const { place, park, save, waiting, words, rows } = await heldNote(t);
  const { store } = place;
  const row = await park(await save('Text one'));
  await store.trashFiles('me', 'area', ['note']);
  await store.restoreFile('me', 'area', 'note');
  await trashFromFeed(store);
  assert.equal((await retryWords(place, row)).problem, null);
  assert.equal(await words(), 'Text one');
  assert.deepEqual((await waiting()).at(-1), ['Plan.md', false, 'Text one']);
  assert.equal(await rows(), 0);
});
