/**
 * Checks which revisions of a snapshot a device keeps and which it reads.
 */
import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import {
  IDBDatabase as FakeDatabase,
  IDBFactory,
  IDBKeyRange,
} from 'fake-indexeddb';
import { contentDigest } from '@tidynotebook/core';
import {
  readDocumentText,
  replaceDocumentText,
  startDocument,
} from '@tidynotebook/note-document';
import type {
  LocalStore,
  RemoteChange,
  SnapshotRevision,
} from '@tidynotebook/sync';
import { openLocalStore } from './index.ts';

const serverOrigin = 'https://notes.example.test';
const accountId = 'account-1';
const workspaceId = 'workspace-1';
const partition = { serverOrigin, accountId, workspaceId };

type Note = { readonly name: string; readonly version: number };

const revisionOf = ({ name, version }: Note): string =>
  `revision-${name}-${String(version)}`;
const textOf = ({ name, version }: Note): string =>
  `# ${name} ${String(version)}\n`;

async function stagedRevision(
  token: string,
  note: Note,
): Promise<SnapshotRevision> {
  return {
    token,
    revisionId: revisionOf(note),
    fileId: `file-${note.name}`,
    path: `${note.name}.md`,
    kind: 'note',
    deleted: false,
    digest: await contentDigest(textOf(note)),
    text: textOf(note),
    document: startDocument(textOf(note)),
    epoch: 1,
    serverTime: '2026-10-03T12:00:00.000Z',
  };
}

async function fixture(t: TestContext) {
  const scopes: string[][] = [];
  const open = Reflect.get(FakeDatabase.prototype, 'transaction');
  t.mock.method(
    FakeDatabase.prototype,
    'transaction',
    function (this: unknown, names: string | string[], mode?: string) {
      if (mode === 'readwrite') scopes.push([names].flat().sort());
      return Reflect.apply(open, this, [names, mode]);
    },
  );
  const indexedDB = new IDBFactory();
  const store = await openLocalStore(serverOrigin, { indexedDB, IDBKeyRange });
  t.after(() => store.close());
  const [known] = await indexedDB.databases();
  const request = indexedDB.open(known?.name ?? '', known?.version);
  const raw = await new Promise<IDBDatabase>((resolve, reject) => {
    request.onsuccess = () => {
      resolve(request.result);
    };
    request.onerror = () => {
      reject(new Error('The test database did not open.'));
    };
  });
  t.after(() => {
    raw.close();
  });
  const run = <T>(
    table: string,
    work: (rows: IDBObjectStore) => IDBRequest<T>,
  ): Promise<T> =>
    new Promise((resolve, reject) => {
      const asked = work(
        raw.transaction(table, 'readwrite').objectStore(table),
      );
      asked.onsuccess = () => {
        resolve(asked.result);
      };
      asked.onerror = () => {
        reject(new Error(`The rows of ${table} did not answer.`));
      };
    });
  /** A second tab on the same database. */
  const openSecond = async (): Promise<LocalStore> => {
    const second = await openLocalStore(serverOrigin, {
      indexedDB,
      IDBKeyRange,
    });
    t.after(() => second.close());
    return second;
  };
  return { store, run, scopes, openSecond };
}

const stage = async (
  store: LocalStore,
  token: string,
  cursor: string,
  notes: readonly Note[],
  options: {
    readonly owner?: string;
    readonly keepHeld?: boolean;
    readonly base?: string;
  } = {},
): Promise<readonly string[]> =>
  store.stageSnapshot(
    accountId,
    workspaceId,
    token,
    notes.map(revisionOf),
    cursor,
    options.base ?? (await store.readCursor(accountId, workspaceId)),
    options.owner ?? 'engine-a',
    [],
    undefined,
    options.keepHeld === false
      ? []
      : notes.map((note) => ({
          fileId: `file-${note.name}`,
          revisionId: revisionOf(note),
          path: `${note.name}.md`,
          fileKind: 'note' as const,
          deleted: false,
        })),
  );

