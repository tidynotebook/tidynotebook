import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import type { AcceptedChangeset } from '@tidynotebook/core';
import { startDocument } from '@tidynotebook/note-document';
import type { Draft, QueueEntry } from '@tidynotebook/sync';
import { openLocalStore } from './index.ts';

const accountId = 'account-1';
const workspaceId = 'workspace-1';
const fileId = 'note-1';

/** The part of one accepted batch that belongs to one save of it. */
function resultOf(entry: QueueEntry): AcceptedChangeset {
  return {
    mutationId: entry.input.mutationId,
    revisionIds: entry.input.revisions.map((revision) => revision.id),
    cursor: '7',
    superseded: [],
    revisions: entry.input.revisions.map((revision) => ({
      revisionId: revision.id,
      fileId: revision.fileId,
      parents: revision.parents,
      path: revision.path,
      deleted: revision.deleted,
      digest: 'digest',
      size: 1,
      actorAccountId: accountId,
      serverTime: revision.clientTime,
      message: revision.message,
      epoch: 1,
      acceptedState: null,
      merged: true,
    })),
  };
}

await test('the answer to a batch applies to every save or to none', async (t) => {
  const store = await openLocalStore('https://notes.example.test', {
    indexedDB: new IDBFactory(),
    IDBKeyRange,
  });
  t.after(() => store.close());
  for (const [index, text] of ['one', 'one two'].entries()) {
    const draft: Draft = {
      accountId,
      workspaceId,
      workingCopyId: 'copy-1',
      fileId,
      baseRevisionId: null,
      text,
      path: 'note.md',
      deleted: false,
      sequence: index + 1,
    };
    await store.saveDraft(draft);
    await store.checkpoint(draft, null, 'text');
  }
  const pending = () => store.pending(accountId, workspaceId);
  const waiting = await pending();
  const [first, second] = waiting.map(resultOf);
  assert.ok(first && second);

  await assert.rejects(
    store.acknowledge(accountId, [
      first,
      {
        ...second,
        get revisionIds(): readonly string[] {
          throw new Error('The write stopped.');
        },
      },
    ]),
  );
  assert.deepEqual(await pending(), waiting);

  await store.acknowledge(accountId, [first, second]);
  assert.deepEqual(await pending(), []);
  const saved = await store.readFileSaveSnapshot(
    accountId,
    workspaceId,
    fileId,
  );
  assert.equal(saved.acceptedHeadRevisionId, second.revisionIds[0]);
  const reviews = await store.listReviews(accountId, workspaceId, fileId);
  assert.deepEqual(
    reviews.map((review) => review.cause),
    [{ kind: 'merge', revisionId: second.revisionIds[0] }],
  );
});

const answerOf = <T>(request: IDBRequest<T>): Promise<T> =>
  new Promise((resolve, reject) => {
    request.onsuccess = () => {
      resolve(request.result);
    };
    request.onerror = () => {
      reject(request.error ?? new Error('The request failed.'));
    };
  });

/** A note that the server holds, and the saves that this device made of it. */
async function savedNote(t: TestContext) {
  const indexedDB = new IDBFactory();
  const store = await openLocalStore('https://notes.example.test', {
    indexedDB,
    IDBKeyRange,
  });
  t.after(() => store.close());
  await store.cacheServerNote(accountId, workspaceId, {
    fileId,
    path: 'old.md',
    kind: 'note',
    revisionId: 'head',
    digest: 'digest',
    text: '',
    document: startDocument(''),
    epoch: 1,
  });
  let sequence = 0;
  const pending = () => store.pending(accountId, workspaceId);
  const idOf = (entry: QueueEntry | null | undefined): string => {
    const id = entry?.input.revisions[0]?.id;
    assert.ok(id);
    return id;
  };
  return {
    store,
    indexedDB,
    /** Makes one version and answers its identity. */
    save: async (path = 'old.md', workingCopyId = 'copy-1') => {
      sequence += 1;
      const draft: Draft = {
        accountId,
        workspaceId,
        workingCopyId,
        fileId,
        baseRevisionId: 'head',
        text: `text ${String(sequence)}`,
        path,
        deleted: false,
        sequence,
      };
      return idOf(await store.checkpoint(draft, null, 'text'));
    },
    /** Accepts the first save that waits, at the given path. */
    accept: async (path?: string) => {
      const [entry] = await pending();
      assert.ok(entry);
      const result = resultOf(entry);
      await store.acknowledge(accountId, [
        {
          ...result,
          revisions: result.revisions.map((revision) => ({
            ...revision,
            path: path ?? revision.path,
          })),
        },
      ]);
    },
    /** The head that each waiting save names, with the path of that save. */
    waiting: async () =>
      (await pending()).map(({ input }) => [
        input.expectedHeads[fileId],
        input.revisions[0]?.path,
      ]),
  };
}

