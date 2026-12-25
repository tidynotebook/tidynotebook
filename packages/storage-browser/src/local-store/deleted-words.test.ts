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
import type {
  Draft,
  LocalChange,
  LocalStore,
  ServerNote,
} from '@tidynotebook/sync';
import { IDBFactory, IDBKeyRange, IDBObjectStore } from 'fake-indexeddb';
import { openLocalStore } from './index.ts';

const place = ['me', 'area'] as const;
const note = [...place, 'note'] as const;
const version = { kind: 'document', epoch: 1 } as const;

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

const settled = <T>(request: IDBRequest<T>): Promise<T> =>
  new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(new Error('The request failed.'));
  });

const opened = async (indexedDB: IDBFactory): Promise<IDBDatabase> => {
  const [found] = await indexedDB.databases();
  return settled(indexedDB.open(found?.name ?? ''));
};

/** Gives each document the form that release v0.38.40 writes. */
async function writeAsOldRelease(indexedDB: IDBFactory): Promise<void> {
  const database = await opened(indexedDB);
  const table = database
    .transaction('documents', 'readwrite')
    .objectStore('documents');
  const rows: unknown[] = await settled(table.getAll());
  for (const stored of rows) {
    assert.ok(typeof stored === 'object' && stored !== null);
    const row: Record<string, unknown> = { ...stored };
    delete row['unversioned'];
    delete row['discarded'];
    assert.deepEqual(Object.keys(row).sort(), [
      'accountId',
      'acknowledgedVector',
      'appliedVector',
      'bytes',
      'epoch',
      'fileId',
      'serverOrigin',
      'workspaceId',
    ]);
    await settled(table.put(row));
  }
  database.close();
}

/** Each text that a table of the device still holds. */
async function textsOnDevice(indexedDB: IDBFactory): Promise<string> {
  const database = await opened(indexedDB);
  const parts: string[] = [];
  for (const name of database.objectStoreNames) {
    const table = database.transaction(name).objectStore(name);
    const rows: unknown = await settled(table.getAll());
    parts.push(
      JSON.stringify(rows, (_key, value: unknown) =>
        value instanceof Uint8Array ? new TextDecoder().decode(value) : value,
      ),
    );
  }
  database.close();
  return parts.join('\n');
}