const fill = async (
  store: LocalStore,
  token: string,
  notes: readonly Note[],
): Promise<void> =>
  store.storeSnapshotRevisions(
    accountId,
    workspaceId,
    await Promise.all(notes.map((note) => stagedRevision(token, note))),
  );

async function firstSync(
  store: LocalStore,
  notes: readonly Note[],
  cursor = '10',
): Promise<void> {
  await stage(store, 'token-first', cursor, notes);
  await fill(store, 'token-first', notes);
  await store.activateSnapshot('token-first');
}

const a1 = { name: 'a', version: 1 };
const a2 = { name: 'a', version: 2 };
const b1 = { name: 'b', version: 1 };
const c1 = { name: 'c', version: 1 };
const digestOfA = await contentDigest(textOf(a1));
const keyOf = (note: Note) => [
  serverOrigin,
  accountId,
  workspaceId,
  `file-${note.name}`,
];

await test('a first snapshot reads every revision', async (t) => {
  const { store } = await fixture(t);
  assert.deepEqual(await stage(store, 'token-1', '10', [a1, b1]), [
    revisionOf(a1),
    revisionOf(b1),
  ]);
});

await test('a later snapshot reads only the notes that changed', async (t) => {
  const { store } = await fixture(t);
  await firstSync(store, [a1, b1, c1]);
  assert.deepEqual(await stage(store, 'token-2', '50', [a2, b1]), [
    revisionOf(a2),
  ]);
  await fill(store, 'token-2', [a2]);
  await store.activateSnapshot('token-2');
  assert.equal(await store.readCursor(accountId, workspaceId), '50');
  const files = await store.listLocalFiles(accountId, workspaceId);
  assert.deepEqual(
    files.map((file) => file.fileId).sort(),
    ['file-a', 'file-b'],
    'the note that the snapshot leaves out is forgotten',
  );
  for (const note of [a2, b1]) {
    const held = await store.readNoteDocument(
      accountId,
      workspaceId,
      `file-${note.name}`,
    );
    assert.ok(held);
    assert.equal(readDocumentText(held.bytes), textOf(note));
  }
});

await test('a snapshot that may not keep rows reads every revision', async (t) => {
  const { store } = await fixture(t);
  await firstSync(store, [a1, b1]);
  assert.equal(
    (await stage(store, 'token-2', '50', [a1, b1], { keepHeld: false })).length,
    2,
  );
});

await test('a note without its document or its body is read again', async (t) => {
  const { store, run } = await fixture(t);
  await firstSync(store, [a1, b1, c1]);
  await run('documents', (rows) => rows.delete(keyOf(a1)));
  const digestOfB = await contentDigest(textOf(b1));
  await run('contents', (rows) =>
    rows.delete([serverOrigin, accountId, workspaceId, digestOfB]),
  );
  assert.deepEqual(await stage(store, 'token-2', '50', [a1, b1, c1]), [
    revisionOf(a1),
    revisionOf(b1),
  ]);
});

await test('a body that does not match its digest is read again', async (t) => {
  const { store, run } = await fixture(t);
  await firstSync(store, [a1, b1]);
  const joined = `${textOf(a1)}unsent\n`;
  await run('contents', (rows) =>
    rows.put({
      ...partition,
      digest: digestOfA,
      text: joined,
      bytes: null,
      size: 1,
    }),
  );
  const row: unknown = await run('documents', (rows) => rows.get(keyOf(a1)));
  assert.ok(typeof row === 'object' && row !== null);
  await run('documents', (rows) =>
    rows.put({ ...row, bytes: startDocument(joined) }),
  );
  assert.deepEqual(await stage(store, 'token-2', '50', [a1, b1]), [
    revisionOf(a1),
  ]);
});