await test('the saves after an accepted one name that save', async (t) => {
  const { save, accept, waiting } = await savedNote(t);
  const first = await save();
  await save();
  const third = await save('mine.md');
  await accept();
  assert.deepEqual(await waiting(), [
    [first, 'old.md'],
    [first, 'mine.md'],
  ]);
  await accept();
  await accept();
  await save('mine.md');
  assert.deepEqual(await waiting(), [[third, 'mine.md']]);
});

await test('the saves after one that the server placed name the older head', async (t) => {
  const { save, accept, waiting } = await savedNote(t);
  await save();
  await save();
  await save();
  await accept('renamed.md');
  await save();
  await save('mine.md');
  // The path of `head` is `old.md`, so the server reads each `old.md` as a
  // carried path and `mine.md` as a rename.
  assert.deepEqual(await waiting(), [
    ['head', 'old.md'],
    ['head', 'old.md'],
    ['head', 'old.md'],
    ['head', 'mine.md'],
  ]);
  await accept('renamed.md');
  await accept('renamed.md');
  assert.deepEqual(await waiting(), [
    ['head', 'old.md'],
    ['head', 'mine.md'],
  ]);
});

await test('a rename of this device moves the head that the next save names', async (t) => {
  const { save, accept, waiting } = await savedNote(t);
  await save();
  const renamed = await save('mine.md');
  await save('mine.md');
  await save('old.md');
  await accept('renamed.md');
  await accept();
  // The path of `renamed` is `mine.md`, so `old.md` is a rename again.
  assert.deepEqual(await waiting(), [
    [renamed, 'mine.md'],
    [renamed, 'old.md'],
  ]);
});

await test('a save of another working copy keeps the head that it names', async (t) => {
  const { save, accept, waiting } = await savedNote(t);
  const first = await save();
  await save('old.md', 'copy-2');
  await save();
  await accept();
  assert.deepEqual(await waiting(), [
    ['head', 'old.md'],
    [first, 'old.md'],
  ]);
});

await test('a move and a deletion after a placed save name the older head', async (t) => {
  const { store, save, accept, waiting } = await savedNote(t);
  await save();
  await save();
  await accept('renamed.md');
  const toPath = 'mine.md';
  await store.moveFiles(accountId, workspaceId, [{ fileId, toPath }]);
  await store.trashFiles(accountId, workspaceId, [fileId]);
  assert.deepEqual(await waiting(), [
    ['head', 'old.md'],
    ['head', 'mine.md'],
    ['head', 'mine.md'],
  ]);
});

/** Makes each waiting save one of an attachment, as an older release did. */
async function holdAttachments(indexedDB: IDBFactory): Promise<void> {
  const [known] = await indexedDB.databases();
  assert.ok(known?.name);
  const database = await answerOf(indexedDB.open(known.name));
  const transaction = database.transaction('queue', 'readwrite');
  const queue = transaction.objectStore('queue');
  const rows: QueueEntry[] = await answerOf(queue.getAll());
  for (const row of rows)
    for (const revision of row.input.revisions) {
      const content = { kind: 'attachment', digest: 'digest', objectId: 'one' };
      Object.assign(revision, { content });
      await answerOf(queue.put(row));
    }
  database.close();
}

await test('only a note follows its saves past a head that the feed brought', async (t) => {
  const follow = async (attachment: boolean) => {
    const { store, indexedDB, save, accept, waiting } = await savedNote(t);
    const first = await save();
    await save();
    if (attachment) await holdAttachments(indexedDB);
    const file = {
      fileId,
      path: 'old.md',
      fileKind: 'note',
      deleted: false,
      revisionId: 'elsewhere',
      digest: 'newer',
      text: 'newer',
      document: null,
    } as const;
    const change = { file, purgedFileId: null };
    const from = await store.readCursor(accountId, workspaceId);
    assert.ok(
      await store.applyRemoteChanges(
        accountId,
        workspaceId,
        [change],
        '1',
        from,
      ),
    );
    await accept();
    return { first, heads: (await waiting()).map(([head]) => head) };
  };
  const note = await follow(false);
  assert.deepEqual(note.heads, [note.first]);
  assert.deepEqual((await follow(true)).heads, ['head']);
});
