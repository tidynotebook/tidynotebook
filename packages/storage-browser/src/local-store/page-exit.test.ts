import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { contentDigest } from '@tidynotebook/core';
import {
  documentStateVector,
  encodeDocumentDelta,
  replaceDocumentText,
  startDocument,
} from '@tidynotebook/note-document';
import {
  IDBFactory,
  IDBKeyRange,
  IDBObjectStore,
  IDBTransaction,
} from 'fake-indexeddb';
import { createDatabase, defaultDatabaseName } from '../database.ts';
import {
  largestCopies,
  largestCopy,
  noExitCopies,
  type ExitCopies,
} from './exit-copies.ts';
import { openLocalStore } from './index.ts';
import { createKeepNoteWork } from './page-exit.ts';

const note = ['me', 'area', 'note'] as const;
const place = ['me', 'area'] as const;

/** The settings of one browser. */
function browserSettings() {
  const kept = new Map<string, string>();
  const space = { characters: Infinity };
  const copies: ExitCopies = {
    all: () => [...kept].map(([key, value]) => ({ key, value })),
    write: ({ accountId, workspaceId }, id, value) => {
      const used = [...kept.values()].join('').length;
      if (used + value.length > space.characters) return null;
      const key = `${accountId}:${workspaceId}:${id}`;
      kept.set(key, value);
      return key;
    },
    remove: (key) => void kept.delete(key),
    onWrite: () => () => {},
  };
  return { kept, space, copies };
}

/** Damages the row of one note. */
async function spoil(
  indexedDB: IDBFactory,
  fileId: string,
  table: 'documents' | 'acceptedFiles',
  damage: object,
): Promise<void> {
  const request = indexedDB.open(defaultDatabaseName);
  await new Promise((resolve) => {
    request.onsuccess = resolve;
  });
  const write = request.result.transaction(table, 'readwrite');
  const cursor = write.objectStore(table).openCursor();
  cursor.onsuccess = () => {
    const at = cursor.result;
    if (at === null) return;
    const row: unknown = at.value;
    if (
      row !== null &&
      typeof row === 'object' &&
      'fileId' in row &&
      row.fileId === fileId
    )
      at.update({ ...row, ...damage });
    at.continue();
  };
  await new Promise((resolve) => {
    write.oncomplete = resolve;
  });
  request.result.close();
}

/** A device that holds one note of the server, with an editor of it. */
async function device(t: TestContext) {
  const indexedDB = new IDBFactory();
  const { kept, space, copies } = browserSettings();
  const open = async () => {
    const store = await openLocalStore('https://notes.example.test', {
      indexedDB,
      IDBKeyRange,
      exitCopies: copies,
    });
    t.after(() => store.close());
    return store;
  };
  const store = await open();
  const cache = async (
    [accountId, workspaceId]: readonly [string, string],
    fileId: string,
    text: string,
  ): Promise<Uint8Array> => {
    const served = startDocument(text);
    await store.cacheServerNote(accountId, workspaceId, {
      fileId,
      path: `${fileId}.md`,
      kind: 'note',
      revisionId: 'head-1',
      digest: await contentDigest(text),
      text,
      document: served,
      epoch: 1,
    });
    return served;
  };
  let document = await cache(place, 'note', 'Text');
  const type = (text: string): Uint8Array => {
    const next = replaceDocumentText(document, text);
    assert.ok(next.ok);
    const work = encodeDocumentDelta(
      next.value.document,
      documentStateVector(document),
    );
    document = next.value.document;
    return work;
  };
  /** Ends the page, and the browser drops its last write. */
  const endPage = async (
    works: readonly Uint8Array[],
    { epoch = 1, fileId = 'note', editor = {} } = {},
  ) => {
    const drop = t.mock.method(
      IDBTransaction.prototype,
      'commit',
      function (this: IDBTransaction) {
        this.abort();
      },
    );
    await assert.rejects(
      store.keepNoteWork(...place, fileId, epoch, works, 'copy', true, editor),
    );
    drop.mock.restore();
  };
  return { kept, space, indexedDB, open, store, cache, type, endPage };
}