await test('a save that the feed did not confirm is read again', async (t) => {
  const { store, run } = await fixture(t);
  await firstSync(store, [a1, b1]);
  await run('receipts', (rows) =>
    rows.put({
      ...partition,
      mutationId: 'mutation-1',
      revisionIds: [revisionOf(a1)],
      cursor: '11',
      acknowledgedAt: '2026-10-03T12:00:00.000Z',
    }),
  );
  assert.deepEqual(await stage(store, 'token-2', '50', [a1, b1]), [
    revisionOf(a1),
  ]);
});

await test('a confirmed save is kept only while its document reads as its text', async (t) => {
  const { store, run } = await fixture(t);
  await firstSync(store, [a1, b1]);
  await run('receipts', (rows) =>
    rows.put({
      ...partition,
      mutationId: 'mutation-1',
      revisionIds: [revisionOf(a1), revisionOf(b1)],
      cursor: '9',
      acknowledgedAt: '2026-10-03T12:00:00.000Z',
    }),
  );
  const row: unknown = await run('documents', (rows) => rows.get(keyOf(a1)));
  assert.ok(typeof row === 'object' && row !== null);
  await run('documents', (rows) =>
    rows.put({ ...row, bytes: startDocument('# a joined\n') }),
  );
  assert.deepEqual(await stage(store, 'token-2', '50', [a1, b1]), [
    revisionOf(a1),
  ]);
});

await test('an activation refuses a kept note that moved or lost a row', async (t) => {
  const { store, run } = await fixture(t);
  await firstSync(store, [a1, b1]);
  assert.deepEqual(await stage(store, 'token-2', '50', [a1, b1]), []);
  await run('documents', (rows) => rows.delete(keyOf(a1)));
  await assert.rejects(store.activateSnapshot('token-2'), { kind: 'aborted' });
  assert.equal(
    await store.readCursor(accountId, workspaceId),
    '10',
    'a refused activation writes nothing',
  );
  const missing = await stage(store, 'token-3', '50', [a1, b1], {
    keepHeld: false,
  });
  assert.equal(missing.length, 2);
  await fill(store, 'token-3', [a1, b1]);
  await store.activateSnapshot('token-3');
  assert.equal(await store.readCursor(accountId, workspaceId), '50');
});

await test('an interrupted download goes on with the bodies that it stored', async (t) => {
  const { store } = await fixture(t);
  await stage(store, 'token-1', '10', [a1, b1, c1]);
  await fill(store, 'token-1', [a1, b1]);
  assert.deepEqual(await stage(store, 'token-2', '12', [a1, b1, c1]), [
    revisionOf(c1),
  ]);
  await fill(store, 'token-2', [c1]);
  await store.activateSnapshot('token-2');
  assert.equal((await store.listLocalFiles(accountId, workspaceId)).length, 3);
});

await test('an activation removes the staged copies that nothing can use', async (t) => {
  const { store, run } = await fixture(t);
  await stage(store, 'token-old', '8', [a1, b1], { owner: 'engine-b' });
  await fill(store, 'token-old', [a1]);
  await stage(store, 'token-new', '90', [a2], { owner: 'engine-c' });
  await fill(store, 'token-new', [a2]);
  await stage(store, 'token-mine', '10', [a1, b1]);
  await fill(store, 'token-mine', [b1]);
  await store.activateSnapshot('token-mine');
  const keys = await run('snapshotItems', (rows) => rows.getAllKeys());
  assert.deepEqual(
    keys.map((key) => (Array.isArray(key) ? key[3] : null)),
    ['token-new'],
    'a plan with a later cursor keeps what its engine stored',
  );
  await assert.rejects(store.activateSnapshot('token-old'), {
    kind: 'aborted',
  });
  await store.activateSnapshot('token-new');
  assert.equal(await store.readCursor(accountId, workspaceId), '90');
});

