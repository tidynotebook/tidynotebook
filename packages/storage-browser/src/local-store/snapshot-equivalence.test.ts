/**
 * Checks that a snapshot that keeps held files ends in the same state as a
 * snapshot that reads every file.
 *
 * One device lives through a history with a small model of the server. Its
 * database is then copied, one copy takes the snapshot with held files and
 * the other takes it in full, and every row of both must be equal.
 */
import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { contentDigest, type AcceptedChangeset } from '@tidynotebook/core';
import {
  applyDocumentUpdate,
  documentStateVector,
  readDocumentText,
  replaceDocumentText,
  startDocument,
  stateVectorCovers,
} from '@tidynotebook/note-document';
import type {
  Draft,
  LocalStore,
  QueueEntry,
  RemoteChange,
  SnapshotFile,
} from '@tidynotebook/sync';
import type { DocumentRow } from '../database.ts';
import { validateDocument, validateDocumentUpdate } from '../migrations.ts';
import { foldDocumentRow } from './documents.ts';
import { openLocalStore } from './index.ts';

const serverOrigin = 'https://notes.example.test';
const accountId = 'account-1';
const workspaceId = 'workspace-1';
const at = (minute: number): string =>
  new Date(Date.UTC(2026, 9, 3, 12, minute)).toISOString();

type ServerFile = SnapshotFile & {
  readonly digest: string;
  readonly document: Uint8Array | null;
  readonly text: string | null;
  readonly serverTime: string;
};

function joined(document: Uint8Array, update: Uint8Array): Uint8Array {
  const applied = applyDocumentUpdate(document, update);
  assert.ok(applied.ok);
  return applied.value.document;
}

/** The accepted state of one workspace, and the feed that leads to it. */
class ServerModel {
  readonly files = new Map<string, ServerFile>();
  cursor = 0;

  async accept(
    fileId: string,
    next: {
      readonly revisionId?: string;
      readonly path?: string;
      readonly deleted?: boolean;
      readonly text?: string;
      readonly update?: Uint8Array;
      readonly attachment?: string;
    },
  ): Promise<RemoteChange> {
    this.cursor += 1;
    const known = this.files.get(fileId);
    const fileKind =
      next.attachment === undefined
        ? (known?.fileKind ?? 'note')
        : 'attachment';
    let document = known?.document ?? null;
    if (fileKind === 'note') {
      const base = document ?? startDocument('');
      const written =
        next.text === undefined ? null : replaceDocumentText(base, next.text);
      assert.ok(written === null || written.ok);
      document =
        next.update === undefined
          ? written?.ok
            ? written.value.document
            : base
          : joined(base, next.update);
    }
    const text = document === null ? null : readDocumentText(document);
    const file: ServerFile = {
      fileId,
      revisionId: next.revisionId ?? `server-${String(this.cursor)}`,
      path: next.path ?? known?.path ?? `${fileId}.md`,
      fileKind,
      deleted: next.deleted ?? known?.deleted ?? false,
      digest:
        text === null
          ? (next.attachment ?? known?.digest ?? '')
          : await contentDigest(text),
      document,
      text,
      serverTime: at(this.cursor),
    };
    this.files.set(fileId, file);
    return {
      purgedFileId: null,
      cursor: String(this.cursor),
      file: {
        fileId,
        revisionId: file.revisionId,
        path: file.path,
        fileKind,
        deleted: file.deleted,
        digest: file.digest,
        text: null,
        document:
          document === null
            ? null
            : {
                kind: 'update',
                bytes: document,
                epoch: 1,
                stateVector: documentStateVector(document),
              },
      },
    };
  }

  /** Accepts a save of the device, and answers its receipt and its record. */
  async acceptSave(
    entry: QueueEntry,
  ): Promise<{ result: AcceptedChangeset; change: RemoteChange }> {
    const [revision] = entry.input.revisions;
    assert.ok(revision);
    assert.ok(revision.content.kind === 'markdown');
    const { work } = revision.content.document;
    const change = await this.accept(revision.fileId, {
      revisionId: revision.id,
      path: revision.path,
      deleted: revision.deleted,
      ...(work.kind === 'update' ? { update: work.update } : {}),
    });
    const file = this.files.get(revision.fileId);
    assert.ok(file);
    return {
      change,
      result: {
        mutationId: entry.input.mutationId,
        revisionIds: [revision.id],
        cursor: String(this.cursor),
        superseded: [],
        revisions: [
          {
            revisionId: revision.id,
            fileId: file.fileId,
            parents: revision.parents,
            path: file.path,
            deleted: file.deleted,
            digest: file.digest,
            size: 1,
            actorAccountId: accountId,
            serverTime: file.serverTime,
            message: null,
            epoch: 1,
            acceptedState: null,
            merged: true,
          },
        ],
      },
    };
  }