await test('words whose last write the browser drops are there at the next open', async (t) => {
  const { kept, open, store, type, endPage } = await device(t);
  await endPage([type('Text one'), type('Text one two')]);
  assert.equal(kept.size, 1);
  await store.close();
  const next = await open();
  const cached = await next.readCachedNote(...note);
  assert.deepEqual(
    [cached?.text, cached?.unversioned, kept.size],
    ['Text one two', true, 0],
  );
  const [words] = await next.waitingWords(...place);
  assert.deepEqual([words?.fileId, words?.sendsAtStart], ['note', true]);
});

await test('a write that arrives removes its copy', async (t) => {
  const { kept, store, type } = await device(t);
  const written = store.keepNoteWork(
    ...note,
    1,
    [type('Text a')],
    'copy',
    false,
  );
  assert.equal(kept.size, 1);
  await written;
  assert.equal(kept.size, 0);
});

await test('a copy of work that a version holds makes no new work', async (t) => {
  const { kept, open, store, type } = await device(t);
  const work = type('Text a');
  const written = store.keepNoteWork(...note, 1, [work], 'copy', false);
  const [copy] = kept;
  assert.ok(copy);
  await written;
  const draft = {
    accountId: 'me',
    workspaceId: 'area',
    workingCopyId: 'copy',
    fileId: 'note',
    baseRevisionId: 'head-1',
    text: 'Text a',
    path: 'note.md',
    deleted: false,
    sequence: 1,
  };
  await store.checkpoint(draft, null, { kind: 'document', epoch: 1 });
  await store.close();
  // The page ended before it removed the copy.
  kept.set(...copy);
  const next = await open();
  const cached = await next.readCachedNote(...note);
  assert.deepEqual(
    [cached?.text, cached?.unversioned, kept.size],
    ['Text a', false, 0],
  );
  assert.deepEqual(await next.waitingWords(...place), []);
  assert.equal((await next.pending(...place)).length, 1);
});

await test('a copy of an ended access brings nothing back and sends nothing', async (t) => {
  const { kept, open, store, type, endPage } = await device(t);
  await endPage([type('Text word')]);
  const [copy] = kept;
  assert.ok(copy);
  const copies = await store.workspaceAccessCopies(...place);
  assert.deepEqual(
    copies.map(({ text }) => text),
    ['Text word'],
  );
  assert.ok(await store.clearWorkspaceAccess(...place, copies, true));
  await store.close();
  kept.set(...copy);
  const next = await open();
  assert.equal(kept.size, 0);
  assert.equal(await next.readNoteDocument(...note), null);
  assert.deepEqual(await next.waitingWords(...place), []);
  assert.deepEqual(await next.pending(...place), []);
});

await test('the sign-out of an account keeps its last words apart from others', async (t) => {
  const { kept, store, type, endPage } = await device(t);
  await endPage([type('Text word')]);
  assert.deepEqual(await store.clearIdleAccounts('other'), ['me']);
  assert.equal(kept.size, 0);
  assert.deepEqual(await store.waitingWords('other', 'area'), []);
  assert.equal((await store.readCachedNote(...note))?.text, 'Text word');
});

await test('a copy that no document can take goes', async (t) => {
  const { kept, open, store, type, endPage } = await device(t);
  await endPage([type('Text word')], { epoch: 2 });
  await store.close();
  kept.set('damaged', '{"updates":[1]}');
  kept.set('cut', '{"upd');
  const next = await open();
  assert.equal(kept.size, 0);
  assert.equal((await next.readCachedNote(...note))?.text, 'Text');
});