await test('a file summary reads the drafts of its own workspace alone', async (t) => {
  const { store } = await fixture(t);
  await firstSync(store, [a1]);
  for (const workspace of [workspaceId, 'workspace-2'])
    await store.saveDraft({
      accountId,
      workspaceId: workspace,
      workingCopyId: `copy-${workspace}`,
      fileId: `file-draft-${workspace}`,
      path: `${workspace}.md`,
      text: '# Draft\n',
      baseRevisionId: null,
      deleted: false,
      sequence: 1,
    });
  const files = await store.listLocalFiles(accountId, workspaceId);
  assert.deepEqual(files.map((file) => file.fileId).sort(), [
    'file-a',
    `file-draft-${workspaceId}`,
  ]);
});

await test('a page of the feed locks only the rows that it can change', async (t) => {
  const { store, scopes } = await fixture(t);
  await firstSync(store, [a1, b1]);
  scopes.length = 0;
  await store.applyRemoteChanges(accountId, workspaceId, [], '10', '10');
  assert.deepEqual(scopes, [['cursors']]);
  scopes.length = 0;
  const membership = { file: null, purgedFileId: null };
  await store.applyRemoteChanges(
    accountId,
    workspaceId,
    [membership],
    '11',
    '10',
  );
  assert.deepEqual(scopes, [['cursors']]);
  await store.applyRemoteChanges(
    accountId,
    workspaceId,
    [
      { file: null, purgedFileId: 'file-a' },
      {
        ...membership,
        taskRecord: {
          kind: 'task_purge',
          taskId: 'task-1',
        },
      },
    ],
    '12',
    '11',
  );
  assert.equal(await store.readCursor(accountId, workspaceId), '12');
  assert.deepEqual(
    (await store.listLocalFiles(accountId, workspaceId)).map(
      (file) => file.fileId,
    ),
    ['file-b'],
  );
});

await test('a receipt that moves the digest after the staging refuses the activation', async (t) => {
  const { store, run } = await fixture(t);
  await firstSync(store, [a1, b1]);
  assert.deepEqual(await stage(store, 'token-2', '50', [a1, b1]), []);
  const row: unknown = await run('acceptedFiles', (rows) =>
    rows.get(keyOf(a1)),
  );
  assert.ok(typeof row === 'object' && row !== null);
  const digest = await contentDigest('# a sent\n');
  await run('contents', (rows) =>
    rows.put({
      ...partition,
      digest,
      text: '# a sent\n',
      bytes: null,
      size: 9,
    }),
  );
  await run('acceptedFiles', (rows) =>
    rows.put({ ...row, acceptedHeadDigest: digest }),
  );
  await assert.rejects(store.activateSnapshot('token-2'), { kind: 'aborted' });
});

await test('a body that holds an unsent edit under the digest of the server is read again', async (t) => {
  const { store } = await fixture(t);
  await firstSync(store, [a1, b1]);
  const held = await store.readNoteDocument(accountId, workspaceId, 'file-a');
  assert.ok(held);
  const typed = replaceDocumentText(held.bytes, `local\n${textOf(a1)}`);
  assert.ok(typed.ok);
  await store.appendNoteWork(
    accountId,
    workspaceId,
    'file-a',
    1,
    typed.value.document,
    'editor-1',
  );
  const remote = replaceDocumentText(held.bytes, `${textOf(a1)}remote\n`);
  assert.ok(remote.ok);
  await store.applyRemoteChanges(
    accountId,
    workspaceId,
    [
      {
        purgedFileId: null,
        file: {
          fileId: 'file-a',
          revisionId: revisionOf(a2),
          path: 'a.md',
          fileKind: 'note',
          deleted: false,
          digest: await contentDigest(`${textOf(a1)}remote\n`),
          text: null,
          document: { kind: 'update', bytes: remote.value.document, epoch: 1 },
        },
      },
    ],
    '20',
    '10',
  );
  assert.deepEqual(await stage(store, 'token-2', '50', [a2, b1]), [
    revisionOf(a2),
  ]);
});

