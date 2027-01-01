import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import {
  IDBFactory,
  IDBIndex,
  IDBKeyRange,
  IDBObjectStore,
} from 'fake-indexeddb';
import {
  contentDigest,
  type AcceptedChangeset,
  type Task,
} from '@tidynotebook/core';
import { startDocument } from '@tidynotebook/note-document';
import {
  taskCommandDigest,
  type Draft,
  type QueuedTaskCommand,
  type QueueEntry,
} from '@tidynotebook/sync';
import { openLocalStore } from './index.ts';

const accountId = 'account-1';
const workspaceId = 'workspace-1';
const fileId = 'note-1';

/** The part of one accepted batch that belongs to one save of it. */
function resultOf(entry: QueueEntry, cursor = '7'): AcceptedChangeset {
  return {
    mutationId: entry.input.mutationId,
    revisionIds: entry.input.revisions.map((revision) => revision.id),
    cursor,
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
  const [first, second] = waiting.map((entry) => resultOf(entry));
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

  const accepted = (workspace: string) =>
    store.acceptedSaves(
      accountId,
      workspace,
      waiting.map(({ input }) => input.mutationId),
    );
  assert.equal((await accepted(workspaceId)).size, 0);

  await store.acknowledge(accountId, [first, second]);
  assert.deepEqual(await pending(), []);
  assert.deepEqual(
    [...(await accepted(workspaceId))],
    [first.mutationId, second.mutationId],
  );
  assert.equal((await accepted('workspace-2')).size, 0);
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

await test('a review compares the last text that did not know the other work', async (t) => {
  let now = Date.UTC(2026, 9, 3, 12);
  const store = await openLocalStore('https://notes.example.test', {
    indexedDB: new IDBFactory(),
    IDBKeyRange,
    now: () => (now += 1000),
  });
  t.after(() => store.close());
  const save = async (text: string, sequence: number): Promise<void> => {
    const draft: Draft = {
      accountId,
      workspaceId,
      workingCopyId: 'copy-1',
      fileId,
      baseRevisionId: null,
      text,
      path: 'note.md',
      deleted: false,
      sequence,
    };
    await store.saveDraft(draft);
    await store.checkpoint(draft, null, 'text');
  };
  const answer = async (cursor: string): Promise<void> => {
    const [entry] = await store.pending(accountId, workspaceId);
    assert.ok(entry);
    await store.acknowledge(accountId, [resultOf(entry, cursor)]);
  };
  const texts = async () =>
    (await store.listReviews(accountId, workspaceId, fileId)).map(
      ({ text }) => text,
    );
  await save('one', 1);
  await save('one two', 2);
  await answer('7');
  assert.deepEqual(await texts(), ['one']);
  await answer('8');
  assert.deepEqual(await texts(), ['one two']);
  await save('one two three', 3);
  await answer('9');
  assert.deepEqual(await texts(), ['one two', 'one two three']);
});

/** A device that moved a folder of `count` notes, and the saves that wait. */
async function movedFolder(t: TestContext, count: number) {
  const store = await openLocalStore('https://notes.example.test', {
    indexedDB: new IDBFactory(),
    IDBKeyRange,
  });
  t.after(() => store.close());
  const digest = await contentDigest('Text');
  const names = Array.from(
    { length: count },
    (_, index) => `n${String(index)}`,
  );
  for (const name of names)
    await store.cacheServerNote(accountId, workspaceId, {
      fileId: name,
      path: `Large/${name}.md`,
      kind: 'note',
      revisionId: `head-${name}`,
      digest,
      text: 'Text',
      document: startDocument('Text'),
      epoch: 1,
    });
  const saves = await store.moveFiles(
    accountId,
    workspaceId,
    names.map((name) => ({ fileId: name, toPath: `Huge/${name}.md` })),
  );
  return { store, saves };
}

await test('the answer to a batch reads a long queue one time', async (t) => {
  const { store, saves } = await movedFolder(t, 30);
  const reads = t.mock.method(IDBIndex.prototype, 'getAll');
  await store.acknowledge(
    accountId,
    saves.slice(0, 20).map((entry) => resultOf(entry)),
  );
  const wholeQueueReads = reads.mock.calls.filter(
    ({ this: index }) =>
      index instanceof IDBIndex &&
      index.objectStore.name === 'queue' &&
      index.name === '[serverOrigin+accountId+workspaceId+sequence]',
  );
  assert.equal(wholeQueueReads.length, 1);
  assert.deepEqual(
    await store.pending(accountId, workspaceId),
    saves.slice(20),
  );
});

await test('a save that is taken out of the queue does not count as accepted', async (t) => {
  const { store, save, refuse } = await savedNote(t);
  await save();
  const [asked] = await store.pending(accountId, workspaceId);
  assert.ok(asked);
  const { mutationId } = asked.input;
  await refuse();
  await store.discardQueueEntry(accountId, mutationId);
  assert.deepEqual(await store.pending(accountId, workspaceId), []);
  const accepted = await store.acceptedSaves(accountId, workspaceId, [
    mutationId,
  ]);
  assert.equal(accepted.size, 0);
});

await test('no answer of a batch brings back a save that another one removed', async (t) => {
  const { store, saves } = await movedFolder(t, 1);
  const later = await store.moveFiles(accountId, workspaceId, [
    { fileId: 'n0', toPath: 'Other/n0.md' },
  ]);
  await store.acknowledge(
    accountId,
    [...later, ...saves].map((entry) => resultOf(entry)),
  );
  assert.deepEqual(await store.pending(accountId, workspaceId), []);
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
  /** `knownPath` is the path that the editor of the draft had. */
  const draft = (
    path: string,
    workingCopyId = 'copy-1',
    knownPath?: string,
  ): Draft => {
    sequence += 1;
    return {
      knownPath,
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
  };
  return {
    store,
    indexedDB,
    draft,
    /** Makes one version and answers its identity. */
    save: async (
      path = 'old.md',
      workingCopyId = 'copy-1',
      knownPath?: string,
    ) =>
      idOf(
        await store.checkpoint(
          draft(path, workingCopyId, knownPath),
          null,
          'text',
        ),
      ),
    /** Accepts the first saves that wait, in one answer, at the given path. */
    accept: async (path?: string, count = 1) => {
      const entries = (await pending())
        .filter((entry) => entry.state === 'pending')
        .slice(0, count);
      assert.equal(entries.length, count);
      await store.acknowledge(
        accountId,
        entries
          .map((entry) => resultOf(entry))
          .map((result) => ({
            ...result,
            revisions: result.revisions.map((revision) => ({
              ...revision,
              path: path ?? revision.path,
            })),
          })),
      );
    },
    /** Refuses the first save that waits, for good. */
    refuse: async () => {
      const [entry] = await pending();
      assert.ok(entry);
      await store.markConflict(accountId, entry.input.mutationId, {
        errorCode: 'quota',
      });
    },
    /** The head that each waiting save names, with the path of that save. */
    waiting: async () =>
      (await pending())
        .filter((entry) => entry.state === 'pending')
        .map(({ input }) => [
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

await test('the saves after one that the server placed take its name', async (t) => {
  const { save, accept, waiting } = await savedNote(t);
  const first = await save();
  await save();
  const third = await save();
  await accept('renamed.md');
  // The editor still has the older name.
  await save('old.md', 'copy-1', 'old.md');
  await save('mine.md', 'copy-1', 'old.md');
  assert.deepEqual(await waiting(), [
    [first, 'renamed.md'],
    [first, 'renamed.md'],
    [first, 'renamed.md'],
    [first, 'mine.md'],
  ]);
  await accept();
  await accept();
  assert.deepEqual(await waiting(), [
    [third, 'renamed.md'],
    [third, 'mine.md'],
  ]);
});

await test('a waiting save takes the folder or the name that it did not change', async (t) => {
  const { store, save, accept, waiting } = await savedNote(t);
  const first = await save('mine.md');
  await save('mine.md');
  await save('other.md');
  await save('plans/other.md');
  await accept('archive/mine.md');
  assert.deepEqual(await waiting(), [
    [first, 'archive/mine.md'],
    [first, 'archive/other.md'],
    [first, 'plans/other.md'],
  ]);
  const versions = await store.listCheckpoints(accountId, workspaceId, fileId);
  assert.deepEqual(versions.map(({ path }) => path).sort(), [
    'archive/mine.md',
    'archive/mine.md',
    'archive/other.md',
    'plans/other.md',
  ]);
});

await test('the saves that left keep their request, and the save after them follows each answer', async (t) => {
  const { store, save, accept, waiting } = await savedNote(t);
  const first = await save('mine.md');
  await save('mine.md');
  await save('mine.md');
  await save('mine.md');
  const sent = (await store.pending(accountId, workspaceId)).slice(1, 3);
  for (const { input } of sent)
    await store.markSending(accountId, input.mutationId, 'digest');
  await accept('archive/mine.md');
  const left = (await store.pending(accountId, workspaceId)).slice(0, 2);
  assert.deepEqual(
    left.map(({ input }) => input),
    sent.map(({ input }) => input),
  );
  assert.deepEqual(await waiting(), [[first, 'archive/mine.md']]);
  // Another device moves the note again between the two answers.
  for (const entry of sent) {
    const answer = resultOf(entry);
    const revisions = answer.revisions.map((revision) => ({
      ...revision,
      path: 'plans/mine.md',
    }));
    await store.acknowledge(accountId, [{ ...answer, revisions }]);
    assert.deepEqual(await waiting(), [
      [answer.revisionIds[0], 'plans/mine.md'],
    ]);
  }
});

await test('a name that the person types during a save goes to the folder of the other device', async (t) => {
  const { store, save, accept, waiting, draft } = await savedNote(t);
  const first = await save();
  await store.saveDraft(draft('mine.md', 'copy-1', 'old.md'));
  await accept('archive/old.md');
  const kept = await store.readDraft(accountId, workspaceId, 'copy-1');
  assert.equal(kept?.path, 'archive/mine.md');
  await save('mine.md', 'copy-1', 'old.md');
  assert.deepEqual(await waiting(), [[first, 'archive/mine.md']]);
});

await test('a rename between the answer and the next read keeps the folder of the other device', async (t) => {
  const { store, save, accept, waiting } = await savedNote(t);
  const first = await save('mine.md');
  await accept('archive/mine.md');
  const [note] = await store.listLocalFiles(accountId, workspaceId);
  assert.equal(note?.path, 'archive/mine.md');
  await save('title.md', 'copy-1', 'mine.md');
  assert.deepEqual(await waiting(), [[first, 'archive/title.md']]);
});

await test('a save that only the feed proves gives its place to the save after it', async (t) => {
  const { store, save, waiting } = await savedNote(t);
  const first = await save('mine.md');
  await save('mine.md');
  const [sent] = await store.pending(accountId, workspaceId);
  assert.ok(sent);
  const file = {
    fileId,
    path: 'archive/mine.md',
    fileKind: 'note',
    deleted: false,
    revisionId: first,
    digest: await contentDigest('text 1'),
    text: 'text 1',
    document: null,
  } as const;
  const change = { file, purgedFileId: null };
  await store.applyRemoteChanges(accountId, workspaceId, [change], '8', null);
  // `settleByFeed` of the engine knows no path.
  await store.acknowledge(accountId, [{ ...resultOf(sent), revisions: [] }]);
  assert.deepEqual(await waiting(), [[first, 'archive/mine.md']]);
});

await test('two parts that are too long together keep the place of this device', async (t) => {
  const { save, accept, waiting } = await savedNote(t);
  const first = await save();
  const long = `${'n'.repeat(200)}.md`;
  await save(long);
  await accept(
    `${Array.from({ length: 4 }, () => 'f'.repeat(240)).join('/')}/old.md`,
  );
  assert.deepEqual(await waiting(), [[first, long]]);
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

await test('a move and a deletion after a placed save name that save', async (t) => {
  const { store, save, accept, waiting } = await savedNote(t);
  const first = await save();
  await save();
  await accept('renamed.md');
  const toPath = 'mine.md';
  await store.moveFiles(accountId, workspaceId, [{ fileId, toPath }]);
  await store.trashFiles(accountId, workspaceId, [fileId]);
  assert.deepEqual(await waiting(), [
    [first, 'renamed.md'],
    [first, 'mine.md'],
    [first, 'mine.md'],
  ]);
});

/** Makes each waiting save one of an attachment, as an older release did. */
async function holdAttachments(indexedDB: IDBFactory): Promise<void> {
  const [known] = await indexedDB.databases();
  assert.ok(known?.name);
  const database = await answerOf(indexedDB.open(known.name));
  const transaction = database.transaction('queue', 'readwrite');
  const queue = transaction.objectStore('queue');
  const rows = await answerOf<QueueEntry[]>(queue.getAll());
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

await test('one answer writes each waiting save one time', async (t) => {
  const { save, accept, waiting } = await savedNote(t);
  const made: string[] = [];
  while (made.length < 12) made.push(await save());
  const puts = t.mock.method(IDBObjectStore.prototype, 'put');
  const queuePuts = (): number =>
    puts.mock.calls.filter(
      ({ this: table }) =>
        table instanceof IDBObjectStore && table.name === 'queue',
    ).length;
  await accept('renamed.md', 4);
  assert.equal(queuePuts(), 8);
  assert.deepEqual(
    await waiting(),
    Array.from({ length: 8 }, () => [made[3], 'renamed.md']),
  );
  puts.mock.resetCalls();
  await accept('renamed.md', 8);
  assert.equal(queuePuts(), 0);
  assert.deepEqual(await waiting(), []);
});

await test('a name that differs only in its Unicode form is not a placed name', async (t) => {
  const { save, accept, waiting } = await savedNote(t);
  const first = await save('Cafe\u0301.md');
  await save('old.md');
  await accept('Caf\u00e9.md');
  assert.deepEqual(await waiting(), [[first, 'old.md']]);
});

await test('a save after a refused one keeps the head that the refused one named', async (t) => {
  const { save, accept, refuse, waiting } = await savedNote(t);
  const first = await save();
  await save();
  await save();
  await accept('renamed.md');
  await refuse();
  assert.deepEqual(await waiting(), [[first, 'renamed.md']]);
});

await test('a late answer does not move a note back behind the feed', async (t) => {
  const { store, save } = await savedNote(t);
  const mine = await save('mine.md');
  const [entry] = await store.pending(accountId, workspaceId);
  assert.ok(entry);
  await store.markSending(accountId, entry.input.mutationId, 'digest');
  const fed = (revisionId: string, path: string, deleted: boolean) => ({
    file: {
      fileId,
      revisionId,
      path,
      fileKind: 'note' as const,
      deleted,
      digest: `digest-${revisionId}`,
      document: null,
      text: `text of ${revisionId}`,
    },
    purgedFileId: null,
  });
  // The answer was lost. The feed brings the save, and then the deletion that
  // another device made after it.
  await store.applyRemoteChanges(
    accountId,
    workspaceId,
    [fed(mine, 'mine.md', false), fed('theirs', 'theirs.md', true)],
    '8',
    null,
  );
  await store.acknowledge(accountId, [resultOf(entry)]);
  const [file] = await store.listAcceptedFiles(accountId, workspaceId);
  assert.equal(file?.acceptedHeadRevisionId, 'theirs');
  assert.equal(file.localHeadRevisionId, 'theirs');
  assert.equal(file.acceptedPath, null);
  assert.equal(file.deleted, true);
  assert.deepEqual(await store.pending(accountId, workspaceId), []);
});

for (const [name, path, deleted] of [
  ['a new name', 'theirs.md', false],
  ['a move to Trash', 'mine.md', true],
] as const)
  await test(`after a late answer, ${name} of another device still shows here`, async (t) => {
    const { store, save, accept } = await savedNote(t);
    await save('mine.md');
    const bring = async (revisionId: string, cursor: string, last: boolean) => {
      const text = 'text 1 and theirs';
      const file = {
        fileId,
        revisionId,
        path: last ? path : 'mine.md',
        fileKind: 'note' as const,
        deleted: last && deleted,
        digest: await contentDigest(text),
        document: null,
        text,
      };
      await store.applyRemoteChanges(
        accountId,
        workspaceId,
        [{ file, purgedFileId: null }],
        cursor,
        await store.readCursor(accountId, workspaceId),
      );
    };
    // The answer to the save is late: the feed brings a later version first.
    await bring('theirs-1', '8', false);
    await accept();
    await bring('theirs-2', '9', true);
    const note = await store.readCachedNote(accountId, workspaceId, fileId);
    assert.deepEqual([note?.path, note?.deleted], [path, deleted]);
  });

await test('a late answer keeps the words that came after its save', async (t) => {
  const { store, save, accept, draft } = await savedNote(t);
  const mine = await save('mine.md');
  await store.saveDraft({ ...draft('mine.md'), text: 'text 1 and more' });
  await store.applyRemoteChanges(
    accountId,
    workspaceId,
    [
      {
        file: {
          fileId,
          revisionId: mine,
          path: 'mine.md',
          fileKind: 'note',
          deleted: false,
          digest: await contentDigest('text 1'),
          document: null,
          text: 'text 1',
        },
        purgedFileId: null,
      },
    ],
    '8',
    null,
  );
  await accept();
  const kept = await store.readDraft(accountId, workspaceId, 'copy-1');
  assert.equal(kept?.text, 'text 1 and more');
});

await test('a restart keeps the count of the tries that failed', async (t) => {
  const { store, indexedDB, save } = await savedNote(t);
  await save();
  const [entry] = await store.pending(accountId, workspaceId);
  assert.ok(entry);
  const command: QueuedTaskCommand = {
    operation: 'trashTask',
    taskId: 'task',
    body: {
      mutationId: 'trash',
      deviceId: 'device',
      seenRevision: 1,
      trashToken: 'token',
    },
  };
  await store.tasks.enqueue(accountId, workspaceId, command);
  const [task] = await store.tasks.list(accountId, workspaceId);
  assert.ok(task);
  const failed = { count: 2, at: '2026-12-25T00:00:00.000Z' };
  await store.noteFailedTry(accountId, entry.input.mutationId, failed);
  await store.tasks.noteFailedTry(accountId, workspaceId, task, failed);
  await store.close();
  const again = await openLocalStore('https://notes.example.test', {
    indexedDB,
    IDBKeyRange,
  });
  t.after(() => again.close());
  const [kept] = await again.pending(accountId, workspaceId);
  assert.deepEqual(kept, { ...entry, failed });
  const [keptTask] = await again.tasks.list(accountId, workspaceId);
  assert.deepEqual(keptTask?.failed, failed);
});

await test('a task command that is applied again keeps its place in the queue', async (t) => {
  const { store } = await savedNote(t);
  const create = (mutationId: string): QueuedTaskCommand => ({
    operation: 'createTask',
    body: {
      mutationId,
      deviceId: 'device',
      id: 'task',
      occurrenceId: 'occurrence',
      title: 'Title',
      position: 'a',
    },
  });
  await store.tasks.enqueue(accountId, workspaceId, create('create'));
  await store.tasks.enqueue(accountId, workspaceId, {
    operation: 'trashTask',
    taskId: 'task',
    body: {
      mutationId: 'trash',
      deviceId: 'device',
      seenRevision: 1,
      trashToken: 'token',
    },
  });
  const [first] = await store.tasks.list(accountId, workspaceId);
  assert.ok(first);
  await store.tasks.settle(accountId, workspaceId, first, {
    kind: 'refused',
    reason: 'internal_error',
  });
  await store.tasks.resolve(
    accountId,
    workspaceId,
    'create',
    create('create-again'),
  );
  assert.deepEqual(
    (await store.tasks.list(accountId, workspaceId)).map(
      (entry) => entry.mutationId,
    ),
    ['create-again', 'trash'],
  );
});

const titleOf = (mutationId: string, seenRevision: number, taskId = 'task') =>
  ({
    operation: 'updateTask',
    taskId,
    body: {
      mutationId,
      deviceId: 'device',
      seenRevision,
      command: { kind: 'edit', fields: { title: mutationId } },
    },
  }) satisfies QueuedTaskCommand;

/** Edits of one task, and the first one used up its tries. */
async function spentEdit(t: TestContext, undoOf?: string) {
  const { store } = await savedNote(t);
  const { tasks } = store;
  await tasks.enqueue(accountId, workspaceId, titleOf('one', 4));
  await tasks.enqueue(accountId, workspaceId, titleOf('two', 5), undoOf);
  for (const command of [
    titleOf('other', 9, 'other-task'),
    titleOf('three', 6),
  ])
    await tasks.enqueue(accountId, workspaceId, command);
  const [first] = await tasks.list(accountId, workspaceId);
  assert.ok(first);
  await tasks.noteFailedTry(accountId, workspaceId, first, {
    count: 5,
    at: '2026-12-25T00:00:00.000Z',
  });
  await tasks.settle(accountId, workspaceId, first, {
    kind: 'refused',
    reason: 'internal_error',
    failed: { count: 5, proved: 6, at: '2026-12-25T01:00:00.000Z' },
  });
  return tasks;
}

await test('Discard of a task change corrects the revision that the later ones name', async (t) => {
  const tasks = await spentEdit(t);
  await tasks.resolve(accountId, workspaceId, 'one', null);
  const left = await tasks.list(accountId, workspaceId);
  assert.deepEqual(
    left.map(({ mutationId, command }) => [
      mutationId,
      'seenRevision' in command.body && command.body.seenRevision,
    ]),
    [
      ['two', 4],
      ['other', 9],
      ['three', 4],
    ],
  );
  for (const { command, digest } of left)
    assert.equal(digest, await taskCommandDigest(workspaceId, command));
});

await test('Discard of a task change also removes the undo of it', async (t) => {
  const tasks = await spentEdit(t, 'one');
  await tasks.resolve(accountId, workspaceId, 'one', null);
  assert.deepEqual(
    (await tasks.list(accountId, workspaceId)).map(
      ({ mutationId, command }) => [
        mutationId,
        'seenRevision' in command.body && command.body.seenRevision,
      ],
    ),
    [
      ['other', 9],
      ['three', 4],
    ],
  );
});

const task: Task = {
  id: 'task',
  title: 'Send the drawings',
  description: '',
  workspaceId: 'workspace',
  position: 'b',
  occurrenceId: '4a39f077-7946-4cf4-a19b-42b76605a729',
  revision: 3,
  state: 'open',
  assigneeId: null,
  createdBy: 'owner',
  createdByGrant: null,
  due: { date: '2026-12-01' },
  repeat: null,
  priority: 4,
  reminders: [],
  source: null,
  trashedAt: null,
  trashToken: null,
};

await test('the undo of a task change goes after Apply again, with the answered revision', async (t) => {
  const tasks = await spentEdit(t, 'one');
  const [before, undo] = await tasks.list(accountId, workspaceId);
  assert.ok(before && undo);
  await tasks.resolve(accountId, workspaceId, 'one', before.command);
  assert.equal(await tasks.release(accountId, workspaceId, undo), null);
  const [again] = await tasks.list(accountId, workspaceId);
  assert.ok(again);
  await tasks.settle(accountId, workspaceId, again, {
    kind: 'applied',
    task: { ...task, revision: 8 },
    conflicts: [],
  });
  const released = await tasks.release(accountId, workspaceId, undo);
  assert.ok(released && 'seenRevision' in released.command.body);
  assert.equal(released.command.body.seenRevision, 8);
});

await test('an undo that goes because of a refusal leaves the count of the later changes', async (t) => {
  const { store } = await savedNote(t);
  const { tasks } = store;
  await tasks.enqueue(accountId, workspaceId, titleOf('one', 4));
  await tasks.enqueue(accountId, workspaceId, titleOf('two', 5), 'one');
  await tasks.enqueue(accountId, workspaceId, titleOf('three', 6));
  const [first, undo] = await tasks.list(accountId, workspaceId);
  assert.ok(first && undo);
  await tasks.settle(accountId, workspaceId, first, {
    kind: 'refused',
    reason: 'invalid',
  });
  assert.equal(await tasks.release(accountId, workspaceId, undo), null);
  const [, last] = await tasks.list(accountId, workspaceId);
  assert.equal(last?.mutationId, 'three');
  assert.ok('seenRevision' in last.command.body);
  assert.equal(last.command.body.seenRevision, 4);
});

await test('an undo that goes because its change did nothing leaves the count of the later changes', async (t) => {
  const { store } = await savedNote(t);
  const { tasks } = store;
  await tasks.enqueue(accountId, workspaceId, titleOf('one', 4));
  await tasks.enqueue(accountId, workspaceId, titleOf('two', 5), 'one');
  await tasks.enqueue(accountId, workspaceId, titleOf('three', 6));
  const [first, undo] = await tasks.list(accountId, workspaceId);
  assert.ok(first && undo);
  await tasks.settle(accountId, workspaceId, first, {
    kind: 'unchanged',
    task: { ...task, revision: 4 },
    conflicts: [],
  });
  assert.equal(await tasks.release(accountId, workspaceId, undo), null);
  const last = (await tasks.list(accountId, workspaceId)).at(-1);
  assert.equal(last?.mutationId, 'three');
  assert.ok('seenRevision' in last.command.body);
  assert.equal(last.command.body.seenRevision, 4);
});

await test('the undo of a refused change follows the new request of it', async (t) => {
  const { store } = await savedNote(t);
  const { tasks } = store;
  await tasks.enqueue(accountId, workspaceId, titleOf('one', 4));
  await tasks.enqueue(accountId, workspaceId, titleOf('two', 5), 'one');
  const [first] = await tasks.list(accountId, workspaceId);
  assert.ok(first);
  await tasks.settle(accountId, workspaceId, first, {
    kind: 'refused',
    reason: 'field_conflict',
  });
  await tasks.resolve(accountId, workspaceId, 'one', titleOf('again', 7));
  const undo = (await tasks.list(accountId, workspaceId)).find(
    ({ mutationId }) => mutationId === 'two',
  );
  assert.equal(undo?.follows, 'again');
});

await test('a task change that the server can hold goes again as the same request', async (t) => {
  const tasks = await spentEdit(t);
  const [before] = await tasks.list(accountId, workspaceId);
  assert.ok(before);
  await assert.rejects(
    tasks.resolve(accountId, workspaceId, 'one', titleOf('one', 5)),
  );
  await tasks.resolve(accountId, workspaceId, 'one', before.command);
  const [again] = await tasks.list(accountId, workspaceId);
  const { failed: _tries, ...fresh } = before;
  assert.deepEqual(again, { ...fresh, refusal: null });
  await tasks.settle(accountId, workspaceId, again, {
    kind: 'refused',
    reason: 'invalid',
  });
  await assert.rejects(
    tasks.resolve(accountId, workspaceId, 'one', before.command),
  );
});

for (const isStored of [false, true])
  await test(`Discard of a completion ${isStored ? 'keeps' : 'removes'} the reopen of it when the server ${isStored ? 'stored' : 'did not store'} the completion`, async (t) => {
    const { store } = await savedNote(t);
    const { tasks } = store;
    const commands: QueuedTaskCommand[] = [
      {
        operation: 'completeTask',
        taskId: 'task',
        body: {
          deviceId: 'device',
          mutationId: 'complete',
          seenRevision: 3,
          completionId: 'done',
          occurrenceId: task.occurrenceId,
        },
      },
      {
        operation: 'reopenTask',
        taskId: 'task',
        body: {
          deviceId: 'device',
          mutationId: 'reopen',
          seenRevision: 4,
          completionId: 'done',
        },
      },
      titleOf('later', 5),
      {
        operation: 'reopenTask',
        taskId: 'task',
        body: {
          deviceId: 'device',
          mutationId: 'other-reopen',
          seenRevision: 6,
          completionId: 'other',
        },
      },
    ];
    for (const command of commands)
      await tasks.enqueue(accountId, workspaceId, command);
    const [complete] = await tasks.list(accountId, workspaceId);
    assert.ok(complete);
    await tasks.settle(accountId, workspaceId, complete, {
      kind: 'refused',
      reason: 'internal_error',
      failed: { count: 5, proved: 6, at: '2026-12-25T01:00:00.000Z' },
    });
    await tasks.cacheOpenTasks(accountId, workspaceId, [
      { ...task, workspaceId, revision: isStored ? 4 : 3 },
    ]);
    if (isStored)
      await store.applyRemoteChanges(
        accountId,
        workspaceId,
        [
          {
            file: null,
            purgedFileId: null,
            taskRecord: {
              kind: 'task_completion',
              completion: {
                id: 'done',
                workspaceId,
                taskId: 'task',
                occurrenceId: task.occurrenceId,
                completedBy: accountId,
                completedAt: '2026-12-25T01:00:00.000Z',
                due: null,
              },
            },
          },
        ],
        'after',
        await store.readCursor(accountId, workspaceId),
        2,
      );
    await tasks.resolve(accountId, workspaceId, 'complete', null);
    const left = (await tasks.list(accountId, workspaceId)).map(
      ({ mutationId, command }) => [
        mutationId,
        'seenRevision' in command.body && command.body.seenRevision,
      ],
    );
    assert.deepEqual(
      left,
      isStored
        ? [
            ['reopen', 4],
            ['later', 3],
            ['other-reopen', 6],
          ]
        : [
            ['later', 3],
            ['other-reopen', 6],
          ],
    );
  });