await test('a copy that the document refuses does not take a good one with it', async (t) => {
  const { kept, open, store, type, endPage } = await device(t);
  const first = type('Text a');
  await endPage([type('Text a b')]);
  await endPage([first]);
  type('Text a b c');
  await endPage([type('Text a b c d')]);
  assert.equal(kept.size, 3);
  await store.close();
  const next = await open();
  assert.equal(kept.size, 0);
  assert.equal((await next.readCachedNote(...note))?.text, 'Text a b');
});

/** Refuses each write of one table, as a full disk does. */
function refuseWrites(t: TestContext, table: string): () => void {
  const mocks = (['put', 'add'] as const).map((name) => {
    const write = IDBObjectStore.prototype[name];
    return t.mock.method(
      IDBObjectStore.prototype,
      name,
      function (this: IDBObjectStore, ...args: Parameters<typeof write>) {
        if (this.name === table)
          throw new DOMException('full', 'QuotaExceededError');
        return write.apply(this, args);
      },
    );
  });
  return () => {
    for (const { mock } of mocks) mock.restore();
  };
}

await test('a copy that waits for a full disk keeps only its own workspace', async (t) => {
  const { kept, store, cache, type, endPage } = await device(t);
  await cache(['you', 'area'], 'note', 'Other');
  await cache(['me', 'more'], 'note', 'More');
  await endPage([type('Text word')]);
  const allow = refuseWrites(t, 'documentUpdates');
  assert.deepEqual(await store.clearIdleAccounts('new'), ['me']);
  assert.equal(await store.readCachedNote('you', 'area', 'note'), null);
  assert.equal(await store.readCachedNote('me', 'more', 'note'), null);
  assert.deepEqual(await store.workspaceAccessCopies('me', 'more'), []);
  await assert.rejects(store.workspaceAccessCopies(...place));
  assert.equal(kept.size, 1);
  allow();
  const [words] = await store.workspaceAccessCopies(...place);
  assert.equal(words?.text, 'Text word');
});

await test('a note that cannot be read does not stop the words of the others', async (t) => {
  const { kept, indexedDB, open, store, cache, type, endPage } =
    await device(t);
  await cache(place, 'bad', 'Bad');
  const work = type('Text word');
  await endPage([work], { fileId: 'bad' });
  await endPage([work]);
  await store.close();
  await spoil(indexedDB, 'bad', 'documents', {
    bytes: new Uint8Array([250, 250, 9]),
  });
  const next = await open();
  assert.equal((await next.readCachedNote(...note))?.text, 'Text word');
  assert.equal(kept.size, 1);
  assert.deepEqual(await next.workspaceAccessCopies('me', 'more'), []);
});

await test('a page keeps one copy of a note, with its last word', async (t) => {
  const { kept, open, store, type, endPage } = await device(t);
  const work = type('Text word');
  const editor = {};
  await endPage([work], { editor });
  const before = [...kept.keys()];
  for (let hides = 0; hides < 60; hides += 1) await endPage([work], { editor });
  assert.deepEqual([...kept.keys()], before);
  await endPage([work, type('Text word last')], { editor });
  assert.equal(kept.size, 1);
  await store.close();
  const next = await open();
  assert.equal((await next.readCachedNote(...note))?.text, 'Text word last');
});

await test('a new copy takes the space of the older one, which else stays', async (t) => {
  const { kept, space, type, endPage } = await device(t);
  const editor = {};
  const works = [type('Text word')];
  await endPage(works, { editor });
  const [first] = kept.values();
  assert.ok(first);
  space.characters = first.length + 100;
  works.push(type('Text word a'));
  await endPage(works, { editor });
  const [second] = kept.values();
  assert.equal(kept.size, 1);
  assert.notEqual(second, first);
  works.push(type(`Text word a ${'b'.repeat(200)}`));
  await endPage(works, { editor });
  assert.deepEqual([...kept.values()], [second]);
});

await test('the copies of all notes together have a limit', async (t) => {
  const { kept, store } = await device(t);
  const work = new Uint8Array(largestCopy);
  const writes = ['a', 'b', 'c', 'd'].map((fileId) =>
    store.keepNoteWork(...place, fileId, 1, [work], 'copy', false),
  );
  const size = [...kept.values()].join('').length;
  assert.ok(kept.size > 1 && size <= largestCopies);
  await Promise.allSettled(writes);
});