await test('a plan of another engine at the same cursor still activates', async (t) => {
  const { store } = await fixture(t);
  await stage(store, 'token-slow', '20', [a1, b1], { owner: 'engine-b' });
  await fill(store, 'token-slow', [a1]);
  const second = await stage(store, 'token-fast', '20', [a1, b1]);
  assert.deepEqual(second, [revisionOf(b1)]);
  await fill(store, 'token-fast', [b1]);
  await store.activateSnapshot('token-fast');
  await fill(store, 'token-slow', [b1]);
  await store.activateSnapshot('token-slow');
  assert.equal(await store.readCursor(accountId, workspaceId), '20');
  assert.equal((await store.listLocalFiles(accountId, workspaceId)).length, 2);
});

await test('an older plan of another engine cannot move the cursor back', async (t) => {
  const { store } = await fixture(t);
  await firstSync(store, [a1, b1]);
  await stage(store, 'token-old', '20', [a1, b1], { owner: 'engine-b' });
  await stage(store, 'token-new', '50', [a1, b1]);
  await store.activateSnapshot('token-new');
  await assert.rejects(store.activateSnapshot('token-old'), {
    kind: 'aborted',
  });
  assert.equal(await store.readCursor(accountId, workspaceId), '50');
});

await test('an older plan with every body stored cannot move the cursor back', async (t) => {
  const { store } = await fixture(t);
  await firstSync(store, [a1]);
  await stage(store, 'token-old', '20', [a2], { owner: 'engine-b' });
  await fill(store, 'token-old', [a2]);
  await store.applyRemoteChanges(accountId, workspaceId, [], '50', '10');
  await assert.rejects(store.activateSnapshot('token-old'), {
    kind: 'aborted',
  });
  assert.equal(await store.readCursor(accountId, workspaceId), '50');
});

await test('a server that came back from a backup with a lower cursor is taken', async (t) => {
  const { store } = await fixture(t);
  await firstSync(store, [a2, b1], '900');
  assert.equal((await stage(store, 'token-2', '500', [a1, b1])).length, 2);
  await fill(store, 'token-2', [a1, b1]);
  await store.activateSnapshot('token-2');
  assert.equal(await store.readCursor(accountId, workspaceId), '500');
});

await test('a cursor that moved while the pages arrived refuses the older plan', async (t) => {
  const { store, openSecond } = await fixture(t);
  await firstSync(store, [a1, b1]);
  const second = await openSecond();
  assert.ok(
    await second.applyRemoteChanges(accountId, workspaceId, [], '50', '10'),
  );
  await assert.rejects(
    stage(store, 'token-old', '20', [a1, b1], { base: '10' }),
    { kind: 'aborted' },
  );
  assert.equal(await store.readCursor(accountId, workspaceId), '50');
});

await test('a plan that is later than the moved cursor keeps no rows and activates', async (t) => {
  const { store, openSecond } = await fixture(t);
  await firstSync(store, [a1, b1]);
  const second = await openSecond();
  await second.applyRemoteChanges(accountId, workspaceId, [], '15', '10');
  assert.equal(
    (await stage(store, 'token-2', '20', [a1, b1], { base: '10' })).length,
    2,
  );
  await fill(store, 'token-2', [a1, b1]);
  await store.activateSnapshot('token-2');
  assert.equal(await store.readCursor(accountId, workspaceId), '20');
});

await test('a restored server whose snapshot another tab took first is not taken back', async (t) => {
  const { store, openSecond } = await fixture(t);
  await firstSync(store, [a2, b1], '900');
  const second = await openSecond();
  await stage(store, 'token-slow', '500', [a1, b1]);
  await fill(store, 'token-slow', [a1, b1]);
  await stage(second, 'token-fast', '500', [a1, b1], { owner: 'engine-b' });
  await fill(second, 'token-fast', [a1, b1]);
  await second.activateSnapshot('token-fast');
  await second.applyRemoteChanges(accountId, workspaceId, [], '510', '500');
  await assert.rejects(store.activateSnapshot('token-slow'), {
    kind: 'aborted',
  });
  assert.equal(await store.readCursor(accountId, workspaceId), '510');
});