/** A device that holds the note `Plan.md` with the text `Text`. */
async function device(t: TestContext) {
  const indexedDB = new IDBFactory();
  const open = async (): Promise<LocalStore> => {
    const opened = await openLocalStore('https://notes.example.test', {
      indexedDB,
      IDBKeyRange,
    });
    t.after(() => opened.close());
    return opened;
  };
  const store = await open();
  const served = startDocument('Text');
  let sequence = 0;
  const live = async (): Promise<ServerNote> => ({
    fileId: 'note',
    path: 'Plan.md',
    kind: 'note',
    revisionId: 'head',
    digest: await contentDigest('Text'),
    text: 'Text',
    document: served,
    epoch: 1,
  });
  await store.cacheServerNote(...place, await live());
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
  const type = async (text: string): Promise<Uint8Array> => {
    const held = await store.readNoteDocument(...note);
    assert.ok(held);
    const { work } = changed(held.bytes, text);
    await store.appendNoteWork(...note, 1, work, 'copy');
    return work;
  };
  const save = async (text: string): Promise<string> => {
    const entry = await store.checkpoint(draft(text), null, version);
    assert.ok(entry);
    return entry.input.mutationId;
  };
  const refuse = async (mutationId: string): Promise<void> => {
    const [entry] = await store.pending(...place);
    const revision = entry?.input.revisions[0];
    assert.ok(revision);
    await store.addRecovery(...place, {
      fileId: 'note',
      path: 'Plan.md',
      text: (await store.readRevisionText(...place, revision.id)) ?? '',
      reason: 'save_refused',
      code: 'quota',
      mutationId,
    });
    await store.markConflict('me', mutationId, { errorCode: 'quota' });
  };
  const feed = async (
    revisionId: string,
    text: string,
    work: Uint8Array | null,
    from: LocalStore = store,
  ): Promise<void> => {
    const file = {
      fileId: 'note',
      path: 'Plan.md',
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
      await from.applyRemoteChanges(
        ...place,
        [{ file, purgedFileId: null }],
        revisionId,
        await from.readCursor(...place),
      ),
    );
  };
  return {
    /** Adds a note of an old release whose bytes do not decode. */
    breakOldDocument: async (fileId: string): Promise<void> => {
      await store.cacheServerNote(...place, {
        ...(await live()),
        fileId,
        path: `${fileId}.md`,
      });
      const database = await opened(indexedDB);
      const table = database
        .transaction('documents', 'readwrite')
        .objectStore('documents');
      const rows: unknown[] = await settled(table.getAll());
      for (const row of rows)
        if (
          typeof row === 'object' &&
          row !== null &&
          'fileId' in row &&
          row.fileId === fileId
        )
          await settled(
            table.put({
              ...row,
              bytes: new Uint8Array([9, 9, 9]),
              unversioned: undefined,
            }),
          );
      database.close();
    },
    /** Leaves the note as an old release wrote it. */
    readInOldRelease: () => writeAsOldRelease(indexedDB),
    open,
    store,
    served,
    draft,
    type,
    save,
    refuse,
    feed,
    /** The server takes each deletion that waits. */
    acceptDeletions: async (): Promise<void> => {
      for (const { state, input } of await store.pending(...place)) {
        if (state === 'conflict') continue;
        assert.ok(input.revisions.every((revision) => revision.deleted));
        await store.acknowledge('me', [
          {
            mutationId: input.mutationId,
            revisionIds: input.revisions.map(({ id }) => id),
            cursor: '1',
            superseded: [],
            revisions: input.revisions.map((revision) => ({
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
      }
    },
    /** Brings the permanent deletion through the feed. */
    deleted: async (from: LocalStore = store): Promise<void> => {
      assert.ok(
        await from.applyRemoteChanges(
          ...place,
          [{ file: null, purgedFileId: 'note' }],
          'gone',
          await from.readCursor(...place),
        ),
      );
    },
    /** The note as the server holds it. */
    live,
    /** Brings a full snapshot that names the note. */
    list: async (): Promise<void> => {
      const from = await store.readCursor(...place);
      const token = 'listed';
      const engine = 'engine';
      await store.stageSnapshot(
        ...place,
        token,
        ['head'],
        '8',
        from,
        engine,
        [],
      );
      await store.storeSnapshotRevision(...place, {
        ...(await live()),
        token,
        deleted: false,
        serverTime: null,
        document: served,
        epoch: 1,
      });
      await store.activateSnapshot(token);
    },
    /** Brings a full snapshot that does not name the note. */
    leaveOut: async (): Promise<void> => {
      const from = await store.readCursor(...place);
      await store.stageSnapshot(...place, 'token', [], '9', from, 'engine', []);
      await store.activateSnapshot('token');
    },
    kept: async () =>
      (await store.recover(...place)).map(({ path, reason, text, code }) => ({
        path,
        reason,
        text,
        code,
      })),
    onDevice: () => textsOnDevice(indexedDB),
    /**
     * Types `text` one key at a time in release v0.38.40, which folds the keys
     * into the document and notes nothing about them. Answers their work.
     */
    typeInOldRelease: async (text: string): Promise<Uint8Array> => {
      for (let count = 1; count < 64; count += 1)
        await type(`Text ${String(count)}`);
      await type(text);
      await writeAsOldRelease(indexedDB);
      const held = await store.readNoteDocument(...note);
      assert.ok(held);
      return encodeDocumentDelta(held.bytes, documentStateVector(served));
    },
  };
}

type Device = Awaited<ReturnType<typeof device>>;

const keptAs = (text: string) => [
  { path: 'Plan.md', reason: 'purged', text, code: null },
];

for (const [name, work] of [
  ['words with no version', (d: Device) => d.type('Text mine')],
  [
    'a queued save',
    async (d: Device) => {
      await d.type('Text mine');
      await d.save('Text mine');
    },
  ],
  [
    'a save that is on its way',
    async (d: Device) => {
      await d.type('Text mine');
      await d.store.markSending('me', await d.save('Text mine'), 'digest');
    },
  ],
  [
    'a refused save',
    async (d: Device) => {
      await d.type('Text mine');
      await d.refuse(await d.save('Text mine'));
    },
  ],
  [
    'a draft outside the document',
    (d: Device) => d.store.saveDraft(d.draft('Text mine')),
  ],
  [
    'many saves and a last key',
    async (d: Device) => {
      for (let end = 1; end <= 4; end += 1) {
        await d.type('Text mine'.slice(0, 5 + end));
        if (end < 4) await d.save('Text mine'.slice(0, 5 + end));
      }
    },
  ],
] as const)
  for (const news of ['feed', 'answer 410'] as const)
    await test(`a permanent deletion keeps one text: ${name}, ${news}`, async (t) => {
      const d = await device(t);
      await work(d);
      const heard: LocalChange[] = [];
      d.store.subscribe((change) => heard.push(change));
      if (news === 'feed') await d.deleted();
      else await d.store.forgetPurgedFiles(...place, ['note']);
      assert.deepEqual(await d.kept(), keptAs('Text mine'));
      assert.deepEqual(
        heard.map(({ kind, fileId }) => [kind, fileId]).slice(0, 2),
        [
          ['purge', 'note'],
          ['conflict', 'note'],
        ],
      );
      assert.deepEqual(await d.store.pending(...place), []);
      assert.deepEqual(await d.store.listAcceptedFiles(...place), []);
      assert.equal(await d.store.readNoteDocument(...note), null);
      assert.deepEqual(await d.store.waitingWords(...place), []);
    });

/** Opens the note with a draft that its document lacks, and then crashes. */
async function openWithOlderDraft(d: Device): Promise<void> {
  const { document, work } = changed(d.served, 'Text mine');
  await d.store.saveDraft(d.draft('Text mine'));
  await d.store.mergeNoteWork(...note, 1, work);
  const documentVector = documentStateVector(document);
  await d.store.saveDraft(d.draft('Text mine', { documentVector }));
}

for (const [origin, work] of [
  ['an old release', (d: Device) => d.typeInOldRelease('Text mine')],
  ['an older draft', openWithOlderDraft],
] as const) {
  for (const [name, between, text] of [
    ['nothing else', async () => {}, 'Text mine'],
    ['a full snapshot that leaves it out', (d) => d.leaveOut(), 'Text mine'],
    ['a full snapshot that names it', (d) => d.list(), 'Text mine'],
    [
      'a move to Trash here',
      async (d) => {
        await d.store.trashFiles(...place, ['note']);
      },
      'Text mine',
    ],
    [
      'a move to Trash here and a full snapshot that leaves it out',
      async (d) => {
        await d.store.trashFiles(...place, ['note']);
        await d.leaveOut();
      },
      'Text mine',
    ],
    [
      'a version of another person',
      (d) => d.feed('head-2', 'New Text', changed(d.served, 'New Text').work),
      'New Text mine',
    ],
    [
      'a version of another person and a full snapshot',
      async (d) => {
        await d.feed('head-2', 'New Text', changed(d.served, 'New Text').work);
        await d.leaveOut();
      },
      'New Text mine',
    ],
  ] as const satisfies readonly (readonly [
    string,
    (d: Device) => Promise<void>,
    string,
  ])[])
    await test(`words of ${origin} stay after ${name} and the deletion`, async (t) => {
      const d = await device(t);
      await work(d);
      await between(d);
      await d.store.forgetPurgedFiles(...place, ['note']);
      assert.deepEqual(
        (await d.kept()).map(({ reason, text: kept }) => [reason, kept]),
        [['purged', text]],
      );
      assert.equal(await d.store.readNoteDocument(...note), null);
    });

  await test(`the server has the words of ${origin}: nothing stays`, async (t) => {
    const d = await device(t);
    await work(d);
    const held = await d.store.readNoteDocument(...note);
    assert.ok(held);
    await d.feed(
      'head-2',
      'Text mine',
      encodeDocumentDelta(held.bytes, documentStateVector(d.served)),
    );
    const live = changed(held.bytes, 'Text mine live').work;
    if (origin === 'an older draft')
      await d.store.mergeNoteWork(...note, 1, live);
    await d.deleted();
    assert.deepEqual(await d.kept(), []);
  });
}

await test('a note that an old release only read keeps nothing', async (t) => {
  const d = await device(t);
  await d.typeInOldRelease('Text');
  await d.leaveOut();
  await d.deleted();
  assert.deepEqual(await d.kept(), []);
});

await test('a record has the last text and no earlier one', async (t) => {
  const d = await device(t);
  await d.type('Text abc');
  await d.save('Text abc');
  await d.type('Text one two');
  await d.store.saveDraft(d.draft('Text one', { workingCopyId: 'other' }));
  await d.deleted();
  assert.deepEqual(await d.kept(), keptAs('Text one two'));
});

await test('words of a draft and of the document are one record', async (t) => {
  const d = await device(t);
  await d.type('Text one');
  await d.store.saveDraft(d.draft('Text two', { workingCopyId: 'other' }));
  await d.deleted();
  assert.deepEqual(await d.kept(), keptAs('Text one\n\n---\n\nText two'));
});

for (const [name, behind] of [
  ['the device has the same text', async () => {}],
  [
    'the feed brought a newer version',
    (d: Device) =>
      d.feed('head-2', 'Text more', changed(d.served, 'Text more').work),
  ],
  [
    'live words of another device came before the feed',
    (d: Device) =>
      d.store.mergeNoteWork(...note, 1, changed(d.served, 'Text live').work),
  ],
  [
    'the server has the words of this device',
    async (d: Device) => {
      const work = await d.type('Text mine');
      await d.feed('head-2', 'Text mine', work);
    },
  ],
  [
    'the person opened the note and typed nothing',
    (d: Device) => d.store.saveDraft(d.draft('Text')),
  ],
  [
    'the person only moved the note',
    async (d: Device) => {
      await d.store.moveFiles(...place, [
        { fileId: 'note', toPath: 'Folder/Plan.md' },
      ]);
    },
  ],
  [
    'the person removed words and typed none',
    async (d: Device) => {
      await d.type('Te');
    },
  ],
  [
    'the note was open and moved before the feed brought a newer version',
    async (d: Device) => {
      await d.store.saveDraft(d.draft('Text'));
      await d.store.moveFiles(...place, [
        { fileId: 'note', toPath: 'Folder/Plan.md' },
      ]);
      await d.feed('head-2', 'Text more', changed(d.served, 'Text more').work);
    },
  ],
  [
    'the note went to Trash here before the feed brought a newer version',
    async (d: Device) => {
      await d.store.saveDraft(d.draft('Text', { deleted: true }));
      await d.feed('head-2', 'Text more', changed(d.served, 'Text more').work);
    },
  ],
  [
    'the person removed the own words again',
    async (d: Device) => {
      await d.type('Text mine');
      const held = await d.store.readNoteDocument(...note);
      assert.ok(held);
      const documentVector = documentStateVector(held.bytes);
      await d.store.saveDraft(d.draft('Text mine', { documentVector }));
      await d.type('Text');
    },
  ],
  [
    'the person removed the words of a refused save',
    async (d: Device) => {
      await d.type('Text mine');
      await d.refuse(await d.save('Text mine'));
      await d.type('Text');
    },
  ],
  [
    'the person removed the own words after a version of another person',
    async (d: Device) => {
      await wordsThenVersion(d);
      await d.type('New Text');
    },
  ],
  [
    'the server got the own words after a version of another person',
    async (d: Device) => {
      await wordsThenVersion(d);
      const held = await d.store.readNoteDocument(...note);
      assert.ok(held);
      const work = encodeDocumentDelta(
        held.bytes,
        documentStateVector(d.served),
      );
      await d.feed('head-3', 'New Text mine', work);
    },
  ],
  [
    'the only draft is blank',
    async (d: Device) => {
      await d.store.saveDraft(d.draft(' \n'));
    },
  ],
] as const)
  await test(`a permanent deletion keeps nothing: ${name}`, async (t) => {
    const d = await device(t);
    await behind(d);
    await d.deleted();
    assert.deepEqual(await d.kept(), []);
    assert.deepEqual(await d.store.listAcceptedFiles(...place), []);
  });

await test('a record has the live words of another device too, when this device typed more', async (t) => {
  const d = await device(t);
  await d.store.mergeNoteWork(...note, 1, changed(d.served, 'Text live').work);
  await d.type('Text live mine');
  await d.deleted();
  assert.deepEqual(await d.kept(), keptAs('Text live mine'));
});

/** Own words that wait, and then a version that another person saved. */
async function wordsThenVersion(d: Device): Promise<Uint8Array> {
  const { work } = changed(d.served, 'New Text');
  await d.type('Text mine');
  await d.feed('head-2', 'New Text', work);
  return work;
}

await test('a version of another person after the own words does not hide them', async (t) => {
  const d = await device(t);
  await wordsThenVersion(d);
  await d.deleted();
  assert.deepEqual(await d.kept(), keptAs('New Text mine'));
});

await test('own words stay after a version of another person, a full snapshot and the deletion', async (t) => {
  const d = await device(t);
  await wordsThenVersion(d);
  await d.leaveOut();
  await d.deleted();
  assert.deepEqual(
    (await d.kept()).map(({ reason, text }) => [reason, text]),
    [['purged', 'New Text mine']],
  );
});

await test('own words wait for the server after a version of another person, a full snapshot and a restore', async (t) => {
  const d = await device(t);
  const work = await wordsThenVersion(d);
  await d.leaveOut();
  await d.feed('back', 'New Text', work);
  const held = await d.store.readNoteDocument(...note);
  assert.equal(readDocumentText(held?.bytes ?? d.served), 'New Text mine');
  const [words] = await d.store.waitingWords(...place);
  assert.deepEqual(words, { fileId: 'note', sendsAtStart: true });
});

for (const [name, order] of [
  ['before the feed', ['choice', 'deletion']],
  ['and the answer never came', ['choice', 'deletion', 'again']],
] as const)
  await test(`the person deletes the note for good here ${name}: nothing stays`, async (t) => {
    const d = await device(t);
    await d.type('Text mine');
    await d.feed('trash', '', null);
    const tab = await d.open();
    await d.store.setDeletedHere(...place, ['note'], true);
    // The other tab reads the feed.
    await d.deleted(tab);
    if (order.length === 3) await d.deleted(tab);
    await d.store.forgetPurgedFiles(...place, ['note']);
    assert.deepEqual(await d.kept(), []);
    assert.doesNotMatch(await d.onDevice(), /mine|deleted-for-good/);
  });

for (const isInTrash of [true, false])
  await test(`a note takes the choice only when it is in Trash here, with a save that waited, in Trash: ${isInTrash}`, async (t) => {
    const d = await device(t);
    await d.type('Text mine');
    await d.save('Text mine');
    if (isInTrash) await d.feed('trash', '', null);
    assert.deepEqual(
      await d.store.setDeletedHere(...place, ['note'], true),
      isInTrash ? ['note'] : [],
    );
    await d.deleted();
    assert.deepEqual(await d.kept(), isInTrash ? [] : keptAs('Text mine'));
  });

for (const mover of ['this device', 'another device', null])
  await test(`a note with a refused save is deleted for good only when it is in Trash, moved by ${mover ?? 'nobody'}`, async (t) => {
    const d = await device(t);
    await d.type('Text mine');
    await d.refuse(await d.save('Text mine'));
    if (mover === 'this device') {
      await d.store.trashFiles(...place, ['note']);
      await d.acceptDeletions();
    } else if (mover !== null) await d.feed('trash', '', null);
    assert.deepEqual(
      await d.store.setDeletedHere(...place, ['note'], true),
      mover === null ? [] : ['note'],
    );
    await d.deleted();
    assert.deepEqual(
      (await d.kept()).map(({ text }) => text),
      mover === null ? ['Text mine'] : [],
    );
  });

await test('a device that takes no write still names the notes that are not in use', async (t) => {
  const d = await device(t);
  await d.type('Text mine');
  const twin = { fileId: 'twin', path: 'Twin.md' };
  await d.store.cacheServerNote(...place, { ...(await d.live()), ...twin });
  await d.feed('trash', '', null);
  const put = t.mock.method(IDBObjectStore.prototype, 'put', () => {
    throw new DOMException('The device is full.', 'QuotaExceededError');
  });
  assert.deepEqual(
    await d.store.setDeletedHere(...place, ['note', 'twin'], true),
    ['note'],
  );
  assert.ok(put.mock.callCount() > 0);
});

await test('a device that cannot read its notes answers no list', async (t) => {
  const d = await device(t);
  await d.feed('trash', '', null);
  t.mock.method(IDBObjectStore.prototype, 'get', () => {
    throw new DOMException('No read.', 'UnknownError');
  });
  await assert.rejects(d.store.setDeletedHere(...place, ['note'], true));
});

for (const [name, undo] of [
  [
    'the server refused it',
    (d: Device) => d.store.setDeletedHere(...place, ['note'], false),
  ],
  [
    'the feed brings a restore',
    (d: Device) => d.feed('back', 'Text', changed(d.served, 'Text').work),
  ],
  ['a full snapshot brings a restore', (d: Device) => d.list()],
  [
    'a read of the server brings a restore',
    async (d: Device) => d.store.cacheServerNote(...place, await d.live()),
  ],
] as const)
  await test(`a choice to delete here ends when ${name}`, async (t) => {
    for (const heardOfTrash of [true, false]) {
      const d = await device(t);
      if (heardOfTrash) await d.feed('trash', '', null);
      await d.store.setDeletedHere(...place, ['note'], true);
      await undo(d);
      await d.type('Text mine');
      // Another device moves the note to Trash again and deletes it.
      if (heardOfTrash) await d.feed('trash-2', '', null);
      await d.deleted();
      assert.deepEqual(await d.kept(), keptAs('Text mine'));
    }
  });

await test('the answer of the server removes each text of the notes', async (t) => {
  const d = await device(t);
  await d.type('Text mine');
  const twin = { fileId: 'twin', path: 'Twin.md' };
  await d.store.cacheServerNote(...place, { ...(await d.live()), ...twin });
  await d.store.trashFiles(...place, ['twin']);
  await d.acceptDeletions();
  await d.feed('trash', '', null);
  assert.deepEqual(
    await d.store.setDeletedHere(...place, ['note', 'twin'], true),
    ['note', 'twin'],
  );
  await d.store.forgetPurgedFiles(...place, ['note', 'twin']);
  assert.deepEqual(await d.kept(), []);
  assert.doesNotMatch(await d.onDevice(), /Text/);
});

await test('a live version of another note ends no choice', async (t) => {
  const d = await device(t);
  await d.type('Text mine');
  await d.feed('trash', '', null);
  await d.store.setDeletedHere(...place, ['note'], true);
  await d.store.cacheServerNote(...place, {
    ...(await d.live()),
    fileId: 'twin',
    path: 'Twin.md',
  });
  await d.deleted();
  assert.deepEqual(await d.kept(), []);
});

await test('two tabs and a repeated start keep one record', async (t) => {
  const d = await device(t);
  await d.type('Text mine');
  await d.save('Text mine');
  const tab = await d.open();
  await Promise.all([
    d.deleted(),
    tab.forgetPurgedFiles(...place, ['note']),
    d.store.forgetPurgedFiles(...place, ['note']),
  ]);
  const [first] = await d.store.recover(...place);
  assert.ok(first);
  await d.store.forgetPurgedFiles(...place, ['note']);
  await d.deleted(tab);
  assert.deepEqual(await d.store.recover(...place), [first]);
});

for (const [name, clear] of [
  [
    'the access goes',
    async (d: Device) => {
      const copies = await d.store.workspaceAccessCopies(...place);
      assert.ok(await d.store.clearWorkspaceAccess(...place, copies, true));
    },
  ],
  [
    'the workspace is deleted',
    (d: Device) => d.store.clearPrivateData(...place),
  ],
  [
    'the account is deleted or signs out with "remove"',
    (d: Device) => d.store.clearPrivateData('me'),
  ],
] as const)
  for (const first of ['deletion', 'end'] as const)
    await test(`nothing stays when ${name}, the ${first} first`, async (t) => {
      const d = await device(t);
      await d.type('Text mine');
      if (first === 'deletion') await d.deleted();
      await clear(d);
      if (first === 'end') await d.deleted();
      assert.deepEqual(await d.kept(), []);
      assert.doesNotMatch(await d.onDevice(), /mine/);
    });

await test('a person who can only read keeps nothing of the note', async (t) => {
  const d = await device(t);
  await d.type('Text mine');
  const copies = await d.store.workspaceAccessCopies(...place);
  await d.store.clearWorkspaceAccess(...place, copies, false);
  await d.deleted();
  assert.ok((await d.kept()).every(({ reason }) => reason !== 'purged'));
});

await test('Discard of a kept text leaves no text on the device', async (t) => {
  const d = await device(t);
  await d.type('Text mine');
  await d.save('Text mine');
  await d.type('Text mine too');
  await d.deleted();
  assert.match(await d.onDevice(), /mine too/);
  const [record] = await d.store.recover(...place);
  assert.ok(record);
  await d.store.removeRecovery(...place, record.recoveryId);
  assert.doesNotMatch(await d.onDevice(), /mine/);
});

await test('a text that another note uses stays with that note', async (t) => {
  const d = await device(t);
  await d.store.cacheServerNote(...place, {
    fileId: 'twin',
    path: 'Twin.md',
    kind: 'note',
    revisionId: 'twin-head',
    digest: await contentDigest('Text mine'),
    text: 'Text mine',
    document: startDocument('Text mine'),
    epoch: 1,
  });
  await d.type('Text mine');
  await d.save('Text mine');
  await d.deleted();
  assert.deepEqual(await d.kept(), keptAs('Text mine'));
  const [record] = await d.store.recover(...place);
  await d.store.removeRecovery(...place, record?.recoveryId ?? '');
  assert.match(await d.onDevice(), /"text":"Text mine"/);
});

await test('a text that the save of another note uses stays with that save', async (t) => {
  const d = await device(t);
  await d.type('Text mine');
  await d.save('Text mine');
  const twin = { fileId: 'twin', path: 'Twin.md', baseRevisionId: null };
  const entry = await d.store.checkpoint(
    d.draft('Text mine', { ...twin, workingCopyId: 'twin' }),
    null,
    'text',
  );
  await d.deleted();
  const [revision] = entry?.input.revisions ?? [];
  assert.equal(
    await d.store.readRevisionText(...place, revision?.id ?? ''),
    'Text mine',
  );
});

for (const words of ['document', 'draft', 'none'] as const)
  await test(`a full snapshot that leaves the note out: ${words}`, async (t) => {
    const d = await device(t);
    if (words === 'document') await d.type('Text mine');
    if (words === 'draft') await d.store.saveDraft(d.draft('Text mine'));
    await d.leaveOut();
    const document = await d.store.readNoteDocument(...note);
    // The note can be in Trash, and a restore needs the document.
    assert.ok(document);
    const kept = await d.kept();
    assert.equal(kept.length, words === 'draft' ? 1 : 0);
    await d.deleted();
    assert.deepEqual(
      (await d.kept()).map(({ reason, text }) => [reason, text]),
      words === 'none' ? [] : [['purged', 'Text mine']],
    );
  });

await test('two drafts of a note that a full snapshot leaves out are one record', async (t) => {
  const d = await device(t);
  await d.store.saveDraft(d.draft('Text one', { workingCopyId: 'one' }));
  await d.store.saveDraft(d.draft('Text two', { workingCopyId: 'two' }));
  await d.leaveOut();
  const [kept, ...others] = await d.kept();
  assert.deepEqual(others, []);
  assert.match(kept?.text ?? '', /Text one/);
  assert.match(kept?.text ?? '', /Text two/);
});

for (const [name, restore] of [
  [
    'the feed',
    (d: Device) => d.feed('back', 'Text', changed(d.served, 'Text').work),
  ],
  [
    'a read of the server',
    async (d: Device) => d.store.cacheServerNote(...place, await d.live()),
  ],
] as const)
  await test(`a removal of text still waits after a full snapshot and a restore by ${name}`, async (t) => {
    const d = await device(t);
    await d.type('Te');
    await d.leaveOut();
    await restore(d);
    const held = await d.store.readNoteDocument(...note);
    assert.equal(readDocumentText(held?.bytes ?? d.served), 'Te');
    const [words] = await d.store.waitingWords(...place);
    assert.deepEqual(words, { fileId: 'note', sendsAtStart: true });
  });

await test('a full snapshot keeps the refused text of a note that it leaves out', async (t) => {
  const d = await device(t);
  await d.store.addRecovery(...place, {
    fileId: 'note',
    path: 'Plan.md',
    text: 'Text mine',
    reason: 'save_refused',
  });
  await d.leaveOut();
  assert.deepEqual(
    (await d.kept()).map(({ reason, text }) => [reason, text]),
    [['save_refused', 'Text mine']],
  );
});

for (const [name, work] of [
  [
    'words that the server has',
    async (d: Device) =>
      d.feed('head-2', 'Text mine', await d.type('Text mine')),
  ],
  [
    'words that the person removed again',
    async (d: Device) => {
      await d.type('Text mine');
      await d.type('Text');
    },
  ],
] as const)
  await test(`a full snapshot and then the deletion keep nothing: ${name}`, async (t) => {
    const d = await device(t);
    await work(d);
    await d.leaveOut();
    await d.deleted();
    assert.deepEqual(await d.kept(), []);
  });

await test('a text that a snapshot in progress brought stays for it', async (t) => {
  const d = await device(t);
  await d.type('Text mine');
  await d.save('Text mine');
  const from = await d.store.readCursor(...place);
  const twin = { fileId: 'twin', revisionId: 'twin-head' };
  await d.store.stageSnapshot(
    ...place,
    'token',
    [twin.revisionId],
    '9',
    from,
    'engine',
    [],
  );
  await d.store.storeSnapshotRevision(...place, {
    ...twin,
    token: 'token',
    path: 'Twin.md',
    kind: 'note',
    deleted: false,
    digest: await contentDigest('Text mine'),
    text: 'Text mine',
    document: startDocument('Text mine'),
    epoch: 1,
    serverTime: null,
  });
  await d.store.forgetPurgedFiles(...place, ['note']);
  await d.store.activateSnapshot('token');
  const opened = await d.store.readCachedNote(...place, 'twin');
  assert.equal(opened?.text, 'Text mine');
});

await test('a permanent deletion leaves no text of an older version', async (t) => {
  const d = await device(t);
  await d.feed('head-2', 'Text two', changed(d.served, 'Text two').work);
  assert.match(await d.onDevice(), /Text two/);
  await d.deleted();
  assert.deepEqual(await d.kept(), []);
  assert.doesNotMatch(await d.onDevice(), /Text/);
});

await test('only a note that left the list is not listed', async (t) => {
  const d = await device(t);
  await d.store.cacheServerNote('me', 'other', await d.live());
  assert.deepEqual(await d.store.unlistedNotes(...place), []);
  await d.leaveOut();
  assert.deepEqual(await d.store.unlistedNotes(...place), ['note']);
  assert.deepEqual(await d.store.unlistedNotes('me', 'other'), []);
  await d.store.forgetPurgedFiles(...place, ['note']);
  assert.deepEqual(await d.store.unlistedNotes(...place), []);
  assert.doesNotMatch(
    (await d.onDevice()).replaceAll(/\{[^{}]*"other"[^{}]*\}/g, ''),
    /"text":"Text"/,
  );
  assert.ok(await d.store.readNoteDocument('me', 'other', 'note'));
});

await test('words of a note that is not listed stay when the server says that it is gone', async (t) => {
  const d = await device(t);
  await d.type('Text mine');
  await d.leaveOut();
  assert.deepEqual(await d.store.unlistedNotes(...place), ['note']);
  await d.store.forgetPurgedFiles(...place, ['note']);
  assert.deepEqual(
    (await d.kept()).map(({ reason, text }) => [reason, text]),
    [['purged', 'Text mine']],
  );
  assert.equal(await d.store.readNoteDocument(...note), null);
});

await test('a draft that is written after the deletion is not lost', async (t) => {
  const d = await device(t);
  await d.deleted();
  await d.store.saveDraft(d.draft('Text late'));
  assert.deepEqual(await d.store.unlistedNotes(...place), ['note']);
  await d.store.forgetPurgedFiles(...place, ['note']);
  assert.deepEqual(await d.kept(), keptAs('Text late'));
});

/** The copies that an end of access offers. */
const copiesOf = async (d: Device) =>
  (await d.store.workspaceAccessCopies(...place)).map(({ path, text }) => [
    path,
    text,
  ]);

/** Brings `text` of this device through the feed, as the server accepts it. */
async function acceptWords(d: Device, text: string): Promise<void> {
  const held = await d.store.readNoteDocument(...note);
  assert.ok(held);
  const work = encodeDocumentDelta(held.bytes, documentStateVector(d.served));
  await d.feed('head-2', text, work);
}

await test('words of an old release stay at a sign-out and at an end of access', async (t) => {
  const d = await device(t);
  await d.typeInOldRelease('Text mine');
  assert.deepEqual(await copiesOf(d), [['Plan.md', 'Text mine']]);
  // Nothing tells whether the person gave the words up, so no start sends them.
  assert.deepEqual(await d.store.waitingWords(...place), [
    { fileId: 'note', sendsAtStart: false },
  ]);
  assert.deepEqual(await d.store.clearIdleAccounts(null), ['me']);
  assert.deepEqual(await copiesOf(d), [['Plan.md', 'Text mine']]);
});

for (const [name, work] of [
  ['only read', (d: Device) => d.typeInOldRelease('Text')],
  [
    'sent',
    async (d: Device) => {
      await d.typeInOldRelease('Text mine');
      await acceptWords(d, 'Text mine');
    },
  ],
] as const)
  await test(`words of an old release that a person ${name} do not wait`, async (t) => {
    const d = await device(t);
    await work(d);
    assert.deepEqual(await copiesOf(d), []);
    assert.deepEqual(await d.store.waitingWords(...place), []);
    assert.deepEqual(await d.store.clearIdleAccounts(null), []);
    assert.doesNotMatch(await d.onDevice(), /Text/);
  });

await test('words that a save of an old release holds do not wait', async (t) => {
  const d = await device(t);
  await d.type('Text mine');
  await d.save('Text mine');
  await d.readInOldRelease();
  assert.deepEqual(await d.store.waitingWords(...place), []);
});

await test('words of an old release do not wait after their save', async (t) => {
  const d = await device(t);
  await d.typeInOldRelease('Text mine');
  await d.save('Text mine');
  assert.equal((await d.store.pending(...place)).length, 1);
  assert.deepEqual(await d.store.waitingWords(...place), []);
});

await test('an old document that does not decode hides no words of another note', async (t) => {
  const d = await device(t);
  await d.typeInOldRelease('Text mine');
  await d.breakOldDocument('broken');
  assert.deepEqual(await d.store.waitingWords(...place), [
    { fileId: 'note', sendsAtStart: false },
  ]);
  assert.deepEqual(await copiesOf(d), [['Plan.md', 'Text mine']]);
  assert.deepEqual(await d.store.clearIdleAccounts(null), ['me']);
});

await test('a note that a full snapshot left out gives its text one time', async (t) => {
  const d = await device(t);
  await d.type('Text mine');
  await d.leaveOut();
  await d.store.saveDraft(d.draft('Text mine'));
  assert.deepEqual(await copiesOf(d), [['Plan.md', 'Text mine']]);
});

await test('an account that only read notes in an old release goes at a sign-out', async (t) => {
  const d = await device(t);
  await d.readInOldRelease();
  assert.deepEqual(await d.store.clearIdleAccounts(null), []);
  assert.doesNotMatch(await d.onDevice(), /Text/);
});

for (const [origin, work] of [
  ['an old release', (d: Device) => d.typeInOldRelease('Text mine')],
  ['an older draft', openWithOlderDraft],
  ['this release', (d: Device) => d.type('Text mine')],
] as const) {
  await test(`words of ${origin} stay after a discarded move to Trash and the deletion`, async (t) => {
    const d = await device(t);
    await work(d);
    await d.store.trashFiles(...place, ['note']);
    for (const { input } of await d.store.pending(...place))
      await d.store.discardQueueEntry('me', input.mutationId, 'drop');
    await d.deleted();
    assert.deepEqual(await d.kept(), keptAs('Text mine'));
  });

  await test(`a full snapshot leaves out a note with words of ${origin}: an end of access offers them`, async (t) => {
    const d = await device(t);
    await work(d);
    await d.leaveOut();
    assert.deepEqual(
      (await copiesOf(d)).map(([, text]) => text),
      ['Text mine'],
    );
    assert.deepEqual(await d.store.clearIdleAccounts(null), ['me']);
  });
}

await test('the copies of a lost workspace name each task and have no empty note', async (t) => {
  const d = await device(t);
  const written = (
    text: string,
    sequence: number,
    baseRevisionId: string | null,
  ): Draft => ({
    accountId: 'me',
    workspaceId: 'area',
    workingCopyId: 'new',
    fileId: 'new',
    baseRevisionId,
    text,
    path: 'New note.md',
    deleted: false,
    sequence,
  });
  const empty = await d.store.checkpoint(written('', 1, null), null, 'text');
  const base = empty?.input.revisions[0]?.id;
  assert.ok(base);
  await d.store.checkpoint(written('My words', 2, base), null, 'text');
  const ids = { deviceId: 'device', seenRevision: 1, trashToken: 'token' };
  await d.store.tasks.enqueue(...place, {
    operation: 'createTask',
    body: {
      mutationId: 'create',
      deviceId: 'device',
      id: 'task',
      occurrenceId: 'occurrence',
      position: 'a',
      title: 'Call the bank',
    },
  });
  await d.store.tasks.enqueue(...place, {
    operation: 'trashTask',
    taskId: 'task',
    body: { ...ids, mutationId: 'trash' },
  });
  const copies = await d.store.workspaceAccessCopies(...place);
  assert.deepEqual(
    copies.map(({ path, text, task }) => [path, task?.operation ?? text]),
    [
      ['New note.md', 'My words'],
      ['Call the bank', 'createTask'],
      ['Call the bank', 'trashTask'],
    ],
  );
  assert.ok(await d.store.clearWorkspaceAccess(...place, copies, true));
});