  purge(fileId: string): RemoteChange {
    this.cursor += 1;
    this.files.delete(fileId);
    return { file: null, purgedFileId: fileId, cursor: String(this.cursor) };
  }

  served(): readonly SnapshotFile[] {
    return [...this.files.values()].map(
      ({ fileId, revisionId, path, fileKind, deleted }) => ({
        fileId,
        revisionId,
        path,
        fileKind,
        deleted,
      }),
    );
  }
}

type Device = {
  readonly store: LocalStore;
  readonly raw: IDBDatabase;
  readonly ids: { last: number };
};

const settled = <T>(request: IDBRequest<T>): Promise<T> =>
  new Promise((resolve, reject) => {
    request.onsuccess = () => {
      resolve(request.result);
    };
    request.onerror = () => {
      reject(new Error('The test database refused a request.'));
    };
  });

async function openDevice(t: TestContext): Promise<Device> {
  const indexedDB = new IDBFactory();
  const ids = { last: 0 };
  const store = await openLocalStore(serverOrigin, {
    indexedDB,
    IDBKeyRange,
    deviceId: 'device-1',
    now: () => Date.UTC(2026, 9, 4),
    id: () => {
      ids.last += 1;
      return `local-${String(ids.last)}`;
    },
  });
  const [known] = await indexedDB.databases();
  const raw = await settled(indexedDB.open(known?.name ?? '', known?.version));
  t.after(async () => {
    raw.close();
    await store.close();
  });
  return { store, raw, ids };
}

async function copyRows(from: Device, to: Device): Promise<void> {
  to.ids.last = from.ids.last;
  for (const name of from.raw.objectStoreNames) {
    const rows: unknown[] = await settled(
      from.raw.transaction(name).objectStore(name).getAll(),
    );
    const target = to.raw.transaction(name, 'readwrite').objectStore(name);
    await settled(target.clear());
    for (const row of rows) await settled(target.put(row));
  }
}

const fields = (row: unknown): Record<string, unknown> => {
  assert.ok(typeof row === 'object' && row !== null);
  return Object.fromEntries(Object.entries(row));
};

async function rowsOf(
  device: Device,
  name: string,
): Promise<Record<string, unknown>[]> {
  const rows: unknown[] = await settled(
    device.raw.transaction(name).objectStore(name).getAll(),
  );
  return rows.map(fields);
}

const sameVector = (one: Uint8Array, other: Uint8Array): boolean =>
  stateVectorCovers(one, other) && stateVectorCovers(other, one);

/** The documents of a device as each reader sees them, with waiting work. */
async function documentsOf(device: Device): Promise<DocumentRow[]> {
  const updates = (await rowsOf(device, 'documentUpdates')).map((row) =>
    validateDocumentUpdate(row),
  );
  return (await rowsOf(device, 'documents')).map((stored) => {
    const row = validateDocument(stored);
    const folded = foldDocumentRow(
      row,
      row,
      updates.filter((update) => update.fileId === row.fileId),
    );
    assert.ok(folded);
    return folded;
  });
}

const separate = [
  'stagedSnapshots',
  'snapshotItems',
  'stagedTasks',
  'documents',
  'documentUpdates',
];

/** Every row but the staging area, which only the next snapshot reads. */
async function assertSameState(one: Device, other: Device): Promise<void> {
  for (const name of one.raw.objectStoreNames)
    if (!separate.includes(name))
      assert.deepEqual(
        await rowsOf(one, name),
        await rowsOf(other, name),
        `the rows of ${name}`,
      );
  const twins = await documentsOf(other);
  const documents = await documentsOf(one);
  assert.deepEqual(
    documents.map((row) => row.fileId),
    twins.map((row) => row.fileId),
  );
  for (const [index, row] of documents.entries()) {
    const twin = twins[index];
    assert.ok(twin);
    const label = `the document of ${row.fileId}`;
    assert.equal(row.epoch, twin.epoch, label);
    assert.equal(readDocumentText(row.bytes), readDocumentText(twin.bytes));
    assert.ok(
      sameVector(
        documentStateVector(row.bytes),
        documentStateVector(twin.bytes),
      ),
      label,
    );
    assert.ok(
      sameVector(row.appliedVector, twin.appliedVector),
      `${label}: the applied state`,
    );
    assert.deepEqual(
      row.acknowledgedVector ?? null,
      twin.acknowledgedVector ?? null,
      `${label}: the acknowledged state`,
    );
  }
}