const acceptedA2 = async (): Promise<RemoteChange> => ({
  purgedFileId: null,
  file: {
    fileId: 'file-a',
    revisionId: revisionOf(a2),
    path: 'a.md',
    fileKind: 'note',
    deleted: false,
    digest: await contentDigest(textOf(a2)),
    text: null,
    document: { kind: 'document', bytes: startDocument(textOf(a2)), epoch: 1 },
  },
});

await test('a purged note leaves no document and no waiting work', async (t) => {
  const { store, run } = await fixture(t);
  await firstSync(store, [a1, b1]);
  for (const fileId of ['file-a', 'file-b'])
    await store.appendNoteWork(
      accountId,
      workspaceId,
      fileId,
      1,
      startDocument(textOf(a2)),
      'copy-one',
    );
  await store.forgetPurgedFiles(accountId, workspaceId, ['file-a']);
  for (const table of ['documents', 'documentUpdates'] as const)
    assert.equal(await run(table, (rows) => rows.count()), 1, table);
});

await test('the rest of an old page cannot bring a purged note back', async (t) => {
  const { store, run, openSecond } = await fixture(t);
  await firstSync(store, [a1, b1]);
  const second = await openSecond();
  const membership = { file: null, purgedFileId: null };
  assert.ok(
    await store.applyRemoteChanges(
      accountId,
      workspaceId,
      [membership],
      '11',
      '10',
    ),
  );
  assert.ok(
    await second.applyRemoteChanges(
      accountId,
      workspaceId,
      [{ file: null, purgedFileId: 'file-a' }],
      '20',
      '11',
    ),
  );
  assert.equal(
    await store.applyRemoteChanges(
      accountId,
      workspaceId,
      [await acceptedA2()],
      '12',
      '11',
    ),
    false,
  );
  assert.equal(await store.readCursor(accountId, workspaceId), '20');
  assert.deepEqual(
    (await store.listLocalFiles(accountId, workspaceId)).map(
      (file) => file.fileId,
    ),
    ['file-b'],
  );
  const digest = await contentDigest(textOf(a2));
  assert.equal(
    await run('contents', (rows) =>
      rows.get([serverOrigin, accountId, workspaceId, digest]),
    ),
    undefined,
  );
});

await test('an empty page of an old read moves no cursor and no sync time', async (t) => {
  const { store } = await fixture(t);
  await firstSync(store, [a1]);
  await store.applyRemoteChanges(accountId, workspaceId, [], '50', '10');
  const currentAt = await store.readCurrentAt(accountId, workspaceId);
  assert.equal(
    await store.applyRemoteChanges(
      accountId,
      workspaceId,
      [],
      '10',
      '10',
      undefined,
      [],
      '2030-01-01T00:00:00.000Z',
    ),
    false,
  );
  assert.equal(await store.readCursor(accountId, workspaceId), '50');
  assert.equal(await store.readCurrentAt(accountId, workspaceId), currentAt);
});

await test('a feed page needs the cursor of its own protocol version', async (t) => {
  const { store } = await fixture(t);
  const change = await acceptedA2();
  const apply = (fromCursor: string | null, syncVersion?: number) =>
    store.applyRemoteChanges(
      accountId,
      workspaceId,
      [change],
      '12',
      fromCursor,
      syncVersion,
    );
  assert.equal(await apply('10'), false, 'the device holds no cursor');
  assert.deepEqual(await store.listLocalFiles(accountId, workspaceId), []);
  await firstSync(store, [a1]);
  assert.equal(await apply('10', 1), false, 'the cursor has another version');
  assert.equal(await apply(null, 1), false, 'a cursor of any version is later');
  assert.equal(await store.readCursor(accountId, workspaceId), '10');
  assert.ok(await apply('10'));
  assert.equal(await store.readCursor(accountId, workspaceId), '12');
});