await test('large work gets no copy', async (t) => {
  const { kept, store } = await device(t);
  const work = new Uint8Array(largestCopy + 1);
  const written = store.keepNoteWork(...note, 1, [work], 'copy', false);
  assert.equal(kept.size, 0);
  await written;
});

const newName = {
  accountId: 'me',
  workspaceId: 'area',
  fileId: 'note',
  path: 'New.md',
  from: ['note.md', 'note.md'],
};

await test('a new name that no write took is there at the next open and goes to the server', async (t) => {
  const { kept, open, store, type, endPage } = await device(t);
  store.keepNoteName(newName);
  await endPage([type('Text word')]);
  await store.close();
  const next = await open();
  const cached = await next.readCachedNote(...note);
  assert.deepEqual(
    [cached?.path, cached?.text, kept.size],
    ['New.md', 'Text word', 0],
  );
  const [move] = await next.pending(...place);
  assert.equal(move?.input.revisions[0]?.path, 'New.md');
  const [words] = await next.waitingWords(...place);
  assert.deepEqual([words?.fileId, words?.sendsAtStart], ['note', true]);
});

await test('the name copy goes when the database holds the name', async (t) => {
  const { kept, store } = await device(t);
  const isKept = store.keepNoteName(newName);
  assert.equal(kept.size, 1);
  isKept();
  assert.equal(kept.size, 0);
});

await test('an old name copy does not undo a later name, a move or a deletion', async (t) => {
  const { kept, open, store } = await device(t);
  store.keepNoteName(newName);
  const [copy] = kept;
  assert.ok(copy);
  await store.moveFiles(...place, [{ fileId: 'note', toPath: 'Later.md' }]);
  await store.close();
  const next = await open();
  assert.equal((await next.readCachedNote(...note))?.path, 'Later.md');
  assert.equal(kept.size, 0);
  await next.moveFiles(...place, [{ fileId: 'note', toPath: 'note.md' }]);
  await next.trashFiles(...place, ['note']);
  const saves = (await next.pending(...place)).length;
  await next.close();
  kept.set(...copy);
  const last = await open();
  assert.equal((await last.readCachedNote(...note))?.deleted, true);
  assert.equal((await last.pending(...place)).length, saves);
  assert.equal(kept.size, 0);
});

await test('a name copy of a note that is not on this device goes', async (t) => {
  const { kept, open, store } = await device(t);
  store.keepNoteName({ ...newName, fileId: 'gone' });
  await store.close();
  const next = await open();
  assert.equal(kept.size, 0);
  assert.deepEqual(await next.pending(...place), []);
});

await test('a name copy of a damaged note goes and holds nothing back', async (t) => {
  const { kept, indexedDB, open, store } = await device(t);
  store.keepNoteName(newName);
  await store.close();
  await spoil(indexedDB, 'note', 'acceptedFiles', { path: 7 });
  await open();
  assert.equal(kept.size, 0);
});

await test('a name waits for a full disk', async (t) => {
  const { kept, open, store } = await device(t);
  store.keepNoteName(newName);
  await store.close();
  const allow = refuseWrites(t, 'queue');
  await open();
  assert.equal(kept.size, 1);
  allow();
  const next = await open();
  assert.equal((await next.readCachedNote(...note))?.path, 'New.md');
  assert.equal(kept.size, 0);
});

await test('a page that ends while a name returns does not lose the name', async (t) => {
  for (let steps = 0; steps < 60; steps += 3) {
    const { open, store, type } = await device(t);
    store.keepNoteName(newName);
    const waiting = store.waitingWords(...place).catch(() => []);
    for (let step = 0; step < steps; step += 1)
      await new Promise((done) => setImmediate(done));
    await store.keepNoteWork(...note, 1, [type('Text a')], 'copy', true);
    await waiting;
    await store.close();
    const next = await open();
    const cached = await next.readCachedNote(...note);
    assert.equal(cached?.path, 'New.md');
  }
});