/** Takes one snapshot of the server, and answers the files that it read. */
async function takeSnapshot(
  store: LocalStore,
  server: ServerModel,
  token: string,
  served: readonly SnapshotFile[],
  beforeActivation: () => Promise<void> = () => Promise.resolve(),
): Promise<readonly string[]> {
  const files = [...server.files.values()];
  const missing = new Set(
    await store.stageSnapshot(
      accountId,
      workspaceId,
      token,
      files.map((file) => file.revisionId),
      String(server.cursor),
      await store.readCursor(accountId, workspaceId),
      'engine-a',
      [],
      undefined,
      served,
    ),
  );
  const read = files.filter((file) => missing.has(file.revisionId));
  await store.storeSnapshotRevisions(
    accountId,
    workspaceId,
    read.map((file) => ({
      token,
      revisionId: file.revisionId,
      fileId: file.fileId,
      path: file.path,
      kind: file.fileKind,
      deleted: file.deleted,
      digest: file.digest,
      text: file.text,
      document: file.document,
      epoch: file.document === null ? null : 1,
      serverTime: file.serverTime,
    })),
  );
  await beforeActivation();
  await store.activateSnapshot(token);
  return read.map((file) => file.fileId).sort();
}

const textOf = (fileId: string): string => `# ${fileId}\n\nA line.\n`;

async function typeInto(
  store: LocalStore,
  fileId: string,
  text: string,
): Promise<void> {
  const held = await store.readNoteDocument(accountId, workspaceId, fileId);
  assert.ok(held);
  const typed = replaceDocumentText(held.bytes, text);
  assert.ok(typed.ok);
  await store.appendNoteWork(
    accountId,
    workspaceId,
    fileId,
    1,
    typed.value.document,
    'editor-1',
  );
}

async function draftOf(
  store: LocalStore,
  fileId: string,
  text: string,
): Promise<Draft> {
  const held = await store.readCachedNote(accountId, workspaceId, fileId);
  assert.ok(held);
  return {
    accountId,
    workspaceId,
    workingCopyId: `copy-${fileId}`,
    fileId,
    baseRevisionId: held.baseRevisionId,
    text,
    path: held.path,
    deleted: false,
    sequence: 1,
  };
}

async function save(
  store: LocalStore,
  fileId: string,
  text: string,
): Promise<QueueEntry> {
  const draft = await draftOf(store, fileId, text);
  await store.saveDraft(draft);
  const entry = await store.checkpoint(draft, null, 'text');
  assert.ok(entry);
  return entry;
}

async function apply(
  store: LocalStore,
  changes: readonly RemoteChange[],
  cursor: number,
): Promise<void> {
  assert.ok(
    await store.applyRemoteChanges(
      accountId,
      workspaceId,
      changes,
      String(cursor),
      await store.readCursor(accountId, workspaceId),
    ),
  );
}

const untouched = [
  'plain-1',
  'plain-2',
  'plain-3',
  'recovered',
  'trashed-before',
];

/** A device that met each kind of change, and the server it must reach. */
async function livedHistory(t: TestContext) {
  const device = await openDevice(t);
  const { store } = device;
  const server = new ServerModel();
  for (const fileId of [
    ...untouched,
    'drafted',
    'edited-by-feed',
    'edited-later',
    'late-answer',
    'local-move',
    'local-trash',
    'merged-answer',
    'moved-by-feed',
    'moved-later',
    'purged-later',
    'restored-later',
    'saved',
    'trashed-by-feed',
    'trashed-later',
    'typing',
    'typed-and-edited',
    'unsent',
  ])
    await server.accept(fileId, { text: textOf(fileId) });
  for (const fileId of ['trashed-before', 'restored-later'])
    await server.accept(fileId, { deleted: true });
  await server.accept('picture', { attachment: 'digest-1', path: 'p.png' });
  await server.accept('picture-moved', {
    attachment: 'digest-2',
    path: 'old.png',
  });
  await takeSnapshot(store, server, 'token-first', []);

  await store.addRecovery(accountId, workspaceId, {
    fileId: 'recovered',
    path: 'recovered.md',
    text: 'A kept text.\n',
    reason: 'save_refused',
  });
  await typeInto(store, 'typed-and-edited', `local\n${textOf('x')}`);
  await apply(
    store,
    [
      await server.accept('edited-by-feed', { text: '# Edited\n' }),
      await server.accept('moved-by-feed', { path: 'moved.md' }),
      await server.accept('trashed-by-feed', { deleted: true }),
      await server.accept('typed-and-edited', {
        text: `${textOf('typed-and-edited')}remote\n`,
      }),
    ],
    server.cursor,
  );

  const saved = await server.acceptSave(
    await save(store, 'saved', '# Saved\n'),
  );
  await store.acknowledge(accountId, [saved.result]);
  await apply(store, [saved.change], server.cursor);

  // Another device writes first, so the answer is late and names merged work.
  const late = await save(
    store,
    'late-answer',
    `mine\n${textOf('late-answer')}`,
  );
  const before = await server.accept('late-answer', {
    text: `${textOf('late-answer')}theirs\n`,
  });
  const lateAnswer = await server.acceptSave(late);
  await apply(store, [before, lateAnswer.change], server.cursor);
  await store.acknowledge(accountId, [lateAnswer.result]);

  const merged = await save(
    store,
    'merged-answer',
    `mine\n${textOf('merged-answer')}`,
  );
  await server.accept('merged-answer', {
    text: `${textOf('merged-answer')}theirs\n`,
  });
  await store.acknowledge(accountId, [
    (await server.acceptSave(merged)).result,
  ]);

  await store.saveDraft(await draftOf(store, 'drafted', '# A draft\n'));
  await save(store, 'unsent', '# Not sent\n');
  await typeInto(store, 'typing', `# typing\n\nA line and more.\n`);
  await store.moveFiles(accountId, workspaceId, [
    { fileId: 'local-move', toPath: 'local/moved.md' },
  ]);
  await store.trashFiles(accountId, workspaceId, ['local-trash']);

  await server.accept('edited-later', { text: '# Later\n' });
  await server.accept('moved-later', { path: 'later/moved.md' });
  await server.accept('trashed-later', { deleted: true });
  await server.accept('restored-later', { deleted: false });
  await server.accept('picture-moved', { path: 'new.png' });
  await server.accept('new-later', { text: '# New\n' });
  server.purge('purged-later');
  return { device, server };
}

await test('held files leave the same state as a full download', async (t) => {
  const { device, server } = await livedHistory(t);
  const full = await openDevice(t);
  await copyRows(device, full);
  const read = await takeSnapshot(
    device.store,
    server,
    'token-next',
    server.served(),
  );
  const all = [...server.files.keys()].sort();
  assert.deepEqual(
    all.filter((fileId) => !read.includes(fileId)),
    ['picture', ...untouched].sort(),
    'only files that no work touched since the last snapshot are held',
  );
  assert.deepEqual(
    await takeSnapshot(full.store, server, 'token-next', []),
    all,
  );
  await assertSameState(device, full);
});

await test('work of this device during the download leaves the same state', async (t) => {
  const { device, server } = await livedHistory(t);
  const full = await openDevice(t);
  await copyRows(device, full);
  const held = await device.store.readNoteDocument(
    accountId,
    workspaceId,
    'plain-1',
  );
  assert.ok(held);
  const typed = replaceDocumentText(held.bytes, '# plain-1\n\nA new line.\n');
  assert.ok(typed.ok);
  const work = async (store: LocalStore): Promise<void> => {
    await store.appendNoteWork(
      accountId,
      workspaceId,
      'plain-1',
      1,
      typed.value.document,
      'editor-1',
    );
    await store.saveDraft(await draftOf(store, 'plain-2', '# A draft\n'));
    await store.trashFiles(accountId, workspaceId, ['recovered']);
    await store.saveDraft(await draftOf(store, 'plain-3', textOf('plain-3')));
  };
  const read = await takeSnapshot(
    device.store,
    server,
    'token-next',
    server.served(),
    () => work(device.store),
  );
  assert.ok(!read.includes('plain-1'));
  await takeSnapshot(full.store, server, 'token-next', [], () =>
    work(full.store),
  );
  await assertSameState(device, full);
});

await test('a feed page of another tab during the download refuses the held files', async (t) => {
  const { device, server } = await livedHistory(t);
  const files = server.served();
  await assert.rejects(
    takeSnapshot(device.store, server, 'token-next', files, () =>
      apply(
        device.store,
        [{ file: null, purgedFileId: null }],
        server.cursor - 1,
      ),
    ),
    { kind: 'aborted' },
  );
});

await test('a large workspace activates in one transaction', async (t) => {
  const device = await openDevice(t);
  const server = new ServerModel();
  const many = Array.from({ length: 300 }, (_, index) => `n-${String(index)}`);
  for (const fileId of many) await server.accept(fileId, { text: fileId });
  await takeSnapshot(device.store, server, 'token-first', []);
  assert.deepEqual(
    await takeSnapshot(device.store, server, 'token-held', server.served()),
    [],
  );
  assert.equal(
    (await takeSnapshot(device.store, server, 'token-full', [])).length,
    many.length,
  );
});