await test('tabs that open together write one move for a name', async (t) => {
  const { kept, open, store } = await device(t);
  store.keepNoteName(newName);
  await store.close();
  const [next] = await Promise.all([open(), open(), open()]);
  assert.equal((await next.pending(...place)).length, 1);
  assert.equal((await next.readCachedNote(...note))?.path, 'New.md');
  assert.equal(kept.size, 0);
});

/** Runs `run` one time between the read and the write of the next move. */
function whileMoving(t: TestContext, run: () => Promise<unknown>): void {
  const digest = crypto.subtle.digest.bind(crypto.subtle);
  const wait = t.mock.method(
    crypto.subtle,
    'digest',
    async (...args: Parameters<typeof digest>) => {
      wait.mock.restore();
      await run();
      return digest(...args);
    },
  );
}

await test('a move that waits for another tab does not bring a note back', async (t) => {
  const { open, store } = await device(t);
  const other = await open();
  whileMoving(t, () => other.trashFiles(...place, ['note']));
  await store.moveFiles(...place, [{ fileId: 'note', toPath: 'New.md' }]);
  assert.equal((await store.readCachedNote(...note))?.deleted, true);
  assert.equal((await store.pending(...place)).length, 1);
});

await test('a new version of the server during the import keeps the name', async (t) => {
  const { kept, store } = await device(t);
  const held = await store.readNoteDocument(...note);
  assert.ok(held);
  const served = replaceDocumentText(held.bytes, 'Text two');
  assert.ok(served.ok);
  const file = {
    fileId: 'note',
    revisionId: 'head-2',
    path: 'note.md',
    fileKind: 'note' as const,
    deleted: false,
    digest: await contentDigest('Text two'),
    document: {
      kind: 'document' as const,
      bytes: served.value.document,
      epoch: 1,
    },
    text: null,
  };
  store.keepNoteName(newName);
  whileMoving(t, () =>
    store.applyRemoteChanges(
      ...place,
      [{ file, purgedFileId: null }],
      '1',
      null,
    ),
  );
  await store.waitingWords(...place);
  const cached = await store.readCachedNote(...note);
  assert.deepEqual([cached?.path, cached?.text], ['New.md', 'Text two']);
  const [move] = await store.pending(...place);
  assert.deepEqual(move?.input.expectedHeads, { note: 'head-2' });
  assert.equal(kept.size, 0);
});

/** The steps of the last write of a page over a fake connection. */
function lastWrite(t: TestContext, connection: object | null) {
  const { db, tables } = createDatabase('fake');
  t.mock.method(db, 'backendDB', () => connection);
  const steps: string[] = [];
  const keep = createKeepNoteWork(
    {
      serverOrigin: 'https://notes.example.test',
      db,
      tables,
      newId: () => 'id',
      publish: () => {},
    },
    () => steps.push('abort the others'),
    noExitCopies,
  );
  return { steps, keep };
}

await test('a page that ends aborts its other writes only after the start of its last one', (t) => {
  for (const pageEnds of [true, false]) {
    const { steps, keep } = lastWrite(t, {
      transaction: () => {
        steps.push('start');
        return {
          objectStore: () => ({ put: () => steps.push('put') }),
          commit: () => steps.push('commit'),
        };
      },
    });
    void keep(...note, 1, [new Uint8Array([1])], 'copy', pageEnds);
    assert.deepEqual(
      steps,
      pageEnds
        ? ['start', 'abort the others', 'put', 'commit']
        : ['start', 'put', 'commit'],
    );
  }
});

await test('a page whose connection is closed aborts nothing', async (t) => {
  const { steps, keep } = lastWrite(t, null);
  await assert.rejects(keep(...note, 1, [new Uint8Array([1])], 'copy', true));
  assert.deepEqual(steps, []);
});
