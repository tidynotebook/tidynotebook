/**
 * Local drafts, immutable checkpoints, and the sync queue.
 *
 * Dexie runs against `fake-indexeddb` here, injected through the Dexie
 * constructor options. That proves the transaction boundaries, the partition
 * keys, the local branch rule, and the failure kinds of this code. It does not
 * prove real browser durability: eviction, persistent storage permission,
 * private mode limits, and actual quota behavior differ per browser and per
 * device, and remain evidence for the authorized device stage.
 *
 * Every test builds its own `IDBFactory`, so runs never share state.
 */
import {
  advanceCoverage,
  applyDocumentUpdate,
  documentStateVector,
  openDocumentSession,
  encodeDocumentDelta,
  readDocumentText,
  replaceDocumentText,
  startDocument,
} from '@tidynotebook/note-document';
import { editorBinding } from '@tidynotebook/note-document/editor-bridge';
import { markRelease04, storeRelease04Save } from './support/release-0-4.ts';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import process from 'node:process';
import test from 'node:test';
import {
  IDBFactory,
  IDBIndex as FakeIndex,
  IDBKeyRange as FakeKeyRange,
  IDBRequest as FakeRequest,
} from 'fake-indexeddb';
import {
  completeTask,
  contentDigest,
  type AcceptedChangeset,
  type AcceptedRevision,
  type Task,
  type TaskFeedRecord,
} from '@tidynotebook/core';
import {
  createNote,
  isLocalStorageError,
  LocalStorageError,
  parkRefusedSave,
  pullNew,
  type Draft,
  type LocalChange,
  type LocalStore,
  type QueueEntry,
  type TaskQueueEntry,
} from '@tidynotebook/sync';
import {
  createDatabase,
  currentSchemaVersion,
  metaKey,
  migrationSteps,
  openLocalStore,
  partitionRange,
  type LocalStoreOptions,
  type MetaRow,
} from '@tidynotebook/storage-browser';
import {
  parkedSaveLines,
  parkedSaveReason,
  parkedSaves,
  type ParkedSave,
} from '../../apps/web/src/lib/parked-saves.ts';
import {
  discardParked,
  keepParkedAsNote,
  retryParked,
} from '../../apps/web/src/features/attention/parked-actions.ts';
import {
  startingSyncState,
  syncFooter,
  syncQueueOf,
  syncStateOfQueue,
} from '../../apps/web/src/lib/sync-state.ts';
import { recoverWorkspaceAccess } from '../../apps/web/src/lib/workspace-recovery.ts';
import { rowsForList } from '../../apps/web/src/features/tasks/lists.ts';
import { tasksWithPending } from '../../apps/web/src/features/tasks/pending.ts';
import {
  completionPauseMs,
  createCompletionFeedback,
  taskKey,
  tasksDuringCompletion,
} from '../../apps/web/src/features/tasks/completion-feedback.ts';

const origin = 'https://notes.example.test';

/** A counted clock, so every record carries a distinct client time. */
function createClock(): () => number {
  let current = Date.parse('2026-09-06T10:00:00.000Z');
  return () => {
    current += 1000;
    return current;
  };
}

/** A counted identifier source, so a failure names the record that differs. */
function createIds(prefix: string): () => string {
  let next = 0;
  return () => {
    next += 1;
    return `${prefix}-${String(next).padStart(4, '0')}`;
  };
}

/** One isolated database and the options that open it. */
type Backend = {
  readonly name: string;
  readonly factory: IDBFactory;
  options: (extra?: Partial<LocalStoreOptions>) => LocalStoreOptions;
};

function createBackend(prefix: string): Backend {
  const factory = new IDBFactory();
  const name = `tidynotebook-${prefix}`;
  return {
    name,
    factory,
    options: (extra = {}) => ({
      indexedDB: factory,
      IDBKeyRange: FakeKeyRange,
      databaseName: name,
      now: createClock(),
      id: createIds(prefix),
      deviceId: `device-${prefix}`,
      ...extra,
    }),
  };
}

/** One editor working copy of one note. */
function draftOf(
  accountId: string,
  workspaceId: string,
  fileId: string,
  workingCopyId: string,
  text: string,
  extra: Partial<Draft> = {},
): Draft {
  return {
    accountId,
    workspaceId,
    workingCopyId,
    fileId,
    baseRevisionId: null,
    text,
    path: 'notes/one.md',
    deleted: false,
    sequence: 1,
    ...extra,
  };
}

await test('workspace access recovery copies queued text before it clears the old partition', async () => {
  const backend = createBackend('access-recovery');
  const store = await openLocalStore(origin, backend.options());
  try {
    const accountId = randomUUID();
    const old = {
      workspaceId: randomUUID(),
      name: 'Team',
      role: 'editor',
      personal: false,
    } as const;
    const personal = {
      workspaceId: randomUUID(),
      name: 'Personal',
      role: 'owner',
      personal: true,
    } as const;
    const fileId = randomUUID();
    const draft = draftOf(
      accountId,
      old.workspaceId,
      fileId,
      randomUUID(),
      'Unsent text',
    );
    await createNote(store, draft);
    const notice = await recoverWorkspaceAccess(
      store,
      accountId,
      old,
      [personal],
      true,
      async (draft) => {
        await createNote(store, draft);
        return draft.path;
      },
    );
    assert.equal(
      notice?.message,
      'You no longer have access to Team. Your unsent text is in Personal, in the folder From Team.',
    );
    const [recovered] = await store.listLocalFiles(
      accountId,
      personal.workspaceId,
    );
    assert.ok(recovered);
    assert.deepEqual(notice?.note, {
      workspaceId: personal.workspaceId,
      fileId: recovered.fileId,
    });
    assert.deepEqual(await store.pending(accountId, old.workspaceId), []);
    assert.deepEqual(
      await store.listLocalFiles(accountId, old.workspaceId),
      [],
    );
    assert.deepEqual(
      await store.workspaceAccessCopies(accountId, old.workspaceId),
      [],
    );
    assert.deepEqual(
      (await store.workspaceAccessCopies(accountId, personal.workspaceId)).map(
        ({ path, text }) => ({ path, text }),
      ),
      [{ path: 'From Team/one.md', text: 'Unsent text' }],
    );
  } finally {
    await store.close();
  }
});

await test('access loss leaves no recovery copy when a draft and document match the accepted note', async () => {
  for (const removed of [false, true]) {
    const store = await openLocalStore(
      origin,
      createBackend('clean-access-loss').options(),
    );
    try {
      const accountId = randomUUID();
      const fileId = randomUUID();
      const revisionId = randomUUID();
      const old = {
        workspaceId: randomUUID(),
        name: 'Team',
        role: removed ? 'viewer' : 'editor',
        personal: false,
      } as const;
      const personal = {
        workspaceId: randomUUID(),
        name: 'Personal',
        role: 'owner',
        personal: true,
      } as const;
      const draft = draftOf(
        accountId,
        old.workspaceId,
        fileId,
        randomUUID(),
        'Already saved here.\n',
        { baseRevisionId: revisionId },
      );
      const bytes = startDocument(draft.text);
      await store.applyRemoteChanges(
        accountId,
        old.workspaceId,
        [
          {
            file: {
              fileId,
              revisionId,
              path: draft.path,
              fileKind: 'note',
              deleted: false,
              digest: await contentDigest(draft.text),
              text: draft.text,
              document: { kind: 'document', bytes, epoch: 1 },
            },
            purgedFileId: null,
          },
        ],
        '1',
      );
      await store.saveDraft(draft);
      await store.appendNoteWork(
        accountId,
        old.workspaceId,
        fileId,
        1,
        bytes,
        draft.workingCopyId,
      );
      assert.deepEqual(await store.pending(accountId, old.workspaceId), []);
      const notice = await recoverWorkspaceAccess(
        store,
        accountId,
        old,
        removed ? [personal] : [personal, { ...old, role: 'viewer' }],
        removed,
        async () => assert.fail('A clean note must not be copied.'),
      );
      assert.deepEqual(
        notice,
        removed ? { message: 'You no longer have access to Team.' } : null,
      );
      assert.equal(
        await store.readDraft(accountId, old.workspaceId, draft.workingCopyId),
        null,
      );
    } finally {
      await store.close();
    }
  }
});

/** Accepts every revision of a queued mutation, as the server would. */
function acceptanceOf(
  entry: QueueEntry | null,
  accountId: string,
  cursor: string,
): AcceptedChangeset {
  assert.ok(entry !== null, 'the mutation must be queued');
  const revisions: AcceptedRevision[] = entry.input.revisions.map(
    (revision) => ({
      revisionId: revision.id,
      fileId: revision.fileId,
      parents: revision.parents,
      path: revision.path,
      deleted: revision.deleted,
      // The workspace derives the text and its digest from the accepted
      // document, so the acceptance states what it wrote (record 0081).
      digest:
        revision.content.kind === 'attachment'
          ? revision.content.digest
          : 'a'.repeat(64),
      size: 0,
      actorAccountId: accountId,
      serverTime: '2026-09-06T12:00:00.000Z',
      message: revision.message,
      epoch: revision.content.kind === 'markdown' ? 1 : null,
      acceptedState: null,
      merged: false,
    }),
  );
  return {
    mutationId: entry.input.mutationId,
    revisionIds: revisions.map((revision) => revision.revisionId),
    cursor,
    revisions,
    superseded: [],
  };
}

/**
 * Wraps an IndexedDB factory so one store method fails on demand.
 *
 * A browser reports a full profile as a `QuotaExceededError` and a refused
 * transaction as an abort. `fake-indexeddb` simulates neither, so the test
 * injects the failure at the store boundary and checks that the whole
 * transaction rolls back and that the caller receives the right kind.
 */
function createFailingFactory(
  base: IDBFactory,
  failure: () => {
    store: string;
    method: string;
    error: Error;
    reject?: (args: readonly unknown[]) => boolean;
  } | null,
): IDBFactory {
  const bind = (target: object, property: string | symbol): unknown => {
    const value: unknown = Reflect.get(target, property, target);
    return typeof value === 'function' ? value.bind(target) : value;
  };
  const wrapStore = (store: IDBObjectStore): IDBObjectStore =>
    new Proxy(store, {
      get(target, property) {
        const chosen = failure();
        if (
          chosen !== null &&
          chosen.store === target.name &&
          chosen.method === property
        )
          return (...args: readonly unknown[]): unknown => {
            if (chosen.reject === undefined || chosen.reject(args))
              throw chosen.error;
            const method: unknown = Reflect.get(target, property, target);
            if (typeof method !== 'function') return method;
            return Reflect.apply(method, target, args);
          };
        return bind(target, property);
      },
    });
  // Dexie builds its storage stack from `transaction.db`, so the wrapper has
  // to travel back through that member as well.
  const wrapTransaction = (transaction: IDBTransaction): IDBTransaction =>
    new Proxy(transaction, {
      get(target, property) {
        if (property === 'objectStore')
          return (name: string) => wrapStore(target.objectStore(name));
        if (property === 'db') return wrapDatabase(target.db);
        return bind(target, property);
      },
    });
  const wrapDatabase = (database: IDBDatabase): IDBDatabase =>
    new Proxy(database, {
      get(target, property) {
        if (property === 'transaction')
          return (
            names: string | readonly string[],
            mode?: IDBTransactionMode,
          ) => {
            const stores = typeof names === 'string' ? names : [...names];
            return wrapTransaction(
              mode === undefined
                ? target.transaction(stores)
                : target.transaction(stores, mode),
            );
          };
        return bind(target, property);
      },
    });
  return new Proxy(base, {
    get(target, property) {
      if (property !== 'open') return bind(target, property);
      return (name: string, version?: number): IDBOpenDBRequest => {
        const request =
          version === undefined
            ? target.open(name)
            : target.open(name, version);
        return new Proxy(request, {
          get(requestTarget, requestProperty) {
            if (requestProperty === 'result') {
              const result: unknown = requestTarget.result;
              return result instanceof Object
                ? wrapDatabase(requestTarget.result)
                : result;
            }
            return bind(requestTarget, requestProperty);
          },
          set(requestTarget, requestProperty, value: unknown) {
            return Reflect.set(requestTarget, requestProperty, value);
          },
        });
      };
    },
  });
}

/** The stored meta record, or a test failure when the database holds none. */
async function storedMeta(
  tables: ReturnType<typeof createDatabase>['tables'],
): Promise<MetaRow> {
  const meta = await tables.meta.get(metaKey);
  assert.ok(meta !== undefined, 'the database holds no meta record');
  return meta;
}

/** Reads rows that the port does not expose, for storage level checks. */
async function withRawDatabase<T>(
  backend: Backend,
  run: (tables: ReturnType<typeof createDatabase>['tables']) => Promise<T>,
): Promise<T> {
  const { db, tables } = createDatabase(backend.name, {
    indexedDB: backend.factory,
    IDBKeyRange: FakeKeyRange,
  });
  await db.open();
  try {
    return await run(tables);
  } finally {
    db.close();
  }
}

await test('a draft save and a checkpoint commit as one transaction each', async () => {
  const backend = createBackend('basic');
  const store: LocalStore = await openLocalStore(origin, backend.options());
  const account = randomUUID();
  const workspace = randomUUID();
  const file = randomUUID();
  const draft = draftOf(account, workspace, file, 'copy-a', '# One\n');

  await store.saveDraft(draft);
  assert.deepEqual(await store.readDraft(account, workspace, 'copy-a'), draft);
  assert.deepEqual(await store.readCachedNote(account, workspace, file), {
    fileId: file,
    path: 'notes/one.md',
    text: '# One\n',
    deleted: false,
    workingCopyId: 'copy-a',
    sequence: 1,
    baseRevisionId: null,
    stale: false,
    acceptedText: null,
    acceptedPath: null,
    acceptedRevisionId: null,
    // No checkpoint has started the document of the note yet.
    document: null,
  });

  const entry = await store.checkpoint(draft, null, 'text');
  assert.notEqual(entry, null);
  assert.equal(entry?.state, 'pending');
  assert.equal(entry?.digest, null);
  assert.equal(entry?.input.deviceId, 'device-basic');
  // A file the server has not accepted yet must not exist there.
  assert.deepEqual(entry?.input.expectedHeads, { [file]: null });
  const revision = entry?.input.revisions[0];
  assert.equal(revision?.parents.length, 0);
  // The save carries the work of this device, not its text (record 0081).
  assert.equal(revision?.content.kind, 'markdown');
  assert.equal(
    revision?.content.kind === 'markdown'
      ? revision.content.document.work.kind
      : null,
    'update',
  );

  const checkpoints = await store.listCheckpoints(account, workspace, file);
  assert.equal(checkpoints.length, 1);
  assert.equal(checkpoints[0]?.accepted, false);
  assert.equal(checkpoints[0]?.message, null);
  assert.deepEqual(await store.pending(account, workspace), [entry]);
  await store.close();
});

await test('a deletion checkpoint submits a tombstone with no text', async () => {
  const backend = createBackend('tombstone');
  const store: LocalStore = await openLocalStore(origin, backend.options());
  const account = randomUUID();
  const workspace = randomUUID();
  const file = randomUUID();
  const draft = draftOf(account, workspace, file, 'copy-a', '# Body\n');

  await store.saveDraft(draft);
  assert.notEqual(await store.checkpoint(draft, null, 'text'), null);

  const removed = { ...draft, deleted: true, sequence: 2 };
  await store.saveDraft(removed);
  const entry = await store.checkpoint(removed, null, 'text');
  const revision = entry?.input.revisions[0];
  assert.equal(revision?.deleted, true);
  // A deletion carries no text work at all. It states the complete state
  // that this device had seen, so the workspace can refuse a deletion that
  // would hide an edit of another device (record 0083).
  assert.equal(
    revision?.content.kind === 'markdown'
      ? revision.content.document.work.kind
      : null,
    'none',
  );
  assert.ok(
    revision?.content.kind === 'markdown' &&
      (revision.content.document.observed?.byteLength ?? 0) > 0,
  );
  await store.close();
});

await test('an unchanged checkpoint is suppressed and a named one is not', async () => {
  const backend = createBackend('unchanged');
  const store = await openLocalStore(origin, backend.options());
  const account = randomUUID();
  const workspace = randomUUID();
  const file = randomUUID();
  const draft = draftOf(account, workspace, file, 'copy-a', 'text\n');

  await store.saveDraft(draft);
  assert.notEqual(await store.checkpoint(draft, null, 'text'), null);
  assert.equal(await store.checkpoint(draft, null, 'text'), null);
  assert.notEqual(
    await store.checkpoint(draft, 'before the rewrite', 'text'),
    null,
  );

  const changed = { ...draft, text: 'text and more\n', sequence: 2 };
  await store.saveDraft(changed);
  assert.notEqual(await store.checkpoint(changed, null, 'text'), null);

  const checkpoints = await store.listCheckpoints(account, workspace, file);
  assert.deepEqual(
    checkpoints.map((entry) => entry.message),
    [null, 'before the rewrite', null],
  );
  // Every checkpoint after the first has exactly one parent, and it is the
  // previous checkpoint of the same working copy.
  assert.deepEqual(checkpoints[1]?.parents, [checkpoints[0]?.revisionId]);
  assert.deepEqual(checkpoints[2]?.parents, [checkpoints[1]?.revisionId]);
  await store.close();
});

await test('an unchanged working copy retains its version receipt without a new version', async () => {
  const backend = createBackend('accepted');
  let failing = false;
  const factory = createFailingFactory(backend.factory, () =>
    failing
      ? {
          store: 'drafts',
          method: 'put',
          error: new DOMException('forced abort', 'AbortError'),
        }
      : null,
  );
  const store = await openLocalStore(
    origin,
    backend.options({ indexedDB: factory }),
  );
  const account = randomUUID();
  const workspace = randomUUID();
  const file = randomUUID();
  const first = draftOf(account, workspace, file, 'copy-a', 'body\n');
  await store.saveDraft(first);
  const entry = await store.checkpoint(first, null, 'text');
  const revisionId = entry?.input.revisions[0]?.id ?? '';
  await store.acknowledge(account, acceptanceOf(entry, account, '10'));
  await withRawDatabase(backend, async (tables) => {
    await tables.drafts.delete([origin, account, workspace, 'copy-a']);
  });
  assert.deepEqual(await store.readCachedNote(account, workspace, file), {
    fileId: file,
    path: 'notes/one.md',
    text: 'body\n',
    deleted: false,
    sequence: 0,
    baseRevisionId: revisionId,
    stale: false,
    acceptedText: null,
    acceptedPath: 'notes/one.md',
    acceptedRevisionId: revisionId,
    document: await store.readNoteDocument(account, workspace, file),
  });

  // A second tab opens the accepted head and leaves without typing.
  const reopened = draftOf(account, workspace, file, 'copy-b', 'body\n', {
    baseRevisionId: revisionId,
  });
  await store.saveDraft(reopened);
  assert.equal(
    (await store.readFileSaveSnapshot(account, workspace, file))
      .hasUncheckpointedDraft,
    true,
  );
  failing = true;
  await assert.rejects(
    store.checkpoint(reopened, null, 'text'),
    (failure: unknown) =>
      isLocalStorageError(failure) && failure.kind === 'aborted',
  );
  failing = false;
  assert.equal(
    (await store.readFileSaveSnapshot(account, workspace, file))
      .hasUncheckpointedDraft,
    true,
  );
  assert.deepEqual(await store.pending(account, workspace), []);
  assert.equal(await store.checkpoint(reopened, null, 'text'), null);
  assert.equal(
    (await store.readFileSaveSnapshot(account, workspace, file))
      .hasUncheckpointedDraft,
    false,
  );
  await store.saveDraft(reopened);
  assert.equal(
    (await store.readFileSaveSnapshot(account, workspace, file))
      .hasUncheckpointedDraft,
    false,
  );
  assert.deepEqual(await store.pending(account, workspace), []);
  assert.equal(
    (await store.listCheckpoints(account, workspace, file)).length,
    1,
  );
  // A newer edit is still uncheckpointed work. The prior receipt cannot
  // claim that this text reached a version or the accepted head.
  await store.saveDraft({ ...reopened, sequence: 2, text: 'new work\n' });
  const newer = await store.readFileSaveSnapshot(account, workspace, file);
  assert.equal(newer.hasUncheckpointedDraft, true);
  assert.equal(newer.acceptedHeadRevisionId, revisionId);
  assert.deepEqual(await store.pending(account, workspace), []);
  const notifications: string[] = [];
  const stop = store.subscribe((change) => notifications.push(change.kind));
  await store.dropDraft(account, workspace, reopened.workingCopyId);
  assert.deepEqual(
    notifications,
    ['draft'],
    'An unchanged file needs no file notification.',
  );
  stop();
  await store.close();
});

await test('leaving a clean accepted document does not replace another draft', async () => {
  const backend = createBackend('clean-document-open');
  const store = await openLocalStore(origin, backend.options());
  const account = randomUUID();
  const workspace = randomUUID();
  const file = randomUUID();
  await cacheHeldNote(store, account, workspace, file, 'accepted body\n');

  const otherDraft = draftOf(
    account,
    workspace,
    file,
    'copy-a',
    'unsaved body\n',
    {
      baseRevisionId: 'rev-1',
    },
  );
  const clean = draftOf(account, workspace, file, 'copy-b', 'accepted body\n', {
    baseRevisionId: 'rev-1',
    sequence: otherDraft.sequence + 1,
  });
  await store.saveDraft(otherDraft);
  const source = { kind: 'document', epoch: 1 } as const;
  assert.equal(await store.checkpoint(clean, null, source), null);
  assert.equal(
    await store.readDraft(account, workspace, clean.workingCopyId),
    null,
  );
  assert.equal(
    (await store.readCachedNote(account, workspace, file))?.text,
    otherDraft.text,
  );
  assert.deepEqual(await store.pending(account, workspace), []);
  await store.close();
});

await test('an unchanged document checkpoint keeps a buffer ahead of its document', async () => {
  const backend = createBackend('checkpoint-before-append');
  const store = await openLocalStore(origin, backend.options());
  const account = randomUUID();
  const workspace = randomUUID();
  const file = randomUUID();
  const versionText = 'accepted body\n';
  const draft = draftOf(
    account,
    workspace,
    file,
    'copy-a',
    versionText + 'last key\n',
    {
      baseRevisionId: 'rev-1',
    },
  );
  try {
    await cacheHeldNote(store, account, workspace, file, versionText);
    assert.equal(
      await store.checkpoint(draft, null, { kind: 'document', epoch: 1 }),
      null,
    );
    assert.deepEqual(await store.pending(account, workspace), []);
  } finally {
    await store.close();
  }

  const reopened = await openLocalStore(origin, backend.options());
  try {
    const cached = await reopened.readCachedNote(account, workspace, file);
    assert.equal(cached?.text, draft.text);
    assert.ok(cached?.document);
    assert.equal(readDocumentText(cached.document.bytes), versionText);
    assert.equal(
      (await reopened.readFileSaveSnapshot(account, workspace, file))
        .hasUncheckpointedDraft,
      true,
    );
  } finally {
    await reopened.close();
  }
});

await test('a cached local deletion does not reopen accepted content', async () => {
  const backend = createBackend('deleted-cache');
  const store = await openLocalStore(origin, backend.options());
  const account = randomUUID();
  const workspace = randomUUID();
  const file = randomUUID();
  const deleted = {
    ...draftOf(account, workspace, file, 'copy-a', 'old body\n'),
    deleted: true,
  };

  await store.saveDraft(deleted);

  assert.deepEqual(await store.readCachedNote(account, workspace, file), {
    fileId: file,
    path: 'notes/one.md',
    text: 'old body\n',
    deleted: true,
    workingCopyId: 'copy-a',
    sequence: 1,
    baseRevisionId: null,
    stale: false,
    acceptedText: null,
    acceptedPath: null,
    acceptedRevisionId: null,
    // No checkpoint has started the document of the note yet.
    document: null,
  });
  await store.close();
});

await test('discarding a draft keeps its queued version and local head', async () => {
  const backend = createBackend('drop-draft-queued');
  const store = await openLocalStore(origin, backend.options());
  const account = randomUUID();
  const workspace = randomUUID();
  const file = randomUUID();
  const draft = draftOf(account, workspace, file, 'copy-a', 'queued text\n');
  const entry = await store.checkpoint(draft, null, 'text');
  assert.ok(entry);
  const revision = entry.input.revisions[0]?.id;
  const events: string[] = [];
  const stop = store.subscribe((change) => events.push(change.kind));
  await store.dropDraft(account, workspace, draft.workingCopyId);
  assert.equal(
    await store.readDraft(account, workspace, draft.workingCopyId),
    null,
  );
  const snapshot = await store.readFileSaveSnapshot(account, workspace, file);
  assert.equal(snapshot.localHeadRevisionId, revision);
  assert.equal(snapshot.queueState, 'pending');
  assert.equal((await store.pending(account, workspace)).length, 1);
  assert.deepEqual(events, ['draft']);
  events.length = 0;
  await store.dropDraft(account, workspace, draft.workingCopyId);
  assert.deepEqual(events, []);
  stop();
  await store.close();
});

await test('stale draft archival and checked removal are one version-bound transaction', async () => {
  const backend = createBackend('atomic-stale-discard');
  let failingStore: string | null = null;
  const factory = createFailingFactory(backend.factory, () =>
    failingStore === null
      ? null
      : {
          store: failingStore,
          method: 'put',
          error: new DOMException('forced recovery abort', 'AbortError'),
        },
  );
  const store = await openLocalStore(
    origin,
    backend.options({ indexedDB: factory }),
  );
  const account = randomUUID();
  const workspace = randomUUID();
  const file = randomUUID();
  try {
    const seed = draftOf(account, workspace, file, 'seed', 'Accepted A.\n');
    const created = await store.checkpoint(seed, null, 'text');
    assert.ok(created);
    const base = created.input.revisions[0]?.id;
    assert.ok(base);
    await store.acknowledge(account, acceptanceOf(created, account, '1'));
    await store.dropDraft(account, workspace, seed.workingCopyId);
    const first = {
      ...seed,
      workingCopyId: 'changing-copy',
      baseRevisionId: base,
      text: 'First local draft.\n',
    };
    await store.saveDraft(first);
    const accepted = randomUUID();
    const before = await store.readNoteDocument(account, workspace, file);
    assert.ok(before);
    const remoteText = 'Accepted B.\n';
    const remote = replaceDocumentText(before.bytes, remoteText);
    assert.ok(remote.ok);
    await store.applyRemoteChanges(
      account,
      workspace,
      [
        {
          file: {
            fileId: file,
            revisionId: accepted,
            path: first.path,
            fileKind: 'note',
            deleted: false,
            digest: await contentDigest(remoteText),
            text: remoteText,
            document: {
              kind: 'document',
              bytes: remote.value.document,
              epoch: 1,
            },
          },
          purgedFileId: null,
        },
      ],
      '2',
    );
    assert.equal(
      (await store.readCachedNote(account, workspace, file))?.stale,
      true,
    );
    const old = await store.readDraft(account, workspace, first.workingCopyId);
    assert.ok(old);
    const newer = {
      ...old,
      text: 'Newer same-copy draft.\n',
      sequence: old.sequence + 1,
    };
    await store.saveDraft(newer);
    const changes: string[] = [];
    const stop = store.subscribe((change) => changes.push(change.kind));
    try {
      await assert.rejects(
        store.dropDraft(account, workspace, first.workingCopyId, {
          expected: old,
          recoveryId: 'checked-recovery',
        }),
        (failure: unknown) =>
          isLocalStorageError(failure) && failure.kind === 'stale',
      );
      assert.equal(
        (await store.readDraft(account, workspace, first.workingCopyId))?.text,
        newer.text,
      );
      assert.deepEqual(await store.recover(account, workspace), []);
      assert.deepEqual(changes, []);
      // A remote draft refresh can change text without advancing local keys.
      const sameSequence = {
        ...newer,
        text: 'Changed text at the same sequence.\n',
      };
      await store.saveDraft(sameSequence);
      changes.length = 0;
      await assert.rejects(
        store.dropDraft(account, workspace, first.workingCopyId, {
          expected: newer,
          recoveryId: 'checked-recovery',
        }),
        (failure: unknown) =>
          isLocalStorageError(failure) && failure.kind === 'stale',
      );
      assert.equal(
        (await store.readDraft(account, workspace, first.workingCopyId))?.text,
        sameSequence.text,
      );
      assert.deepEqual(await store.recover(account, workspace), []);
      assert.deepEqual(changes, []);
      // Neither an archive failure nor a later head-write failure can leave
      // a partial archive or discard behind.
      for (const table of ['recovery', 'acceptedFiles']) {
        failingStore = table;
        await assert.rejects(
          store.dropDraft(account, workspace, first.workingCopyId, {
            expected: sameSequence,
            recoveryId: 'checked-recovery',
          }),
          (failure: unknown) =>
            isLocalStorageError(failure) && failure.kind === 'aborted',
        );
        failingStore = null;
        assert.equal(
          (await store.readDraft(account, workspace, first.workingCopyId))
            ?.text,
          sameSequence.text,
        );
        assert.equal(
          (await store.readFileSaveSnapshot(account, workspace, file))
            .localHeadRevisionId,
          base,
        );
        assert.deepEqual(await store.recover(account, workspace), []);
        assert.deepEqual(changes, []);
      }
      await store.dropDraft(account, workspace, first.workingCopyId, {
        expected: sameSequence,
        recoveryId: 'checked-recovery',
      });
      assert.equal(
        await store.readDraft(account, workspace, first.workingCopyId),
        null,
      );
      const archived = await store.recover(account, workspace);
      assert.equal(archived.length, 1);
      assert.equal(archived[0]?.text, sameSequence.text);
      assert.equal(archived[0]?.reason, 'stale_draft');
      assert.equal(
        (await store.readFileSaveSnapshot(account, workspace, file))
          .localHeadRevisionId,
        accepted,
      );
      assert.deepEqual(changes, ['draft', 'conflict', 'file']);
      changes.length = 0;
      await store.dropDraft(account, workspace, first.workingCopyId, {
        expected: sameSequence,
        recoveryId: 'checked-recovery',
      });
      assert.deepEqual(await store.recover(account, workspace), archived);
      assert.deepEqual(changes, []);
      // An old decision retried after a new writer reused the identity must
      // not remove the new lifetime's work or replace its existing archive.
      const after = {
        ...sameSequence,
        baseRevisionId: accepted,
        text: 'Work after discard.\n',
        sequence: 3,
      };
      await store.saveDraft(after);
      changes.length = 0;
      await assert.rejects(
        store.dropDraft(account, workspace, first.workingCopyId, {
          expected: sameSequence,
          recoveryId: 'checked-recovery',
        }),
        (failure: unknown) =>
          isLocalStorageError(failure) && failure.kind === 'stale',
      );
      assert.equal(
        (await store.readDraft(account, workspace, first.workingCopyId))?.text,
        after.text,
      );
      assert.deepEqual(await store.recover(account, workspace), archived);
      assert.deepEqual(changes, []);
      assert.deepEqual(await store.pending(account, workspace), []);
    } finally {
      stop();
    }
  } finally {
    failingStore = null;
    await store.close();
  }
});

await test('two working copies of one file create ordered local saves', async () => {
  const backend = createBackend('branch');
  const store = await openLocalStore(origin, backend.options());
  const account = randomUUID();
  const workspace = randomUUID();
  const file = randomUUID();

  const base = draftOf(account, workspace, file, 'copy-a', 'start\n');
  await store.saveDraft(base);
  const first = await store.checkpoint(base, null, 'text');
  const firstRevision = first?.input.revisions[0]?.id ?? '';
  await store.acknowledge(account, acceptanceOf(first, account, '11'));

  // Two tabs open the same accepted head and both edit it.
  const tabA = draftOf(account, workspace, file, 'copy-a2', 'start and A\n', {
    baseRevisionId: firstRevision,
  });
  const tabB = draftOf(account, workspace, file, 'copy-b2', 'start and B\n', {
    baseRevisionId: firstRevision,
  });
  await store.saveDraft(tabA);
  await store.saveDraft(tabB);
  const fromA = await store.checkpoint(tabA, null, 'text');
  const fromB = await store.checkpoint(tabB, null, 'text');
  const revisionA = fromA?.input.revisions[0]?.id ?? '';
  const revisionB = fromB?.input.revisions[0]?.id ?? '';
  assert.notEqual(revisionA, revisionB);
  // Both name the accepted head that their tab read. The server rebases the
  // later save on the earlier one and reports the head that it passed, so the
  // person is told that the text of the first tab moved into history.
  assert.deepEqual(fromA?.input.revisions[0]?.parents, [firstRevision]);
  assert.deepEqual(fromB?.input.revisions[0]?.parents, [firstRevision]);

  const file2 = await withRawDatabase(backend, (tables) =>
    tables.acceptedFiles.get([origin, account, workspace, file]),
  );
  // The newest local save is the local head, and both texts are kept: the
  // first tab's checkpoint stays until the server acknowledges it.
  assert.equal(file2?.localHeadRevisionId, revisionB);
  assert.equal(file2?.acceptedHeadRevisionId, firstRevision);
  const kept = await store.listCheckpoints(account, workspace, file);
  assert.deepEqual(
    kept.map((checkpoint) => checkpoint.revisionId).sort(),
    [firstRevision, revisionA, revisionB].sort(),
  );

  await store.markSending(
    account,
    fromA?.input.mutationId ?? '',
    'branch-a-digest',
  );
  await store.acknowledge(account, acceptanceOf(fromA, account, '12'));
  const sibling = (await store.pending(account, workspace)).find(
    (entry) => entry.input.mutationId === fromB?.input.mutationId,
  );
  // The later save remains queued with the accepted head that it observed.
  // Its precondition is not advanced here, because its revision is not a
  // child of the accepted revision. The server therefore rebases it and
  // reports the head of the first tab as superseded.
  assert.deepEqual(sibling?.input.expectedHeads, {
    [file]: firstRevision,
  });

  // The precondition moves to the head that the server accepted, exactly as
  // the sync engine does after a refused precondition.
  const moved = await store.reparentQueueEntry(
    account,
    fromB?.input.mutationId ?? '',
    { [file]: revisionA },
  );
  assert.deepEqual(moved?.input.expectedHeads, { [file]: revisionA });
  assert.equal(moved?.state, 'pending');
  assert.equal(moved?.digest, null);
  await store.close();
});

await test('a discarded deletion leaves the note in its accepted state', async () => {
  const backend = createBackend('discard');
  const store = await openLocalStore(origin, backend.options());
  const account = randomUUID();
  const workspace = randomUUID();
  const file = randomUUID();

  const base = draftOf(account, workspace, file, 'copy-a', 'body\n');
  await store.saveDraft(base);
  const created = await store.checkpoint(base, null, 'text');
  const acceptedHead = created?.input.revisions[0]?.id ?? '';
  await store.acknowledge(account, acceptanceOf(created, account, '10'));

  // The person deletes the note, and the server refuses the deletion because
  // the note changed on another device.
  const removal = {
    ...draftOf(account, workspace, file, 'copy-a', '', {
      baseRevisionId: acceptedHead,
      sequence: 2,
    }),
    deleted: true,
  };
  await store.saveDraft(removal);
  const queued = await store.checkpoint(removal, null, 'text');
  assert.ok(queued !== null);
  await store.discardQueueEntry(account, queued.input.mutationId);

  assert.deepEqual(await store.pending(account, workspace), []);
  const kept = await store.listCheckpoints(account, workspace, file);
  assert.deepEqual(
    kept.map((checkpoint) => checkpoint.revisionId),
    [acceptedHead],
  );
  const row = await withRawDatabase(backend, (tables) =>
    tables.acceptedFiles.get([origin, account, workspace, file]),
  );
  assert.equal(row?.deleted, false);
  assert.equal(row?.localHeadRevisionId, acceptedHead);
  assert.equal(row?.acceptedHeadRevisionId, acceptedHead);
  // The tombstone draft that recorded the refused deletion is gone, so it
  // cannot shadow the note that stays live.
  assert.equal(await store.readDraft(account, workspace, 'copy-a'), null);
  const drafts = await withRawDatabase(backend, (tables) =>
    tables.drafts
      .where('[serverOrigin+accountId+workspaceId+fileId]')
      .equals([origin, account, workspace, file])
      .toArray(),
  );
  assert.deepEqual(drafts, []);
  await store.close();
});

await test('a failed transaction leaves no checkpoint, content, or queue entry', async () => {
  const backend = createBackend('abort');
  let failing = false;
  const factory = createFailingFactory(backend.factory, () =>
    failing
      ? {
          store: 'queue',
          method: 'add',
          error: new DOMException('forced abort', 'AbortError'),
        }
      : null,
  );
  const store = await openLocalStore(
    origin,
    backend.options({ indexedDB: factory }),
  );
  const account = randomUUID();
  const workspace = randomUUID();
  const file = randomUUID();
  const draft = draftOf(account, workspace, file, 'copy-a', 'first\n');
  await store.saveDraft(draft);
  const accepted = await store.checkpoint(draft, null, 'text');
  assert.notEqual(accepted, null);

  failing = true;
  const changed = { ...draft, text: 'second\n', sequence: 2 };
  await store.saveDraft(changed);
  const error: unknown = await store.checkpoint(changed, null, 'text').then(
    () => null,
    (reason: unknown) => reason,
  );
  assert.ok(isLocalStorageError(error), 'the failure must be typed');
  assert.equal(error.kind, 'aborted');

  failing = false;
  // The first checkpoint is intact and the failed one wrote nothing.
  const checkpoints = await store.listCheckpoints(account, workspace, file);
  assert.equal(checkpoints.length, 1);
  assert.equal((await store.pending(account, workspace)).length, 1);
  const digests = await withRawDatabase(backend, async (tables) => {
    const range = partitionRange(origin, account, workspace);
    const rows = await tables.contents
      .where('[serverOrigin+accountId+workspaceId+digest]')
      .between(range.lower, range.upper, true, true)
      .toArray();
    return rows.map((row) => row.digest);
  });
  assert.deepEqual(digests, [await contentDigest('first\n')]);
  await store.close();
});

await test('a full profile reports the quota failure kind', async () => {
  const backend = createBackend('quota');
  let failing = false;
  const factory = createFailingFactory(backend.factory, () =>
    failing
      ? {
          store: 'contents',
          method: 'put',
          error: new DOMException('no space left', 'QuotaExceededError'),
        }
      : null,
  );
  const store = await openLocalStore(
    origin,
    backend.options({ indexedDB: factory }),
  );
  const account = randomUUID();
  const workspace = randomUUID();
  const draft = draftOf(account, workspace, randomUUID(), 'copy-a', 'a note\n');
  await store.saveDraft(draft);
  failing = true;
  const error: unknown = await store.checkpoint(draft, null, 'text').then(
    () => null,
    (reason: unknown) => reason,
  );
  assert.ok(isLocalStorageError(error));
  assert.equal(error.kind, 'quota');
  // The message names the operation and carries no note text.
  assert.match(error.message, /creating a checkpoint/u);
  assert.doesNotMatch(error.message, /a note/u);
  failing = false;
  assert.deepEqual(await store.pending(account, workspace), []);
  await store.close();
});

await test('acknowledgment preserves later drafts and checkpoints', async () => {
  const backend = createBackend('ack');
  const store = await openLocalStore(origin, backend.options());
  const account = randomUUID();
  const workspace = randomUUID();
  const file = randomUUID();
  const draft = draftOf(account, workspace, file, 'copy-a', 'one\n');
  await store.saveDraft(draft);
  const submitted = await store.checkpoint(draft, null, 'text');
  const submittedRevision = submitted?.input.revisions[0]?.id ?? '';
  const mutationId = submitted?.input.mutationId ?? '';

  // The user keeps typing while the mutation is in flight.
  const later = { ...draft, text: 'one and two\n', sequence: 2 };
  await store.saveDraft(later);
  const laterEntry = await store.checkpoint(later, null, 'text');
  assert.notEqual(laterEntry, null);
  assert.equal(laterEntry?.state, 'pending');
  assert.deepEqual(laterEntry?.input.expectedHeads, { [file]: null });
  assert.deepEqual(laterEntry?.input.revisions[0]?.parents, [
    submittedRevision,
  ]);

  await store.markSending(account, mutationId, 'digest-1');
  const sending = await store.pending(account, workspace);
  assert.equal(sending[0]?.state, 'sending');
  assert.equal(sending[0]?.digest, 'digest-1');
  // The digest freezes: a second send cannot describe another request.
  await store.markSending(account, mutationId, 'digest-2');
  assert.equal(
    (await store.pending(account, workspace))[0]?.digest,
    'digest-1',
  );

  await store.acknowledge(account, acceptanceOf(submitted, account, '42'));
  const remaining = await store.pending(account, workspace);
  assert.equal(remaining.length, 1);
  assert.equal(remaining[0]?.input.mutationId, laterEntry?.input.mutationId);
  assert.deepEqual(remaining[0]?.input.expectedHeads, {
    [file]: submittedRevision,
  });

  const checkpoints = await store.listCheckpoints(account, workspace, file);
  assert.deepEqual(
    checkpoints.map((entry) => entry.accepted),
    [true, false],
  );
  assert.deepEqual(await store.readDraft(account, workspace, 'copy-a'), later);

  const record = await withRawDatabase(backend, (tables) =>
    tables.acceptedFiles.get([origin, account, workspace, file]),
  );
  assert.equal(record?.acceptedHeadRevisionId, submittedRevision);
  // The local head still names the newer checkpoint.
  assert.equal(record?.localHeadRevisionId, laterEntry?.input.revisions[0]?.id);
  await store.close();
});

await test('acknowledging one mutation twice changes nothing', async () => {
  const backend = createBackend('replay');
  const store = await openLocalStore(origin, backend.options());
  const account = randomUUID();
  const workspace = randomUUID();
  const file = randomUUID();
  const draft = draftOf(account, workspace, file, 'copy-a', 'one\n');
  await store.saveDraft(draft);
  const entry = await store.checkpoint(draft, null, 'text');
  const result = acceptanceOf(entry, account, '7');

  await store.acknowledge(account, result);
  const afterFirst = await withRawDatabase(backend, (tables) =>
    tables.acceptedFiles.get([origin, account, workspace, file]),
  );
  await store.acknowledge(account, result);
  const afterSecond = await withRawDatabase(backend, (tables) =>
    tables.acceptedFiles.get([origin, account, workspace, file]),
  );
  assert.deepEqual(afterSecond, afterFirst);
  assert.deepEqual(await store.pending(account, workspace), []);
  assert.equal(
    (await store.listCheckpoints(account, workspace, file)).length,
    1,
  );
  await store.close();
});

await test('an acknowledgment tells every tab that the queue changed', async () => {
  // Only the lease tab sends, and the sidebar of every other tab reads the
  // queue again on a queue change. An acknowledgment that only named the file
  // left those tabs on "Sending your save" after the save reached the server,
  // and kept the background engine of a drained workspace running.
  const backend = createBackend('acknowledged-queue');
  const store = await openLocalStore(origin, backend.options());
  const otherStore = await openLocalStore(origin, backend.options());
  const account = randomUUID();
  const workspace = randomUUID();
  const file = randomUUID();
  const draft = draftOf(account, workspace, file, 'copy-a', 'one\n');
  await store.saveDraft(draft);
  const entry = await store.checkpoint(draft, null, 'text');
  const changes: string[] = [];
  const unsubscribe = otherStore.subscribe((change) => {
    changes.push(`${change.kind}:${change.workspaceId}:${change.fileId ?? ''}`);
  });
  await store.acknowledge(account, acceptanceOf(entry, account, '7'));
  assert.deepEqual(await otherStore.pending(account, workspace), []);
  assert.ok(changes.includes(`queue:${workspace}:${file}`), changes.join(', '));
  unsubscribe();
  await otherStore.close();
  await store.close();
});

await test('one account cannot see the records of another', async () => {
  const backend = createBackend('partition');
  const store = await openLocalStore(origin, backend.options());
  const accountA = randomUUID();
  const accountB = randomUUID();
  const workspace = randomUUID();
  const otherWorkspace = randomUUID();
  const file = randomUUID();

  const draft = draftOf(accountA, workspace, file, 'copy-a', 'private\n');
  await store.saveDraft(draft);
  await store.checkpoint(draft, null, 'text');

  assert.equal(await store.readDraft(accountB, workspace, 'copy-a'), null);
  assert.equal(await store.readDraft(accountA, otherWorkspace, 'copy-a'), null);
  assert.deepEqual(await store.pending(accountB, workspace), []);
  assert.deepEqual(await store.pending(accountA, otherWorkspace), []);
  assert.deepEqual(await store.listCheckpoints(accountB, workspace, file), []);
  assert.deepEqual(await store.recover(accountB, workspace), []);

  // The other account also cannot change a mutation it can name.
  const entries = await store.pending(accountA, workspace);
  const mutationId = entries[0]?.input.mutationId ?? '';
  await store.markConflict(accountB, mutationId);
  assert.equal((await store.pending(accountA, workspace))[0]?.state, 'pending');
  await store.markConflict(accountA, mutationId);
  assert.equal(
    (await store.pending(accountA, workspace))[0]?.state,
    'conflict',
  );
  await store.close();
});

await test('parking a refused save commits its recovery copies together', async () => {
  const backend = createBackend('atomic-recovery');
  const store = await openLocalStore(origin, backend.options());
  const account = randomUUID();
  const workspace = randomUUID();
  const file = randomUUID();
  const draft = draftOf(account, workspace, file, 'copy-a', 'kept work\n');
  await store.saveDraft(draft);
  const entry = await store.checkpoint(draft, null, 'text');
  assert.ok(entry);
  const mutationId = entry.input.mutationId;
  const recovery = {
    fileId: file,
    path: draft.path,
    text: draft.text,
    reason: 'save_refused' as const,
    code: 'managed_quota_exceeded',
    mutationId,
  };
  await assert.rejects(
    store.markConflict(account, mutationId, {
      recovery: [recovery, { ...recovery, path: '' }],
    }),
  );
  assert.equal((await store.pending(account, workspace))[0]?.state, 'pending');
  assert.deepEqual(await store.recover(account, workspace), []);

  await store.markConflict(account, mutationId, { recovery: [recovery] });
  await store.markConflict(account, mutationId, { recovery: [recovery] });
  assert.equal((await store.pending(account, workspace))[0]?.state, 'conflict');
  assert.deepEqual(
    (await store.recover(account, workspace)).map((copy) => copy.text),
    [draft.text],
  );
  await store.close();
});

await test('the queued workspaces of an account name only the ones with work', async () => {
  // Record 0050. The application runs a sync engine for the open workspace and
  // for every workspace this call names, so a save that a person leaves behind
  // still reaches the server.
  const backend = createBackend('queued-workspaces');
  const store = await openLocalStore(origin, backend.options());
  const account = randomUUID();
  const stranger = randomUUID();
  const withWork = randomUUID();
  const alsoWithWork = randomUUID();
  const quiet = randomUUID();

  assert.deepEqual(await store.queuedWorkspaces(account), []);

  for (const workspace of [withWork, alsoWithWork]) {
    const draft = draftOf(
      account,
      workspace,
      randomUUID(),
      `copy-${workspace}`,
      'queued\n',
    );
    await store.saveDraft(draft);
    await store.checkpoint(draft, null, 'text');
  }
  // A draft alone is not queued work. Only a checkpoint queues a mutation, so
  // this workspace stays out of the answer.
  await store.saveDraft(
    draftOf(account, quiet, randomUUID(), 'copy-quiet', 'not queued yet\n'),
  );
  // Another account's queue belongs to that account.
  const theirs = draftOf(
    stranger,
    randomUUID(),
    randomUUID(),
    'copy-stranger',
    'theirs\n',
  );
  await store.saveDraft(theirs);
  await store.checkpoint(theirs, null, 'text');

  assert.deepEqual(
    [...(await store.queuedWorkspaces(account))].sort(),
    [withWork, alsoWithWork].sort(),
  );

  // A workspace leaves the answer when its queue drains, which is what stops
  // its background engine.
  const entries = await store.pending(account, withWork);
  const first = entries[0] ?? null;
  await store.acknowledge(account, acceptanceOf(first, account, '1'));
  assert.deepEqual(await store.queuedWorkspaces(account), [alsoWithWork]);
  await store.close();
});

await test('an interrupted migration is completed on the next open', async () => {
  const backend = createBackend('migration');
  const first = await openLocalStore(origin, backend.options());
  const account = randomUUID();
  const workspace = randomUUID();
  const file = randomUUID();
  const draft = draftOf(account, workspace, file, 'copy-a', 'kept\n');
  await first.saveDraft(draft);
  await first.checkpoint(draft, null, 'text');
  await first.close();

  await withRawDatabase(backend, async (tables) => {
    const meta = await storedMeta(tables);
    assert.equal(meta.migrationState, 'complete');
    await tables.meta.put({ ...meta, migrationState: 'in-progress' });
  });

  const second = await openLocalStore(origin, backend.options());
  const repaired = await withRawDatabase(backend, (tables) =>
    tables.meta.get(metaKey),
  );
  assert.equal(repaired?.migrationState, 'complete');
  // Pending work survived the repair.
  assert.equal((await second.pending(account, workspace)).length, 1);
  assert.deepEqual(await second.readDraft(account, workspace, 'copy-a'), draft);
  await second.close();
});

/** The requested row count of an IndexedDB getAll call. */
function getAllCount(args: readonly unknown[]): number | null {
  const count = args[1];
  if (typeof count === 'number') return count;
  const options = args[0];
  if (typeof options !== 'object' || options === null) return null;
  const optionCount: unknown = Reflect.get(options, 'count');
  return typeof optionCount === 'number' ? optionCount : null;
}

await test('migration repair validates records in bounded batches', async () => {
  const backend = createBackend('cursor-migration');
  const first = await openLocalStore(origin, backend.options());
  const account = randomUUID();
  const workspace = randomUUID();
  for (let index = 0; index < 120; index += 1)
    await first.saveDraft(
      draftOf(
        account,
        workspace,
        randomUUID(),
        `copy-${String(index)}`,
        `kept ${String(index)}\n`,
      ),
    );
  await first.close();

  await withRawDatabase(backend, async (tables) => {
    const meta = await tables.meta.get(metaKey);
    assert.ok(meta !== undefined);
    await tables.meta.put({ ...meta, migrationState: 'in-progress' });
  });

  let migrationIsRunning = true;
  const noWholeDraftRead = createFailingFactory(backend.factory, () =>
    migrationIsRunning
      ? {
          store: 'drafts',
          method: 'getAll',
          error: new Error('migration read an unbounded drafts batch'),
          reject: (args) => {
            const count = getAllCount(args);
            return count === null || count > 100;
          },
        }
      : null,
  );
  const repaired = await openLocalStore(
    origin,
    backend.options({ indexedDB: noWholeDraftRead }),
  );
  migrationIsRunning = false;
  assert.equal((await repaired.listLocalFiles(account, workspace)).length, 120);
  await repaired.close();
});

await test('a record upgrade edits the stored rows of a real database', async () => {
  // The upgrades of version 3 and version 4 write through the stored record
  // itself, so they run over real rows here and not over a hand built object.
  // Version 3 gives every queue entry an error code. Version 4 removes what
  // the conflict branch feature wrote and drops the two recovery reasons that
  // no shipped path can produce.
  const backend = createBackend('record-upgrade');
  const store = await openLocalStore(origin, backend.options());
  const account = randomUUID();
  const workspace = randomUUID();
  const file = randomUUID();
  const draft = draftOf(account, workspace, file, 'copy-a', 'kept\n');
  await store.saveDraft(draft);
  const queued = await store.checkpoint(draft, null, 'text');
  assert.ok(queued !== null);
  await store.close();

  const key = [origin, account, workspace, queued.input.mutationId];
  await withRawDatabase(backend, async (tables) => {
    // Put the stored records back in the shape of the earlier release. The
    // edit runs through `modify`, which hands over the stored record itself,
    // so the test writes the older shape without claiming the newer one.
    await tables.queue.toCollection().modify((value) => {
      const stored: Record<string, unknown> = value;
      delete stored['errorCode'];
      stored['conflictGroupId'] = randomUUID();
      stored['branchMutationId'] = randomUUID();
      stored['branchState'] = 'open';
    });
    await tables.recovery.put({
      serverOrigin: origin,
      accountId: account,
      workspaceId: workspace,
      recoveryId: randomUUID(),
      fileId: file,
      path: 'notes/revoked.md',
      text: 'text\n',
      reason: 'purged',
      code: null,
      noteRefusal: null,
      mutationId: null,
      createdAt: '2026-09-06T10:00:00.000Z',
    });
    await tables.recovery.toCollection().modify((value) => {
      const stored: Record<string, unknown> = value;
      stored['reason'] = 'access_revoked';
    });
  });

  await withRawDatabase(backend, async (tables) => {
    for (const from of [2, 3] as const) {
      const upgrade = migrationSteps.find((entry) => entry.from === from);
      assert.ok(upgrade !== undefined, `the upgrade from ${String(from)}`);
      await upgrade.run(tables);
    }
  });

  await withRawDatabase(backend, async (tables) => {
    const row = await tables.queue.get(key);
    assert.ok(row !== undefined);
    const upgraded: Record<string, unknown> = { ...row };
    assert.equal(upgraded['errorCode'], null);
    assert.equal('conflictGroupId' in upgraded, false);
    assert.equal('branchMutationId' in upgraded, false);
    assert.equal('branchState' in upgraded, false);
    assert.deepEqual(await tables.recovery.toArray(), []);
  });

  // The upgraded database opens, so every row still matches its validator.
  const reopened = await openLocalStore(origin, backend.options());
  assert.equal(
    (await reopened.pending(account, workspace)).length,
    1,
    'the queued mutation survived the upgrade',
  );
  await reopened.close();
});

await test('a database this application cannot read is refused', async () => {
  const newer = createBackend('newer');
  const opened = await openLocalStore(origin, newer.options());
  await opened.close();
  await withRawDatabase(newer, async (tables) => {
    const meta = await storedMeta(tables);
    await tables.meta.put({ ...meta, schemaVersion: 99 });
  });
  await assert.rejects(
    openLocalStore(origin, newer.options()),
    (error: unknown) =>
      error instanceof LocalStorageError && error.kind === 'corrupt',
  );

  const broken = createBackend('broken');
  const store = await openLocalStore(origin, broken.options());
  const account = randomUUID();
  const workspace = randomUUID();
  await store.saveDraft(
    draftOf(account, workspace, randomUUID(), 'copy-a', 'text\n'),
  );
  await store.close();
  await withRawDatabase(broken, async (tables) => {
    const meta = await storedMeta(tables);
    await tables.meta.put({ ...meta, migrationState: 'in-progress' });
    // A record whose shape this application does not accept.
    const rows = await tables.drafts.toArray();
    const row = rows[0];
    assert.ok(row !== undefined);
    await tables.drafts.put({ ...row, sequence: Number.NaN });
  });
  await assert.rejects(
    openLocalStore(origin, broken.options()),
    (error: unknown) =>
      error instanceof LocalStorageError && error.kind === 'corrupt',
  );
});

await test('local save and cached opening stay inside their targets', async () => {
  const backend = createBackend('latency');
  const store = await openLocalStore(origin, backend.options());
  const account = randomUUID();
  const workspace = randomUUID();
  const file = randomUUID();
  // A typical note in the design's corpus is 5 to 20 KiB.
  const body = 'The quick brown fox jumps over the lazy dog.\n'.repeat(300);
  const saveSamples: number[] = [];
  for (let index = 0; index < 60; index += 1) {
    const draft = draftOf(
      account,
      workspace,
      file,
      'copy-a',
      `${body}${String(index)}\n`,
      { sequence: index + 1 },
    );
    const started = performance.now();
    await store.saveDraft(draft);
    saveSamples.push(performance.now() - started);
  }
  const readSamples: number[] = [];
  for (let index = 0; index < 60; index += 1) {
    const started = performance.now();
    const cached = await store.readCachedNote(account, workspace, file);
    readSamples.push(performance.now() - started);
    assert.equal(cached?.text.endsWith(`${String(59)}\n`), true);
  }
  saveSamples.sort((left, right) => left - right);
  readSamples.sort((left, right) => left - right);
  const at = (samples: readonly number[], fraction: number): number =>
    samples[
      Math.min(samples.length - 1, Math.ceil(samples.length * fraction) - 1)
    ] ?? 0;
  process.stdout.write(
    `draft save over ${String(saveSamples.length)} runs: p50 ${at(saveSamples, 0.5).toFixed(2)} ms, ` +
      `p95 ${at(saveSamples, 0.95).toFixed(2)} ms, max ${(saveSamples.at(-1) ?? 0).toFixed(2)} ms ` +
      `(fake-indexeddb in Node, not browser durability)\n`,
  );
  process.stdout.write(
    `cached note open over ${String(readSamples.length)} runs: p50 ${at(readSamples, 0.5).toFixed(2)} ms, ` +
      `p95 ${at(readSamples, 0.95).toFixed(2)} ms, max ${(readSamples.at(-1) ?? 0).toFixed(2)} ms ` +
      `(fake-indexeddb in Node, not a browser paint)\n`,
  );
  assert.ok(
    at(saveSamples, 0.95) < 150,
    `the save target is 150 ms, measured ${at(saveSamples, 0.95).toFixed(2)} ms`,
  );
  assert.ok(
    at(readSamples, 0.95) < 150,
    `the cached open target is 150 ms, measured ${at(readSamples, 0.95).toFixed(2)} ms`,
  );
  await store.close();
});

await test('local files and save state follow committed writes per file', async () => {
  const backend = createBackend('reactive-files');
  const store = await openLocalStore(origin, backend.options());
  const otherStore = await openLocalStore(origin, backend.options());
  const account = randomUUID();
  const workspace = randomUUID();
  const firstFile = randomUUID();
  const secondFile = randomUUID();
  const changes: string[] = [];
  const otherChanges: string[] = [];
  const unsubscribe = store.subscribe((change) => {
    changes.push(`${change.kind}:${change.fileId ?? 'workspace'}`);
  });
  const unsubscribeOther = otherStore.subscribe((change) => {
    otherChanges.push(`${change.kind}:${change.fileId ?? 'workspace'}`);
  });
  const first = draftOf(account, workspace, firstFile, 'copy-a', 'first\n', {
    sequence: 1,
  });
  const second = draftOf(account, workspace, secondFile, 'copy-b', 'second\n', {
    path: 'notes/two.md',
    sequence: 1,
  });
  await store.saveDraft(first);
  await store.saveDraft(second);
  assert.deepEqual(
    (await store.listLocalFiles(account, workspace)).map((file) => file.path),
    ['notes/one.md', 'notes/two.md'],
  );
  assert.equal(
    (await store.readFileSaveSnapshot(account, workspace, firstFile))
      .hasUncheckpointedDraft,
    true,
  );
  const queued = await store.checkpoint(first, null, 'text');
  assert.ok(queued !== null);
  const firstState = await store.readFileSaveSnapshot(
    account,
    workspace,
    firstFile,
  );
  const secondState = await store.readFileSaveSnapshot(
    account,
    workspace,
    secondFile,
  );
  assert.equal(firstState.latestMutationId, queued.input.mutationId);
  assert.equal(firstState.queueState, 'pending');
  assert.equal(firstState.hasUncheckpointedDraft, false);
  assert.equal(secondState.latestMutationId, null);
  assert.equal(secondState.hasUncheckpointedDraft, true);
  assert.deepEqual(changes, [
    `draft:${firstFile}`,
    `draft:${secondFile}`,
    `queue:${firstFile}`,
  ]);
  assert.deepEqual(otherChanges, changes);
  unsubscribe();
  unsubscribeOther();
  await otherStore.close();
  await store.close();
});

await test('an uncheckpointed draft still describes a note that is in sync', async () => {
  const backend = createBackend('leading-draft');
  const store = await openLocalStore(origin, backend.options());
  const account = randomUUID();
  const workspace = randomUUID();
  const fileId = randomUUID();
  const draft = draftOf(account, workspace, fileId, 'copy-a', 'saved\n');
  await store.saveDraft(draft);
  const queued = await store.checkpoint(draft, null, 'text');
  await store.acknowledge(account, acceptanceOf(queued, account, '2'));
  // Typing writes a draft and no checkpoint, so the accepted head does not
  // move. The text must survive a reload.
  await store.saveDraft({ ...draft, text: 'typed\n', sequence: 2 });

  const cached = await store.readCachedNote(account, workspace, fileId);
  assert.equal(cached?.text, 'typed\n');
  assert.deepEqual(
    (await store.listLocalFiles(account, workspace)).map((file) => file.path),
    ['notes/one.md'],
  );
  await store.close();
});

await test('a purge marker drops the note from the local file list', async () => {
  const backend = createBackend('purged-file');
  const store = await openLocalStore(origin, backend.options());
  const account = randomUUID();
  const workspace = randomUUID();
  const fileId = randomUUID();
  const draft = draftOf(account, workspace, fileId, 'copy-a', 'purge me\n');
  await store.saveDraft(draft);
  const queued = await store.checkpoint(draft, null, 'text');
  await store.acknowledge(account, acceptanceOf(queued, account, '7'));
  assert.deepEqual(
    (await store.listLocalFiles(account, workspace)).map((file) => file.fileId),
    [fileId],
  );

  // The ordered feed carries a purge as a file record with no revision, so
  // the local cache learns that the note is gone for good.
  await store.applyRemoteChanges(
    account,
    workspace,
    [{ file: null, purgedFileId: fileId }],
    '8',
  );

  assert.deepEqual(await store.listLocalFiles(account, workspace), []);
  assert.deepEqual(await store.listAcceptedFiles(account, workspace), []);
  assert.deepEqual(await store.listSearchFiles(account, workspace), []);
  assert.equal(await store.readCursor(account, workspace), '8');
  await store.close();
});

await test('a restore from the server puts a deleted note back in the tree', async () => {
  const backend = createBackend('restored-file');
  const store = await openLocalStore(origin, backend.options());
  const account = randomUUID();
  const workspace = randomUUID();
  const fileId = randomUUID();
  const draft = draftOf(account, workspace, fileId, 'copy-a', 'keep me\n');
  await store.saveDraft(draft);
  const saved = await store.checkpoint(draft, null, 'text');
  await store.acknowledge(account, acceptanceOf(saved, account, '3'));
  const removed = await store.checkpoint(
    { ...draft, deleted: true, text: '', sequence: 2 },
    null,
    'text',
  );
  await store.acknowledge(account, acceptanceOf(removed, account, '4'));
  assert.deepEqual(
    (await store.listLocalFiles(account, workspace)).map(
      (file) => file.deleted,
    ),
    [true],
  );

  const digest = await contentDigest('keep me\n');
  await store.applyRemoteChanges(
    account,
    workspace,
    [
      {
        file: {
          fileId,
          revisionId: 'restore-revision',
          path: 'notes/one.md',
          fileKind: 'note',
          document: null,
          deleted: false,
          digest,
          text: 'keep me\n',
        },
        purgedFileId: null,
      },
    ],
    '5',
  );

  const listed = await store.listLocalFiles(account, workspace);
  assert.deepEqual(
    listed.map((file) => ({ fileId: file.fileId, deleted: file.deleted })),
    [{ fileId, deleted: false }],
  );
  assert.deepEqual(
    (await store.listSearchFiles(account, workspace)).map((file) => file.path),
    ['notes/one.md'],
  );
  // The note opens with its content again: the draft of the deletion no
  // longer describes the file, because the server moved past it.
  const cached = await store.readCachedNote(account, workspace, fileId);
  assert.equal(cached?.deleted, false);
  assert.equal(cached?.text, 'keep me\n');
  await store.close();
});

await test('a draft-only search reads leading drafts from this workspace', async () => {
  const backend = createBackend('search-drafts-only');
  const store = await openLocalStore(origin, backend.options());
  const account = randomUUID();
  const workspace = randomUUID();
  const fileId = randomUUID();
  const text = '# Accepted note\n';
  const digest = await contentDigest(text);
  await store.applyRemoteChanges(
    account,
    workspace,
    [
      {
        file: {
          fileId,
          path: 'accepted.md',
          fileKind: 'note',
          revisionId: 'accepted-revision',
          digest,
          text,
          document: null,
          deleted: false,
        },
        purgedFileId: null,
      },
    ],
    '1',
  );
  try {
    assert.deepEqual(await store.listSearchFiles(account, workspace, true), []);
    const localId = randomUUID();
    await store.saveDraft(
      draftOf(account, workspace, localId, 'new-copy', 'Local work'),
    );
    await store.saveDraft(
      draftOf(
        account,
        randomUUID(),
        randomUUID(),
        'other-copy',
        'Other workspace',
      ),
    );
    await store.saveDraft(
      draftOf(account, workspace, fileId, 'old-copy', 'Old work', {
        baseRevisionId: 'old-revision',
        path: 'accepted.md',
      }),
    );
    const drafts = await store.listSearchFiles(account, workspace, true);
    assert.deepEqual(
      drafts.map(({ fileId, text }) => ({ fileId, text })),
      [{ fileId: localId, text: 'Local work' }],
    );
    assert.equal((await store.listSearchFiles(account, workspace)).length, 2);
    // A read of named notes gives those notes, drafts applied, and leaves
    // out a name that is not searchable.
    const named = await store.listSearchFiles(account, workspace, false, [
      localId,
      'absent-file',
    ]);
    assert.deepEqual(
      named.map(({ fileId, text }) => ({ fileId, text })),
      [{ fileId: localId, text: 'Local work' }],
    );
    const accepted = await store.listSearchFiles(account, workspace, false, [
      fileId,
    ]);
    assert.deepEqual(
      accepted.map(({ fileId, text }) => ({ fileId, text })),
      [{ fileId, text }],
    );
  } finally {
    await store.close();
  }
});

await test('a restore reaches a device whose deletion draft holds the text', async () => {
  const backend = createBackend('restored-with-draft');
  const store = await openLocalStore(origin, backend.options());
  const account = randomUUID();
  const workspace = randomUUID();
  const fileId = randomUUID();
  const draft = draftOf(account, workspace, fileId, 'copy-a', 'keep me\n');
  await store.saveDraft(draft);
  const saved = await store.checkpoint(draft, null, 'text');
  await store.acknowledge(account, acceptanceOf(saved, account, '3'));

  // The editor deletes the note it has open, so the deletion draft keeps the
  // buffer while the tombstone revision carries no text.
  const removal = { ...draft, deleted: true, sequence: 2 };
  await store.saveDraft(removal);
  const removed = await store.checkpoint(removal, null, 'text');
  await store.acknowledge(account, acceptanceOf(removed, account, '4'));
  // The accepted head is the tombstone, so the accepted file states the
  // deletion. Nothing local moved past it.
  assert.deepEqual(
    (await store.listAcceptedFiles(account, workspace)).map(
      (file) => file.deleted,
    ),
    [true],
  );

  const digest = await contentDigest('keep me\n');
  await store.applyRemoteChanges(
    account,
    workspace,
    [
      {
        file: {
          fileId,
          revisionId: 'restore-revision',
          path: 'notes/one.md',
          fileKind: 'note',
          document: null,
          deleted: false,
          digest,
          text: 'keep me\n',
        },
        purgedFileId: null,
      },
    ],
    '5',
  );

  // A tombstone carries no text, so the text of the deletion draft is not
  // unsent work and the restore of the server wins.
  const listed = await store.listLocalFiles(account, workspace);
  assert.deepEqual(
    listed.map((file) => ({ fileId: file.fileId, deleted: file.deleted })),
    [{ fileId, deleted: false }],
  );
  const cached = await store.readCachedNote(account, workspace, fileId);
  assert.equal(cached?.deleted, false);
  assert.equal(cached?.text, 'keep me\n');

  // The tombstone draft goes with the deletion it recorded. A draft that
  // stayed would shadow every later edit of the note it names.
  assert.equal(await store.readDraft(account, workspace, 'copy-a'), null);
  await store.close();
});

await test('snapshot activation and clearing publish committed invalidations', async () => {
  const backend = createBackend('committed-invalidations');
  const store = await openLocalStore(origin, backend.options());
  const otherStore = await openLocalStore(origin, backend.options());
  const account = randomUUID();
  const workspace = randomUUID();
  const file = randomUUID();
  const changes: string[] = [];
  const unsubscribe = otherStore.subscribe((change) => {
    changes.push(`${change.kind}:${change.fileId ?? 'all'}`);
  });
  const text = '# Snapshot\n';
  const digest = await contentDigest(text);
  await store.stageSnapshot(
    account,
    workspace,
    'snapshot-token',
    ['rev-1'],
    '7',
    'engine-1',
  );
  await store.storeSnapshotRevision(account, workspace, {
    token: 'snapshot-token',
    revisionId: 'rev-1',
    fileId: file,
    path: 'notes/snapshot.md',
    kind: 'note',
    deleted: false,
    digest,
    text,
    document: startDocument(text),
    epoch: 1,
    serverTime: null,
  });
  await store.activateSnapshot('snapshot-token');
  assert.deepEqual(changes, ['task:all', `file:${file}`, 'cursor:all']);
  changes.length = 0;
  await store.clearPrivateData(account, workspace);
  assert.deepEqual(changes, ['reset:all']);
  unsubscribe();
  await otherStore.close();
  await store.close();
});

await test('one snapshot of many files announces one change of the workspace', async () => {
  // Record 0176. The activation of a thousand notes announced a thousand
  // changes, and each listener read the whole area again for each of them.
  const backend = createBackend('snapshot-one-change');
  const store = await openLocalStore(origin, backend.options());
  const otherStore = await openLocalStore(origin, backend.options());
  const account = randomUUID();
  const workspace = randomUUID();
  const files = [randomUUID(), randomUUID(), randomUUID()];
  const changes: string[] = [];
  const unsubscribe = otherStore.subscribe((change) => {
    changes.push(`${change.kind}:${change.fileId ?? 'all'}`);
  });
  const revisions = files.map((_, index) => `rev-${String(index)}`);
  await store.stageSnapshot(
    account,
    workspace,
    'many',
    revisions,
    '9',
    'engine-1',
  );
  for (const [index, fileId] of files.entries()) {
    const text = `# ${String(index)}\n`;
    await store.storeSnapshotRevision(account, workspace, {
      token: 'many',
      revisionId: `rev-${String(index)}`,
      fileId,
      path: `notes/${String(index)}.md`,
      kind: 'note',
      deleted: false,
      digest: await contentDigest(text),
      text,
      document: startDocument(text),
      epoch: 1,
      serverTime: null,
    });
  }
  await store.activateSnapshot('many');
  assert.deepEqual(changes, ['task:all', 'file:all', 'cursor:all']);
  unsubscribe();
  await otherStore.close();
  await store.close();
});

await test('an interrupted activation keeps offline work and can commit on retry', async () => {
  const backend = createBackend('snapshot-rollback');
  const editor = await openLocalStore(origin, backend.options());
  let interrupt = false;
  const factory = createFailingFactory(backend.factory, () =>
    interrupt
      ? {
          store: 'stagedSnapshots',
          method: 'put',
          error: new DOMException('tab closed before commit', 'AbortError'),
        }
      : null,
  );
  const sync = await openLocalStore(
    origin,
    backend.options({ indexedDB: factory }),
  );
  try {
    const account = randomUUID();
    const workspace = randomUUID();
    const file = randomUUID();
    const newFile = randomUUID();
    const head = await cacheHeldNote(editor, account, workspace, file, 'one\n');
    await editor.applyRemoteChanges(account, workspace, [], '1');
    const serverText = 'server\none\n';
    const server = typeInto(head, serverText);
    const plans = [
      { file, text: serverText, document: server.document },
      {
        file: newFile,
        text: 'another note\n',
        document: startDocument('another note\n'),
      },
    ];
    await sync.stageSnapshot(
      account,
      workspace,
      'snapshot',
      ['rev-2', 'rev-3'],
      '3',
      'engine',
    );
    for (const [index, note] of plans.entries()) {
      await sync.storeSnapshotRevision(account, workspace, {
        token: 'snapshot',
        revisionId: `rev-${String(index + 2)}`,
        fileId: note.file,
        path: `notes/${String(index)}.md`,
        kind: 'note',
        deleted: false,
        digest: await contentDigest(note.text),
        text: note.text,
        document: note.document,
        epoch: 1,
        serverTime: null,
      });
    }
    // A release without the prepared vector can also stage this revision.
    await withRawDatabase(backend, async ({ snapshotItems }) => {
      const key: [string, string, string, string, string] = [
        origin,
        account,
        workspace,
        'snapshot',
        'rev-2',
      ];
      const row = await snapshotItems.get(key);
      assert.ok(row);
      const { documentVector: _, ...earlierRow } = row;
      await snapshotItems.put(earlierRow);
    });
    const local = typeInto(head, 'one\nlocal\n');
    await editor.mergeNoteWork(account, workspace, file, 1, local.update);
    const tail = typeInto(local.document, 'one\nlocal\nkey\n');
    await editor.appendNoteWork(
      account,
      workspace,
      file,
      1,
      tail.update,
      'editor',
    );
    const readText = async () => {
      const row = await editor.readNoteDocument(account, workspace, file);
      return row === null ? null : readDocumentText(row.bytes);
    };

    interrupt = true;
    await assert.rejects(sync.activateSnapshot('snapshot'), {
      name: 'LocalStorageError',
      kind: 'aborted',
    });
    assert.equal(await editor.readCursor(account, workspace), '1');
    assert.equal(await readText(), 'one\nlocal\nkey\n');
    assert.equal(
      await editor.readCachedNote(account, workspace, newFile),
      null,
    );
    assert.deepEqual(
      (await editor.listAcceptedFiles(account, workspace)).map(
        ({ fileId }) => fileId,
      ),
      [file],
    );

    interrupt = false;
    await sync.activateSnapshot('snapshot');
    assert.equal(await editor.readCursor(account, workspace), '3');
    assert.equal(await readText(), 'server\none\nlocal\nkey\n');
    assert.equal(
      (await editor.readCachedNote(account, workspace, newFile))?.text,
      'another note\n',
    );
  } finally {
    await sync.close();
    await editor.close();
  }
});

await test('snapshot staging refuses a document whose deletion data is incomplete', async () => {
  const backend = createBackend('snapshot-incomplete-document');
  const store = await openLocalStore(origin, backend.options());
  try {
    const account = randomUUID();
    const workspace = randomUUID();
    const file = randomUUID();
    await store.stageSnapshot(
      account,
      workspace,
      'token',
      ['rev'],
      '1',
      'engine',
    );
    await assert.rejects(
      store.storeSnapshotRevision(account, workspace, {
        token: 'token',
        revisionId: 'rev',
        fileId: file,
        path: 'notes/empty.md',
        kind: 'note',
        deleted: false,
        digest: await contentDigest(''),
        text: '',
        document: Uint8Array.of(0, 1),
        epoch: 1,
        serverTime: null,
      }),
    );
    await assert.rejects(store.activateSnapshot('token'));
    assert.equal(await store.readCursor(account, workspace), null);
    assert.equal(await store.readCachedNote(account, workspace, file), null);
  } finally {
    await store.close();
  }
});

await test('a new staging keeps the revisions that an earlier one stored', async () => {
  // Record 0176. A reload during a first sync, or a save that went first,
  // staged a new snapshot that read every revision again.
  const backend = createBackend('staging-reuse');
  const store = await openLocalStore(origin, backend.options());
  const account = randomUUID();
  const workspace = randomUUID();
  const files = [randomUUID(), randomUUID(), randomUUID()];
  const revision = async (index: number, token: string) => {
    const text = `# ${String(index)}\n`;
    await store.storeSnapshotRevision(account, workspace, {
      token,
      revisionId: `rev-${String(index)}`,
      fileId: files[index] ?? '',
      path: `notes/${String(index)}.md`,
      kind: 'note',
      deleted: false,
      digest: await contentDigest(text),
      text,
      document: startDocument(text),
      epoch: 1,
      serverTime: null,
    });
  };
  assert.deepEqual(
    await store.stageSnapshot(
      account,
      workspace,
      'first',
      ['rev-0', 'rev-1'],
      '4',
      'engine-1',
    ),
    ['rev-0', 'rev-1'],
  );
  await revision(0, 'first');
  const missing = await store.stageSnapshot(
    account,
    workspace,
    'second',
    ['rev-0', 'rev-1', 'rev-2'],
    '5',
    'engine-1',
  );
  assert.deepEqual(missing, ['rev-1', 'rev-2']);
  await revision(1, 'second');
  await revision(2, 'second');
  await store.activateSnapshot('second');
  assert.equal(await store.readCursor(account, workspace), '5');
  assert.deepEqual(
    (await store.listLocalFiles(account, workspace)).map((file) => file.path),
    ['notes/0.md', 'notes/1.md', 'notes/2.md'],
  );
  // The first plan went with the move of its revision.
  await assert.rejects(store.activateSnapshot('first'));
  await store.close();
});

await test('a staging of another engine keeps the plan that it still fills', async () => {
  // Record 0176. A new staging removed every earlier plan of the workspace.
  // An engine that still filled its plan, as in a handover of the lease
  // during a pass, then failed its activation as a corrupt store.
  const backend = createBackend('staging-owned');
  const store = await openLocalStore(origin, backend.options());
  const account = randomUUID();
  const workspace = randomUUID();
  const files = [randomUUID(), randomUUID(), randomUUID()];
  const revision = async (index: number, token: string) => {
    const text = `# ${String(index)}\n`;
    await store.storeSnapshotRevision(account, workspace, {
      token,
      revisionId: `rev-${String(index)}`,
      fileId: files[index] ?? '',
      path: `notes/${String(index)}.md`,
      kind: 'note',
      deleted: false,
      digest: await contentDigest(text),
      text,
      document: startDocument(text),
      epoch: 1,
      serverTime: null,
    });
  };
  await store.stageSnapshot(
    account,
    workspace,
    'first',
    ['rev-0', 'rev-1'],
    '4',
    'engine-a',
  );
  await revision(0, 'first');
  // The second engine reuses the stored revision as a copy.
  const missing = await store.stageSnapshot(
    account,
    workspace,
    'second',
    ['rev-0', 'rev-1', 'rev-2'],
    '5',
    'engine-b',
  );
  assert.deepEqual(missing, ['rev-1', 'rev-2']);
  // The first engine still ends its pass.
  await revision(1, 'first');
  await store.activateSnapshot('first');
  assert.equal(await store.readCursor(account, workspace), '4');
  await revision(1, 'second');
  await revision(2, 'second');
  await store.activateSnapshot('second');
  assert.equal(await store.readCursor(account, workspace), '5');
  assert.deepEqual(
    (await store.listLocalFiles(account, workspace)).map((file) => file.path),
    ['notes/0.md', 'notes/1.md', 'notes/2.md'],
  );
  await store.close();
});

await test('a feed page of many files announces one change and each purge', async () => {
  const backend = createBackend('feed-one-change');
  const store = await openLocalStore(origin, backend.options());
  const account = randomUUID();
  const workspace = randomUUID();
  const gone = randomUUID();
  const draft = draftOf(account, workspace, gone, 'copy-gone', 'gone\n');
  await store.saveDraft(draft);
  await store.acknowledge(
    account,
    acceptanceOf(await store.checkpoint(draft, null, 'text'), account, '1'),
  );
  const changes: string[] = [];
  const unsubscribe = store.subscribe((change) => {
    changes.push(`${change.kind}:${change.fileId ?? 'all'}`);
  });
  const remote = async (fileId: string, text: string) => ({
    file: {
      fileId,
      revisionId: `rev-${fileId}`,
      path: `notes/${fileId}.md`,
      fileKind: 'note' as const,
      document: null,
      deleted: false,
      digest: await contentDigest(text),
      text,
    },
    purgedFileId: null,
  });
  await store.applyRemoteChanges(
    account,
    workspace,
    [
      await remote(randomUUID(), 'one\n'),
      await remote(randomUUID(), 'two\n'),
      { file: null, purgedFileId: gone },
    ],
    '2',
  );
  assert.deepEqual(changes, [`purge:${gone}`, 'file:all']);
  changes.length = 0;
  // A page of one file still names it.
  const single = randomUUID();
  await store.applyRemoteChanges(
    account,
    workspace,
    [await remote(single, 'three\n')],
    '3',
  );
  assert.deepEqual(changes, [`file:${single}`]);
  unsubscribe();
  await store.close();
});

/** The start of a note that an editor writes, and the editor document. */
async function startEditedNote(
  store: LocalStore,
  account: string,
  workspace: string,
  fileId: string,
  text: string,
): Promise<Uint8Array> {
  const typed = replaceDocumentText(startDocument(''), text);
  assert.ok(typed.ok);
  await store.mergeNoteWork(
    account,
    workspace,
    fileId,
    1,
    encodeDocumentDelta(
      typed.value.document,
      documentStateVector(startDocument('')),
    ),
  );
  return typed.value.document;
}

/** The text of `document` with `text` in its place, and the update of it. */
function typeInto(
  document: Uint8Array,
  text: string,
): { readonly document: Uint8Array; readonly update: Uint8Array } {
  const typed = replaceDocumentText(document, text);
  assert.ok(typed.ok);
  return {
    document: typed.value.document,
    update: encodeDocumentDelta(
      typed.value.document,
      documentStateVector(document),
    ),
  };
}

await test('document work announces its own kind with the working copy that wrote it', async () => {
  // Record 0175. The work of the open editor announced a file change, so
  // the file list, the loader and the editor itself read again on each key.
  // The mark names the working copy, so only its own editor skips the work:
  // a second editor of the note in this tab joins it.
  const backend = createBackend('document-change');
  const store = await openLocalStore(origin, backend.options());
  const otherStore = await openLocalStore(origin, backend.options());
  const account = randomUUID();
  const workspace = randomUUID();
  const fileId = randomUUID();
  const started = await startEditedNote(
    store,
    account,
    workspace,
    fileId,
    'typed\n',
  );
  const own: LocalChange[] = [];
  const other: LocalChange[] = [];
  const stopOwn = store.subscribe((change) => own.push(change));
  const stopOther = otherStore.subscribe((change) => other.push(change));
  const key = typeInto(started, 'typed more\n');
  await store.appendNoteWork(
    account,
    workspace,
    fileId,
    1,
    key.update,
    'copy-1',
  );
  const change = {
    accountId: account,
    workspaceId: workspace,
    fileId,
    kind: 'document',
    writer: 'copy-1',
  } as const;
  assert.deepEqual(own, [change]);
  assert.deepEqual(other, [change]);
  stopOwn();
  stopOther();
  await otherStore.close();
  await store.close();
});

await test('an appended key is on the disk at once and a checkpoint freezes it', async () => {
  // Record 0175. The editor held its keys in memory for up to a second, so a
  // closed tab, a killed phone browser or a crash lost them. Each frame now
  // appends its update, with no decode of the document, and every read and
  // every version holds it.
  const backend = createBackend('document-append');
  const store = await openLocalStore(origin, backend.options());
  const account = randomUUID();
  const workspace = randomUUID();
  const fileId = randomUUID();
  const started = await startEditedNote(
    store,
    account,
    workspace,
    fileId,
    'first\n',
  );
  const key = typeInto(started, 'first\nsecond\n');
  await store.appendNoteWork(
    account,
    workspace,
    fileId,
    1,
    key.update,
    'copy-1',
  );
  await withRawDatabase(backend, async (tables) => {
    // The append wrote one small row and left the document as it was.
    const updates = await tables.documentUpdates.toArray();
    assert.equal(updates.length, 1);
    const row = await tables.documents.get([
      origin,
      account,
      workspace,
      fileId,
    ]);
    assert.ok(row !== undefined);
    assert.equal(readDocumentText(row.bytes), 'first\n');
  });
  // A tab that opens next, as after a closed tab, reads the key.
  const reopened = await openLocalStore(origin, backend.options());
  const read = await reopened.readNoteDocument(account, workspace, fileId);
  assert.equal(
    read === null ? null : readDocumentText(read.bytes),
    'first\nsecond\n',
  );
  // The version freezes the document with its pending work.
  const draft = draftOf(account, workspace, fileId, 'copy-1', 'stale\n');
  const entry = await reopened.checkpoint(draft, null, {
    kind: 'document',
    epoch: 1,
  });
  assert.ok(entry !== null);
  const revisionId = entry.input.revisions[0]?.id;
  assert.ok(revisionId !== undefined);
  assert.equal(
    await reopened.readRevisionText(account, workspace, revisionId),
    'first\nsecond\n',
  );
  await withRawDatabase(backend, async (tables) => {
    assert.deepEqual(await tables.documentUpdates.toArray(), []);
    const row = await tables.documents.get([
      origin,
      account,
      workspace,
      fileId,
    ]);
    assert.ok(row !== undefined);
    assert.equal(readDocumentText(row.bytes), 'first\nsecond\n');
  });
  await reopened.close();
  await store.close();
});

await test('a version sends document work that left the text as it was', async () => {
  // Undo and then redo give the text of the last version again, but with
  // new characters. A save compared only the text, so it wrote nothing and
  // the new characters stayed on this device. A restore then removed the
  // characters that the server held, and the unsent copy stayed beside the
  // restored text: "fox" and "cat" became "foxcat".
  const backend = createBackend('same-text-work');
  const store = await openLocalStore(origin, backend.options());
  const account = randomUUID();
  const workspace = randomUUID();
  const fileId = randomUUID();
  const original = 'cat dog cat\n';
  const replaced = 'fox dog fox\n';
  const head = await cacheHeldNote(store, account, workspace, fileId, original);
  const source = { kind: 'document', epoch: 1 } as const;
  const draftAt = (sequence: number, baseRevisionId: string): Draft =>
    draftOf(account, workspace, fileId, 'copy-1', replaced, {
      baseRevisionId,
      sequence,
    });
  /** The update that one queued version carries. */
  const workOf = (entry: QueueEntry): Uint8Array => {
    const content = entry.input.revisions[0]?.content;
    assert.ok(content?.kind === 'markdown');
    assert.ok(content.document.work.kind === 'update');
    return content.document.work.update;
  };
  /** The server accepts a version and the feed brings it back. */
  const acceptAndFeed = async (
    entry: QueueEntry,
    cursor: string,
    text: string,
    before: Uint8Array,
    after: Uint8Array,
  ): Promise<void> => {
    const digest = await contentDigest(text);
    const accepted = acceptanceOf(entry, account, cursor);
    await store.acknowledge(account, {
      ...accepted,
      revisions: accepted.revisions.map((revision) => ({
        ...revision,
        digest,
      })),
    });
    await store.applyRemoteChanges(
      account,
      workspace,
      [
        {
          file: {
            fileId,
            revisionId: entry.input.revisions[0]?.id ?? '',
            path: 'notes/one.md',
            fileKind: 'note',
            document: {
              kind: 'update',
              bytes: encodeDocumentDelta(after, documentStateVector(before)),
              epoch: 1,
            },
            deleted: false,
            digest,
            text,
          },
          purgedFileId: null,
        },
      ],
      cursor,
    );
  };
  // Replace all, and its version, which the server accepts.
  const replace = typeInto(head, replaced);
  await store.appendNoteWork(
    account,
    workspace,
    fileId,
    1,
    replace.update,
    'copy-1',
  );
  const first = await store.checkpoint(draftAt(1, 'rev-1'), null, source);
  assert.ok(first !== null);
  const accepted = applyDocumentUpdate(head, workOf(first));
  assert.ok(accepted.ok);
  await acceptAndFeed(first, '2', replaced, head, accepted.value.document);
  // A save of the same text with no new work still writes nothing.
  const firstId = first.input.revisions[0]?.id ?? '';
  assert.equal(await store.checkpoint(draftAt(2, firstId), null, source), null);
  // Undo and redo: the same text with new characters.
  const undone = typeInto(replace.document, original);
  const redone = typeInto(undone.document, replaced);
  for (const work of [undone.update, redone.update])
    await store.appendNoteWork(account, workspace, fileId, 1, work, 'copy-1');
  const second = await store.checkpoint(draftAt(3, firstId), null, source);
  assert.ok(second !== null, 'the version must carry the unsent work');
  // The workspace holds the work of both versions, and a restore of the
  // first text edits that document.
  const held = applyDocumentUpdate(accepted.value.document, workOf(second));
  assert.ok(held.ok);
  assert.equal(held.value.text, replaced);
  await acceptAndFeed(
    second,
    '3',
    replaced,
    accepted.value.document,
    held.value.document,
  );
  const restored = replaceDocumentText(held.value.document, original);
  assert.ok(restored.ok);
  await feedPage(
    store,
    account,
    workspace,
    fileId,
    original,
    {
      kind: 'update',
      bytes: encodeDocumentDelta(
        restored.value.document,
        documentStateVector(held.value.document),
      ),
    },
    1,
    '4',
  );
  const read = await store.readNoteDocument(account, workspace, fileId);
  assert.equal(read === null ? null : readDocumentText(read.bytes), original);
  await store.close();
});

/** The live text of one open editor session. */
type LiveText = ReturnType<typeof editorBinding>['text'];

/**
 * One open editor and the server document of one note.
 *
 * The editor keeps one session, so its later edits continue its clocks as
 * the editor of the application does. The server applies each accepted save
 * to its own document, and the feed brings the work that the save added.
 */
async function openNoteHarness(
  store: LocalStore,
  account: string,
  workspace: string,
  fileId: string,
  text: string,
): Promise<{
  readonly edit: (change: (text: LiveText) => void) => Promise<void>;
  readonly text: () => string;
  readonly version: (sequence: number) => Promise<QueueEntry | null>;
  readonly acknowledge: (entry: QueueEntry, cursor: string) => Promise<void>;
  readonly feed: (entry: QueueEntry, cursor: string) => Promise<void>;
  readonly server: () => Uint8Array;
  readonly close: () => void;
}> {
  let server = await cacheHeldNote(store, account, workspace, fileId, text);
  let base = 'rev-1';
  const session = openDocumentSession(server);
  const live = editorBinding(session).text;
  const accepted = new Map<string, Uint8Array>();
  const workOf = (entry: QueueEntry): Uint8Array => {
    const content = entry.input.revisions[0]?.content;
    assert.ok(content?.kind === 'markdown');
    assert.ok(content.document.work.kind === 'update');
    return content.document.work.update;
  };
  const revisionOf = (entry: QueueEntry): string =>
    entry.input.revisions[0]?.id ?? '';
  return {
    edit: async (change) => {
      const before = session.stateVector();
      change(live);
      await store.appendNoteWork(
        account,
        workspace,
        fileId,
        1,
        session.encodeSince(before),
        'copy-1',
      );
    },
    text: () => session.text(),
    version: (sequence) =>
      store.checkpoint(
        draftOf(account, workspace, fileId, 'copy-1', session.text(), {
          baseRevisionId: base,
          sequence,
        }),
        null,
        { kind: 'document', epoch: 1 },
      ),
    acknowledge: async (entry, cursor) => {
      // The server applies the save to its document when it accepts it.
      if (!accepted.has(revisionOf(entry))) {
        const before = server;
        const applied = applyDocumentUpdate(server, workOf(entry));
        assert.ok(applied.ok);
        server = applied.value.document;
        accepted.set(
          revisionOf(entry),
          encodeDocumentDelta(server, documentStateVector(before)),
        );
      }
      const digest = await contentDigest(readDocumentText(server));
      const answer = acceptanceOf(entry, account, cursor);
      await store.acknowledge(account, {
        ...answer,
        revisions: answer.revisions.map((revision) => ({
          ...revision,
          digest,
        })),
      });
      base = revisionOf(entry);
    },
    feed: async (entry, cursor) => {
      const added = accepted.get(revisionOf(entry));
      assert.ok(added !== undefined, 'the server must accept it first');
      await store.applyRemoteChanges(
        account,
        workspace,
        [
          {
            file: {
              fileId,
              revisionId: revisionOf(entry),
              path: 'notes/one.md',
              fileKind: 'note',
              document: { kind: 'update', bytes: added, epoch: 1 },
              deleted: false,
              digest: await contentDigest(readDocumentText(server)),
              text: readDocumentText(server),
            },
            purgedFileId: null,
          },
        ],
        cursor,
      );
    },
    server: () => server,
    close: () => session.destroy(),
  };
}

/** The document update that one queued version carries. */
function versionWork(entry: QueueEntry): Uint8Array {
  const content = entry.input.revisions[0]?.content;
  assert.ok(content?.kind === 'markdown');
  assert.ok(content.document.work.kind === 'update');
  return content.document.work.update;
}

await test('accepted work that continues earlier work moves what the device knows', async () => {
  // The feed brings the work of each accepted save. When it continues the
  // clocks of a writer, its state vector names no clock, so the state that
  // the device believed the server had never moved, and every later save
  // carried the accepted work again.
  const backend = createBackend('applied-coverage');
  const store = await openLocalStore(origin, backend.options());
  const account = randomUUID();
  const workspace = randomUUID();
  const fileId = randomUUID();
  const note = await openNoteHarness(
    store,
    account,
    workspace,
    fileId,
    'one\n',
  );
  await note.edit((text) => text.insert(4, 'two\n'));
  const first = await note.version(1);
  assert.ok(first !== null);
  await note.acknowledge(first, '2');
  await note.feed(first, '2');
  const afterFirst = note.server();
  await note.edit((text) => text.insert(8, 'three\n'));
  const second = await note.version(2);
  assert.ok(second !== null);
  await note.acknowledge(second, '3');
  await note.feed(second, '3');
  await note.edit((text) => text.insert(14, 'four\n'));
  const third = await note.version(3);
  assert.ok(third !== null);
  // The third save carries only its own work. Work that continues from the
  // state after the first save would join that state, so the vector of that
  // state stays as it is.
  assert.deepEqual(
    advanceCoverage(documentStateVector(afterFirst), versionWork(third)),
    documentStateVector(afterFirst),
  );
  const held = applyDocumentUpdate(note.server(), versionWork(third));
  assert.ok(held.ok);
  assert.equal(held.value.text, 'one\ntwo\nthree\nfour\n');
  note.close();
  await store.close();
});

await test('an acknowledged save is not unsent before the feed brings it', async () => {
  // The server answered and the queue entry went, but the feed had not
  // brought the work yet. A save of the same text then took the accepted
  // work for unsent work and wrote one more version on every Save.
  const backend = createBackend('acknowledged-work');
  const store = await openLocalStore(origin, backend.options());
  const account = randomUUID();
  const workspace = randomUUID();
  const fileId = randomUUID();
  const note = await openNoteHarness(
    store,
    account,
    workspace,
    fileId,
    'cat dog cat\n',
  );
  const replace = (from: string, to: string) => (text: LiveText) => {
    // Each word is replaced from the end, so the earlier positions hold.
    const current = note.text();
    for (let at = current.lastIndexOf(from); at >= 0;) {
      text.delete(at, from.length);
      text.insert(at, to);
      at = at === 0 ? -1 : current.lastIndexOf(from, at - 1);
    }
  };
  await note.edit(replace('cat', 'fox'));
  assert.equal(note.text(), 'fox dog fox\n');
  const first = await note.version(1);
  assert.ok(first !== null);
  await note.acknowledge(first, '2');
  // No feed yet. Save again, twice, and the answer again.
  assert.equal(await note.version(2), null);
  await note.acknowledge(first, '2');
  assert.equal(await note.version(3), null);
  // Undo and redo in this gap: the same text with new characters.
  await note.edit(replace('fox', 'cat'));
  await note.edit(replace('cat', 'fox'));
  assert.equal(note.text(), 'fox dog fox\n');
  const second = await note.version(4);
  assert.ok(second !== null, 'new work after the answer must be saved');
  await note.acknowledge(second, '3');
  assert.equal(await note.version(5), null);
  // The feed arrives late, and a later Save writes nothing.
  await note.feed(first, '2');
  await note.feed(second, '3');
  assert.equal(await note.version(6), null);
  // The feed brought all acknowledged work, so the row no longer holds it.
  await withRawDatabase(backend, async (tables) => {
    const row = await tables.documents.get([
      origin,
      account,
      workspace,
      fileId,
    ]);
    assert.equal(row?.acknowledgedVector, null);
  });
  const read = await store.readNoteDocument(account, workspace, fileId);
  assert.equal(
    read === null ? null : readDocumentText(read.bytes),
    'fox dog fox\n',
  );
  // Typing after the feed is saved as usual.
  await note.edit((text) => text.insert(0, 'new '));
  assert.ok((await note.version(7)) !== null);
  note.close();
  await store.close();
});

await test('a queued save survives a reload and is not written twice', async () => {
  const backend = createBackend('queued-reload');
  const store = await openLocalStore(origin, backend.options());
  const account = randomUUID();
  const workspace = randomUUID();
  const fileId = randomUUID();
  const note = await openNoteHarness(store, account, workspace, fileId, 'a\n');
  await note.edit((text) => text.insert(2, 'b\n'));
  const first = await note.version(1);
  assert.ok(first !== null);
  await store.close();
  // A reload, with the save still waiting for its answer.
  const reopened = await openLocalStore(origin, backend.options());
  const pending = await reopened.pending(account, workspace);
  const [waiting] = pending;
  assert.equal(pending.length, 1);
  assert.ok(waiting !== undefined);
  assert.deepEqual(versionWork(waiting), versionWork(first));
  const again = await reopened.checkpoint(
    draftOf(account, workspace, fileId, 'copy-1', 'a\nb\n', {
      baseRevisionId: 'rev-1',
      sequence: 2,
    }),
    null,
    { kind: 'document', epoch: 1 },
  );
  assert.equal(again, null);
  assert.equal((await reopened.pending(account, workspace)).length, 1);
  note.close();
  await reopened.close();
});

await test('a document row from before the acknowledged state reads and saves', async () => {
  const backend = createBackend('document-row-old');
  const store = await openLocalStore(origin, backend.options());
  const account = randomUUID();
  const workspace = randomUUID();
  const fileId = randomUUID();
  const note = await openNoteHarness(store, account, workspace, fileId, 'x\n');
  await note.edit((text) => text.insert(2, 'y\n'));
  const first = await note.version(1);
  assert.ok(first !== null);
  await note.acknowledge(first, '2');
  await withRawDatabase(backend, async (tables) => {
    const row = await tables.documents.get([
      origin,
      account,
      workspace,
      fileId,
    ]);
    assert.ok(row !== undefined);
    assert.ok(row.acknowledgedVector instanceof Uint8Array);
    const { acknowledgedVector: _dropped, ...older } = row;
    await tables.documents.put(older);
  });
  const read = await store.readNoteDocument(account, workspace, fileId);
  assert.equal(read === null ? null : readDocumentText(read.bytes), 'x\ny\n');
  // Without the field the device knows less, so it saves once more and loses
  // nothing.
  await note.edit((text) => text.insert(4, 'z\n'));
  assert.ok((await note.version(2)) !== null);
  note.close();
  await store.close();
});

await test('the pending updates of a note fold into its document past a bound', async () => {
  // Record 0175. Every read decodes the document and applies each pending
  // update, so the store folds them before that work grows.
  const backend = createBackend('document-fold');
  const store = await openLocalStore(origin, backend.options());
  const account = randomUUID();
  const workspace = randomUUID();
  const fileId = randomUUID();
  let document = await startEditedNote(store, account, workspace, fileId, '');
  let text = '';
  let most = 0;
  for (let key = 0; key < 100; key += 1) {
    text += 'k';
    const typed = typeInto(document, text);
    document = typed.document;
    await store.appendNoteWork(
      account,
      workspace,
      fileId,
      1,
      typed.update,
      'copy-1',
    );
    const pending = await withRawDatabase(backend, (tables) =>
      tables.documentUpdates.count(),
    );
    most = Math.max(most, pending);
  }
  assert.ok(most < 100, `the store held ${String(most)} updates`);
  assert.ok(most > 1, 'the store folded each key at once');
  const read = await store.readNoteDocument(account, workspace, fileId);
  assert.equal(read === null ? null : readDocumentText(read.bytes), text);
  await store.close();
});

await test('remote work keeps the keys that wait to be folded', async () => {
  // Record 0175. A feed page writes the document row of the note. The keys
  // of the open editor that wait beside it join that row, so no write of the
  // row drops a key.
  const backend = createBackend('document-append-remote');
  const store = await openLocalStore(origin, backend.options());
  const account = randomUUID();
  const workspace = randomUUID();
  const fileId = randomUUID();
  const started = await startEditedNote(
    store,
    account,
    workspace,
    fileId,
    'start\n',
  );
  const local = typeInto(started, 'start\nlocal\n');
  await store.appendNoteWork(
    account,
    workspace,
    fileId,
    1,
    local.update,
    'c-1',
  );
  // Another write of the whole row, as a merge of other work does.
  const other = typeInto(started, 'other\nstart\n');
  await store.mergeNoteWork(account, workspace, fileId, 1, other.update);
  const read = await store.readNoteDocument(account, workspace, fileId);
  assert.equal(
    read === null ? null : readDocumentText(read.bytes),
    'other\nstart\nlocal\n',
  );
  await withRawDatabase(backend, async (tables) => {
    assert.deepEqual(await tables.documentUpdates.toArray(), []);
  });
  await store.close();
});

await test('cached note reads finish before the read-only transaction completes', async (context) => {
  const backend = createBackend('cached-note-transaction');
  const store = await openLocalStore(origin, backend.options());
  try {
    const account = randomUUID();
    const workspace = randomUUID();
    const fileId = randomUUID();
    const initial = await startEditedNote(
      store,
      account,
      workspace,
      fileId,
      'body\n',
    );
    const later = typeInto(initial, 'body and pending work\n');
    await store.saveDraft(
      draftOf(account, workspace, fileId, 'copy', 'body\n', {
        documentVector: documentStateVector(initial),
      }),
    );
    await store.appendNoteWork(
      account,
      workspace,
      fileId,
      1,
      later.update,
      'copy',
    );

    // Deliver the completion callback as soon as the final read succeeds.
    let completed = false;
    const getAll: unknown = Reflect.get(FakeIndex.prototype, 'getAll');
    assert.ok(typeof getAll === 'function');
    context.mock.method(
      FakeIndex.prototype,
      'getAll',
      function (
        this: IDBIndex,
        query?: IDBValidKey | IDBKeyRange | null,
        count?: number,
      ) {
        const request: unknown = Reflect.apply(getAll, this, [query, count]);
        assert.ok(request instanceof FakeRequest);
        if (this.objectStore.name !== 'documentUpdates') return request;
        const transaction = this.objectStore.transaction;
        Object.defineProperty(request, 'onsuccess', {
          configurable: true,
          set(handler: typeof request.onsuccess) {
            Object.defineProperty(request, 'onsuccess', {
              value(event: Event) {
                handler?.call(request, event);
                queueMicrotask(() => {
                  const complete = transaction.oncomplete;
                  assert.ok(complete);
                  transaction.oncomplete = null;
                  completed = true;
                  complete.call(transaction, event);
                });
              },
            });
          },
        });
        return request;
      },
    );

    const cached = await store.readCachedNote(account, workspace, fileId);
    assert.equal(completed, true);
    assert.equal(cached?.text, 'body and pending work\n');
    assert.equal(
      cached?.document && readDocumentText(cached.document.bytes),
      cached.text,
    );
  } finally {
    await store.close();
  }
});

await test('a draft that lags its document opens with the text of the document', async () => {
  // Records 0133 and 0175. The editor writes each key to the document at
  // once and the draft after a pause. The text of the draft would undo the
  // newer keys as new work, so the open takes the document when it holds
  // every change that the draft saw.
  const backend = createBackend('draft-vector');
  const store = await openLocalStore(origin, backend.options());
  const account = randomUUID();
  const workspace = randomUUID();
  const fileId = randomUUID();
  const started = await startEditedNote(
    store,
    account,
    workspace,
    fileId,
    'one\n',
  );
  const seen = typeInto(started, 'one\ntwo\n');
  await store.appendNoteWork(account, workspace, fileId, 1, seen.update, 'c-1');
  await store.saveDraft(
    draftOf(account, workspace, fileId, 'c-1', 'one\ntwo\n', {
      documentVector: documentStateVector(seen.document),
    }),
  );
  const later = typeInto(seen.document, 'one\ntwo\nthree\n');
  await store.appendNoteWork(
    account,
    workspace,
    fileId,
    1,
    later.update,
    'c-1',
  );
  const cached = await store.readCachedNote(account, workspace, fileId);
  assert.equal(cached?.text, 'one\ntwo\nthree\n');
  // A draft that saw a change the document lacks keeps its own text: its
  // document write failed, and the draft is the recovery data.
  const lost = typeInto(later.document, 'one\ntwo\nthree\nfour\n');
  await store.saveDraft(
    draftOf(account, workspace, fileId, 'c-1', 'one\ntwo\nthree\nfour\n', {
      sequence: 2,
      documentVector: documentStateVector(lost.document),
    }),
  );
  const recovered = await store.readCachedNote(account, workspace, fileId);
  assert.equal(recovered?.text, 'one\ntwo\nthree\nfour\n');
  // A draft with no vector, as an earlier release wrote, keeps its text too.
  await store.saveDraft(
    draftOf(account, workspace, fileId, 'c-1', 'plain\n', { sequence: 3 }),
  );
  assert.equal(
    (await store.readCachedNote(account, workspace, fileId))?.text,
    'plain\n',
  );
  await store.close();
});

/** A note that the server holds, cached on this device with its document. */
async function cacheHeldNote(
  store: LocalStore,
  account: string,
  workspace: string,
  fileId: string,
  text: string,
): Promise<Uint8Array> {
  const head = startDocument(text);
  await store.cacheServerNote(account, workspace, {
    fileId,
    path: 'notes/one.md',
    kind: 'note',
    revisionId: 'rev-1',
    digest: await contentDigest(text),
    text,
    document: head,
    epoch: 1,
  });
  return head;
}

/** One feed page that brings the work of another writer for one note. */
async function feedPage(
  store: LocalStore,
  account: string,
  workspace: string,
  fileId: string,
  text: string,
  document:
    | { readonly kind: 'document'; readonly bytes: Uint8Array }
    | { readonly kind: 'update'; readonly bytes: Uint8Array },
  epoch: number,
  cursor: string,
): Promise<void> {
  await store.applyRemoteChanges(
    account,
    workspace,
    [
      {
        file: {
          fileId,
          revisionId: `rev-${cursor}`,
          path: 'notes/one.md',
          fileKind: 'note',
          document: { ...document, epoch },
          deleted: false,
          digest: await contentDigest(text),
          text,
        },
        purgedFileId: null,
      },
    ],
    cursor,
  );
}

await test('work of an old generation is refused and the note stays readable', async () => {
  // Record 0181. An editor that kept typing after a new generation of its
  // document arrived appended work that named the old one, and the store
  // labelled it with the new one. Every read and write of the note then
  // failed as corrupt: the note did not open, and each feed page that named
  // it failed, so the sync of the workspace stopped.
  const backend = createBackend('document-generation');
  const store = await openLocalStore(origin, backend.options());
  const account = randomUUID();
  const workspace = randomUUID();
  const fileId = randomUUID();
  const head = await cacheHeldNote(store, account, workspace, fileId, 'one\n');
  const first = typeInto(head, 'one\ntwo\n');
  await store.appendNoteWork(account, workspace, fileId, 1, first.update, 'c');
  // A new generation arrives while the editor holds the old one.
  const reset = startDocument('reset\n');
  await feedPage(
    store,
    account,
    workspace,
    fileId,
    'reset\n',
    { kind: 'document', bytes: reset },
    2,
    '2',
  );
  const later = typeInto(first.document, 'one\ntwo\nthree\n');
  await assert.rejects(
    store.appendNoteWork(account, workspace, fileId, 1, later.update, 'c'),
    (error: unknown) => isLocalStorageError(error) && error.kind === 'stale',
  );
  await assert.rejects(
    store.mergeNoteWork(account, workspace, fileId, 1, later.document),
    (error: unknown) => isLocalStorageError(error) && error.kind === 'stale',
  );
  // A version of the editor would claim the text of the new generation as
  // its own work, so it is refused and writes nothing.
  await assert.rejects(
    store.checkpoint(
      draftOf(account, workspace, fileId, 'c', 'one\ntwo\nthree\n', {
        baseRevisionId: 'rev-1',
      }),
      null,
      { kind: 'document', epoch: 1 },
    ),
    (error: unknown) => isLocalStorageError(error) && error.kind === 'stale',
  );
  assert.deepEqual(await store.pending(account, workspace), []);
  // The note opens, and the next feed page applies.
  const cached = await store.readCachedNote(account, workspace, fileId);
  assert.equal(cached?.text, 'reset\n');
  assert.equal(cached?.document?.epoch, 2);
  const more = typeInto(reset, 'reset\nmore\n');
  await feedPage(
    store,
    account,
    workspace,
    fileId,
    'reset\nmore\n',
    { kind: 'update', bytes: more.update },
    2,
    '3',
  );
  const read = await store.readNoteDocument(account, workspace, fileId);
  assert.equal(
    read === null ? null : readDocumentText(read.bytes),
    'reset\nmore\n',
  );
  // Work of the new generation appends as before.
  const typed = typeInto(more.document, 'reset\nmore\nnew\n');
  await store.appendNoteWork(account, workspace, fileId, 2, typed.update, 'd');
  assert.equal(
    (await store.readCachedNote(account, workspace, fileId))?.text,
    'reset\nmore\nnew\n',
  );
  await store.close();
});

await test('a document that cannot be decoded fails a cached open as a storage error', async () => {
  const backend = createBackend('document-undecodable');
  const store = await openLocalStore(origin, backend.options());
  const account = randomUUID();
  const workspace = randomUUID();
  const fileId = randomUUID();
  const head = await cacheHeldNote(store, account, workspace, fileId, 'one\n');
  const work = typeInto(head, 'one\ntwo\n');
  await store.appendNoteWork(account, workspace, fileId, 1, work.update, 'c');
  await store.close();
  await withRawDatabase(backend, async (tables) => {
    const row = await tables.documents.get([
      origin,
      account,
      workspace,
      fileId,
    ]);
    assert.ok(row !== undefined);
    await tables.documents.put({ ...row, bytes: new Uint8Array([255, 1, 2]) });
  });
  const reopened = await openLocalStore(origin, backend.options());
  await assert.rejects(
    reopened.readCachedNote(account, workspace, fileId),
    (error: unknown) => isLocalStorageError(error),
  );
  await reopened.close();
});

await test('an update that the document cannot take never makes the note unreadable', async () => {
  // Record 0181. An append that failed left the appends after it with work
  // that names what it wrote, and an earlier release stored them. The fold
  // refused the whole row, so the note did not open and every feed page that
  // named it failed. The fold now leaves such an update out, and the next
  // write of the row removes it.
  const backend = createBackend('document-orphan');
  const store = await openLocalStore(origin, backend.options());
  const account = randomUUID();
  const workspace = randomUUID();
  const fileId = randomUUID();
  const head = await cacheHeldNote(store, account, workspace, fileId, 'one\n');
  const good = typeInto(head, 'one\ntwo\n');
  await store.appendNoteWork(account, workspace, fileId, 1, good.update, 'c');
  // The append of this work failed, so the store never held it.
  const failed = typeInto(good.document, 'one\ntwo\nthree\n');
  const orphan = typeInto(failed.document, 'one\ntwo\nthree\nfour\n');
  await withRawDatabase(backend, async (tables) => {
    for (const [updateId, bytes] of [
      ['orphan', orphan.update],
      ['malformed', new Uint8Array([255, 1, 2])],
    ] as const)
      await tables.documentUpdates.put({
        serverOrigin: origin,
        accountId: account,
        workspaceId: workspace,
        fileId,
        updateId,
        epoch: 1,
        bytes,
      });
  });
  const reopened = await openLocalStore(origin, backend.options());
  const read = await reopened.readNoteDocument(account, workspace, fileId);
  assert.equal(
    read === null ? null : readDocumentText(read.bytes),
    'one\ntwo\n',
  );
  assert.equal(
    (await reopened.readCachedNote(account, workspace, fileId))?.text,
    'one\ntwo\n',
  );
  // A feed page that names the note applies, keeps the good work, and
  // removes the updates that never apply.
  const other = typeInto(head, 'zero\none\n');
  await feedPage(
    reopened,
    account,
    workspace,
    fileId,
    'zero\none\n',
    { kind: 'update', bytes: other.update },
    1,
    '2',
  );
  const after = await reopened.readNoteDocument(account, workspace, fileId);
  assert.equal(
    after === null ? null : readDocumentText(after.bytes),
    'zero\none\ntwo\n',
  );
  await withRawDatabase(backend, async (tables) => {
    assert.deepEqual(await tables.documentUpdates.toArray(), []);
  });
  await reopened.close();
  await store.close();
});

await test('a whole document of the server applies over keys that build on local work', async () => {
  // Record 0181. A snapshot writes the whole document of the server over
  // the row. A key of the open editor that built on unsent local work then
  // named items that the row no longer held, and the snapshot failed as
  // corrupt each time, so the sync stopped. The editor writes its whole
  // document again when it reads the row (note-work.test.ts).
  const backend = createBackend('document-snapshot-under-keys');
  const store = await openLocalStore(origin, backend.options());
  const account = randomUUID();
  const workspace = randomUUID();
  const fileId = randomUUID();
  const head = await cacheHeldNote(store, account, workspace, fileId, 'one\n');
  const local = typeInto(head, 'one\nlocal\n');
  await store.mergeNoteWork(account, workspace, fileId, 1, local.update);
  const key = typeInto(local.document, 'one\nlocal\nkey\n');
  await store.appendNoteWork(account, workspace, fileId, 1, key.update, 'c');
  const served = typeInto(head, 'one\nserver\n');
  await feedPage(
    store,
    account,
    workspace,
    fileId,
    'one\nserver\n',
    { kind: 'document', bytes: served.document },
    1,
    '2',
  );
  const read = await store.readNoteDocument(account, workspace, fileId);
  assert.equal(
    read === null ? null : readDocumentText(read.bytes),
    'one\nserver\n',
  );
  // The whole document of the editor brings the local work back.
  await store.mergeNoteWork(account, workspace, fileId, 1, key.document);
  const repaired = await store.readNoteDocument(account, workspace, fileId);
  const text = repaired === null ? '' : readDocumentText(repaired.bytes);
  // The two writers inserted at one place, so either may come first.
  assert.ok(text.includes('server\n'), text);
  assert.ok(text.includes('local\nkey\n'), text);
  await store.close();
});

await test('keys that no draft holds open with the text of the document', async () => {
  // Record 0175. A tab that closed one frame after its last key left the key
  // in the document and no draft. The open read the text of the head, and
  // the editor wrote that text over the document as new work, so the key
  // went.
  const backend = createBackend('document-no-draft');
  const store = await openLocalStore(origin, backend.options());
  const account = randomUUID();
  const workspace = randomUUID();
  const fileId = randomUUID();
  const head = startDocument('one\n');
  await store.cacheServerNote(account, workspace, {
    fileId,
    path: 'notes/one.md',
    kind: 'note',
    revisionId: 'rev-1',
    digest: await contentDigest('one\n'),
    text: 'one\n',
    document: head,
    epoch: 1,
  });
  const read = await store.readNoteDocument(account, workspace, fileId);
  assert.ok(read !== null);
  const key = typeInto(read.bytes, 'one\ntwo\n');
  await store.appendNoteWork(account, workspace, fileId, 1, key.update, 'c-1');
  const reopened = await openLocalStore(origin, backend.options());
  const cached = await reopened.readCachedNote(account, workspace, fileId);
  assert.equal(cached?.text, 'one\ntwo\n');
  assert.equal(
    cached?.document === null || cached === null
      ? null
      : readDocumentText(cached.document.bytes),
    'one\ntwo\n',
  );
  await reopened.close();
  await store.close();
});

await test('browser stores share a fallback bus without BroadcastChannel', async () => {
  const windowDescriptor = Object.getOwnPropertyDescriptor(
    globalThis,
    'window',
  );
  const channelDescriptor = Object.getOwnPropertyDescriptor(
    globalThis,
    'BroadcastChannel',
  );
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: {},
  });
  Object.defineProperty(globalThis, 'BroadcastChannel', {
    configurable: true,
    value: undefined,
  });
  try {
    const backend = createBackend('browser-fallback-bus');
    const store = await openLocalStore(origin, backend.options());
    const otherStore = await openLocalStore(origin, backend.options());
    await store.close();
    const writingStore = await openLocalStore(origin, backend.options());
    const account = randomUUID();
    const workspace = randomUUID();
    const file = randomUUID();
    const changes: string[] = [];
    const unsubscribe = otherStore.subscribe((change) => {
      changes.push(`${change.kind}:${change.fileId ?? 'all'}`);
    });
    await writingStore.saveDraft(
      draftOf(account, workspace, file, 'copy-a', 'fallback text\n'),
    );
    assert.deepEqual(changes, [`draft:${file}`]);
    unsubscribe();
    await writingStore.close();
    await otherStore.close();
  } finally {
    if (windowDescriptor === undefined)
      Reflect.deleteProperty(globalThis, 'window');
    else Object.defineProperty(globalThis, 'window', windowDescriptor);
    if (channelDescriptor === undefined)
      Reflect.deleteProperty(globalThis, 'BroadcastChannel');
    else
      Object.defineProperty(globalThis, 'BroadcastChannel', channelDescriptor);
  }
});

await test('a draft that matches a newer accepted head is dropped on open', async () => {
  const backend = createBackend('draft-matches-head');
  const store = await openLocalStore(origin, backend.options());
  const account = randomUUID();
  const workspace = randomUUID();
  const file = randomUUID();

  // This device saves once and keeps typing, so a draft exists over the
  // accepted head it created.
  const first = draftOf(account, workspace, file, 'copy-a', 'one\n');
  await store.saveDraft(first);
  const entry = await store.checkpoint(first, null, 'text');
  const firstRevision = entry?.input.revisions[0]?.id ?? '';
  await store.acknowledge(account, acceptanceOf(entry, account, '10'));
  const shared = '# Shared\n';
  await store.saveDraft({ ...first, text: shared, sequence: 2 });

  // Another device saves exactly that text, and the change feed brings it.
  const remoteRevision = randomUUID();
  await store.applyRemoteChanges(
    account,
    workspace,
    [
      {
        file: {
          fileId: file,
          revisionId: remoteRevision,
          path: 'notes/one.md',
          fileKind: 'note',
          // The feed sends the work of every note (record 0085). A whole
          // document stands for the save of the other device.
          document: {
            kind: 'document',
            bytes: startDocument(shared),
            epoch: 1,
          },
          deleted: false,
          digest: await contentDigest(shared),
          text: shared,
        },
        purgedFileId: null,
      },
    ],
    '11',
  );

  const cached = await store.readCachedNote(account, workspace, file);
  assert.equal(cached?.stale, false);
  assert.equal(cached?.text, shared);
  // The draft says nothing the accepted head does not say, so it is gone and
  // the head is what opened.
  assert.equal(cached?.workingCopyId, undefined);
  assert.equal(cached?.baseRevisionId, remoteRevision);
  assert.equal(await store.readDraft(account, workspace, 'copy-a'), null);
  assert.notEqual(remoteRevision, firstRevision);
  await store.close();
});

await test('a draft over an older accepted head opens as stale', async () => {
  const backend = createBackend('draft-stale');
  let failing = false;
  const factory = createFailingFactory(backend.factory, () =>
    failing
      ? {
          store: 'acceptedFiles',
          method: 'put',
          error: new DOMException('forced abort', 'AbortError'),
        }
      : null,
  );
  const store = await openLocalStore(
    origin,
    backend.options({ indexedDB: factory }),
  );
  const account = randomUUID();
  const workspace = randomUUID();
  const file = randomUUID();

  const first = draftOf(account, workspace, file, 'copy-a', 'one\n');
  await store.saveDraft(first);
  const entry = await store.checkpoint(first, null, 'text');
  const firstRevision = entry?.input.revisions[0]?.id ?? '';
  await store.acknowledge(account, acceptanceOf(entry, account, '10'));
  await store.saveDraft({ ...first, text: 'my own text\n', sequence: 2 });

  const remoteText = '# From the other device\n';
  const remoteRevision = randomUUID();
  await store.applyRemoteChanges(
    account,
    workspace,
    [
      {
        file: {
          fileId: file,
          revisionId: remoteRevision,
          path: 'notes/one.md',
          fileKind: 'note',
          document: null,
          deleted: false,
          digest: await contentDigest(remoteText),
          text: remoteText,
        },
        purgedFileId: null,
      },
    ],
    '11',
  );

  const cached = await store.readCachedNote(account, workspace, file);
  assert.equal(cached?.stale, true);
  // Both texts reach the caller, so the person chooses and nothing is lost.
  assert.equal(cached?.text, 'my own text\n');
  assert.equal(cached?.acceptedText, remoteText);
  assert.equal(cached?.acceptedRevisionId, remoteRevision);
  assert.equal(cached?.baseRevisionId, firstRevision);
  assert.equal(cached?.workingCopyId, 'copy-a');

  // Discard and the head handoff are one transaction. A failed handoff
  // must leave the old draft available for another decision.
  const changes: string[] = [];
  const stop = store.subscribe((change) => changes.push(change.kind));
  failing = true;
  await assert.rejects(
    store.dropDraft(account, workspace, 'copy-a'),
    (failure: unknown) =>
      isLocalStorageError(failure) && failure.kind === 'aborted',
  );
  failing = false;
  assert.deepEqual(changes, [], 'A rolled-back handoff must publish nothing.');
  stop();
  assert.equal(
    (await store.readDraft(account, workspace, 'copy-a'))?.text,
    'my own text\n',
  );
  assert.equal(
    (await store.readFileSaveSnapshot(account, workspace, file))
      .localHeadRevisionId,
    firstRevision,
  );

  // Keeping the text moves only its base, so the next save reaches the
  // server head instead of naming the one it replaced.
  await store.rebaseDraft(account, workspace, 'copy-a');
  const kept = await store.readCachedNote(account, workspace, file);
  assert.equal(kept?.stale, false);
  assert.equal(kept?.text, 'my own text\n');
  assert.equal(kept?.baseRevisionId, remoteRevision);
  const next = await store.checkpoint(
    {
      ...first,
      text: 'my own text\n',
      sequence: 3,
      baseRevisionId: kept?.baseRevisionId ?? null,
    },
    null,
    'text',
  );
  assert.deepEqual(next?.input.expectedHeads, { [file]: remoteRevision });
  assert.deepEqual(next?.input.revisions[0]?.parents, [remoteRevision]);
  await store.close();
});

await test('a working copy with nothing to recover follows a newer head', async () => {
  const backend = createBackend('settled-draft-follows');
  const store = await openLocalStore(origin, backend.options());
  const account = randomUUID();
  const workspace = randomUUID();
  const file = randomUUID();
  const first = 'one\n';

  // The note as the server holds it, and the flush an editor writes when it
  // opens the note and the person types nothing.
  await store.cacheServerNote(account, workspace, {
    fileId: file,
    path: 'notes/one.md',
    kind: 'note',
    revisionId: 'rev-1',
    digest: await contentDigest(first),
    text: first,
  });
  const opened = draftOf(account, workspace, file, 'copy-a', first, {
    baseRevisionId: 'rev-1',
  });
  await store.saveDraft(opened);

  const second = 'two\n';
  await store.applyRemoteChanges(
    account,
    workspace,
    [
      {
        file: {
          fileId: file,
          revisionId: 'rev-2',
          path: 'notes/one.md',
          fileKind: 'note',
          document: null,
          deleted: false,
          digest: await contentDigest(second),
          text: second,
        },
        purgedFileId: null,
      },
    ],
    '2',
  );

  // The working copy said only what the head it was written over said, so it
  // has nothing left to recover and it does not shadow the newer text.
  assert.equal(await store.readDraft(account, workspace, 'copy-a'), null);
  const cached = await store.readCachedNote(account, workspace, file);
  assert.equal(cached?.text, second);
  assert.equal(cached?.stale, false);
  assert.equal(cached?.baseRevisionId, 'rev-2');
  await store.close();
});

await test('a save names the accepted revision its content descends from', async () => {
  const backend = createBackend('precondition-of-parent');
  const store = await openLocalStore(origin, backend.options());
  const account = randomUUID();
  const workspace = randomUUID();
  const file = randomUUID();

  await store.cacheServerNote(account, workspace, {
    fileId: file,
    path: 'notes/one.md',
    kind: 'note',
    revisionId: 'rev-1',
    digest: await contentDigest('one\n'),
    text: 'one\n',
    document: startDocument('one\n'),
    epoch: 1,
  });
  // The person types over the text of `rev-1`, and the ordered feed brings a
  // version of another device before the version of this device is written.
  const typed = draftOf(account, workspace, file, 'copy-a', 'mine\n', {
    baseRevisionId: 'rev-1',
  });
  await store.saveDraft(typed);
  await store.applyRemoteChanges(
    account,
    workspace,
    [
      {
        file: {
          fileId: file,
          revisionId: 'rev-2',
          path: 'notes/one.md',
          fileKind: 'note',
          document: null,
          deleted: false,
          digest: await contentDigest('theirs\n'),
          text: 'theirs\n',
        },
        purgedFileId: null,
      },
    ],
    '2',
  );

  const queued = await store.checkpoint(typed, null, 'text');
  // The precondition names `rev-1`, which this text was written over. A
  // precondition of `rev-2` would tell the server that this save had read the
  // version of the other device, and the server would replace it in silence.
  assert.deepEqual(queued?.input.expectedHeads, { [file]: 'rev-1' });
  assert.deepEqual(queued?.input.revisions[0]?.parents, ['rev-1']);

  // A second version of the same working copy keeps naming that revision,
  // because the chain between them has not reached the server yet.
  const again = await store.checkpoint(
    { ...typed, text: 'mine again\n', sequence: 2 },
    null,
    'text',
  );
  assert.deepEqual(again?.input.expectedHeads, { [file]: 'rev-1' });
  await store.close();
});

await test('a deletion names the revision it removes, not a newer head', async () => {
  const backend = createBackend('precondition-of-deletion');
  const store = await openLocalStore(origin, backend.options());
  const account = randomUUID();
  const workspace = randomUUID();
  const file = randomUUID();

  await store.cacheServerNote(account, workspace, {
    fileId: file,
    path: 'notes/one.md',
    kind: 'note',
    revisionId: 'rev-1',
    digest: await contentDigest('one\n'),
    text: 'one\n',
    document: startDocument('one\n'),
    epoch: 1,
  });
  const typed = draftOf(account, workspace, file, 'copy-a', 'mine\n', {
    baseRevisionId: 'rev-1',
  });
  await store.saveDraft(typed);
  await store.applyRemoteChanges(
    account,
    workspace,
    [
      {
        file: {
          fileId: file,
          revisionId: 'rev-2',
          path: 'notes/one.md',
          fileKind: 'note',
          document: null,
          deleted: false,
          digest: await contentDigest('theirs\n'),
          text: 'theirs\n',
        },
        purgedFileId: null,
      },
    ],
    '2',
  );

  const [queued] = await store.trashFiles(account, workspace, [file]);
  // The server refuses a deletion whose precondition is behind the head, so
  // this value is what keeps a deletion from removing text this device never
  // read.
  assert.deepEqual(queued?.input.expectedHeads, { [file]: 'rev-1' });
  await store.close();
});

await test('a restore reaches a device that holds the replaced text', async () => {
  const backend = createBackend('restore-over-working-copy');
  const store = await openLocalStore(origin, backend.options());
  const account = randomUUID();
  const workspace = randomUUID();
  const file = randomUUID();

  // The note as this device wrote it and the server accepted it. The working
  // copy stays, because the editor is open on the note.
  const written = draftOf(account, workspace, file, 'copy-a', 'newest\n');
  await store.saveDraft(written);
  const entry = await store.checkpoint(written, null, 'text');
  await store.acknowledge(account, acceptanceOf(entry, account, '4'));

  // History restore writes an older version as the newest one on the server.
  await store.applyRemoteChanges(
    account,
    workspace,
    [
      {
        file: {
          fileId: file,
          revisionId: 'restored-revision',
          path: 'notes/one.md',
          fileKind: 'note',
          // The feed sends the work of every note (record 0085).
          document: {
            kind: 'document',
            bytes: startDocument('older\n'),
            epoch: 1,
          },
          deleted: false,
          digest: await contentDigest('older\n'),
          text: 'older\n',
        },
        purgedFileId: null,
      },
    ],
    '5',
  );

  // The working copy held exactly the text the restore replaced, so it keeps
  // nothing. Without the drop the note would open with `newest` again and the
  // restore would read as an action that did nothing.
  assert.equal(await store.readDraft(account, workspace, 'copy-a'), null);
  const cached = await store.readCachedNote(account, workspace, file);
  assert.equal(cached?.text, 'older\n');
  assert.equal(cached?.stale, false);
  await store.close();
});

await test('a remote change keeps a draft that differs from it', async () => {
  const backend = createBackend('remote-keeps-draft');
  const store = await openLocalStore(origin, backend.options());
  const account = randomUUID();
  const workspace = randomUUID();
  const file = randomUUID();

  const first = draftOf(account, workspace, file, 'copy-a', 'one\n');
  await store.saveDraft(first);
  const entry = await store.checkpoint(first, null, 'text');
  const firstRevision = entry?.input.revisions[0]?.id ?? '';
  await store.acknowledge(account, acceptanceOf(entry, account, '10'));
  // The draft is renamed as well as retyped, so its identity is at stake.
  await store.saveDraft({
    ...first,
    text: 'my own text\n',
    path: 'notes/renamed.md',
    sequence: 2,
  });

  const remoteRevision = randomUUID();
  await store.applyRemoteChanges(
    account,
    workspace,
    [
      {
        file: {
          fileId: file,
          revisionId: remoteRevision,
          path: 'notes/one.md',
          fileKind: 'note',
          document: null,
          deleted: false,
          digest: await contentDigest('# Other\n'),
          text: '# Other\n',
        },
        purgedFileId: null,
      },
    ],
    '11',
  );

  const accepted = (await store.listAcceptedFiles(account, workspace)).find(
    (row) => row.fileId === file,
  );
  // The accepted head follows the server. The local head does not move,
  // because a draft that differs from the arriving head is unsubmitted work.
  // Without the draft half of the dirty test the local head would be the
  // remote revision and the draft would keep shadowing it.
  assert.equal(accepted?.acceptedHeadRevisionId, remoteRevision);
  assert.equal(accepted?.localHeadRevisionId, firstRevision);
  const draft = await store.readDraft(account, workspace, 'copy-a');
  assert.equal(draft?.text, 'my own text\n');
  assert.equal(draft?.path, 'notes/renamed.md');
  // The rename is still the identity the note opens with, and the open is
  // stale, so the person is told before that rename becomes a version.
  const cached = await store.readCachedNote(account, workspace, file);
  assert.equal(cached?.path, 'notes/renamed.md');
  assert.equal(cached?.stale, true);
  assert.equal(cached?.acceptedPath, 'notes/one.md');
  await store.close();
});

await test('a checkpoint of an older buffer is refused', async () => {
  const backend = createBackend('stale-checkpoint');
  const store = await openLocalStore(origin, backend.options());
  const account = randomUUID();
  const workspace = randomUUID();
  const file = randomUUID();

  const older = draftOf(account, workspace, file, 'copy-a', 'first text\n');
  await store.saveDraft(older);
  await store.saveDraft({ ...older, text: 'newest text\n', sequence: 5 });

  await assert.rejects(
    () => store.checkpoint(older, null, 'text'),
    (thrown: unknown) => {
      assert.ok(isLocalStorageError(thrown));
      assert.equal(thrown.kind, 'stale');
      return true;
    },
  );
  // Nothing was written, so the newest text is still the working copy.
  assert.deepEqual(await store.pending(account, workspace), []);
  assert.equal(
    (await store.listCheckpoints(account, workspace, file)).length,
    0,
  );
  assert.equal(
    (await store.readDraft(account, workspace, 'copy-a'))?.text,
    'newest text\n',
  );
  await store.close();
});

await test('a parked save keeps its text in the recovery area', async () => {
  const backend = createBackend('parked-save');
  const store = await openLocalStore(origin, backend.options());
  const account = randomUUID();
  const workspace = randomUUID();
  const file = randomUUID();

  const draft = draftOf(account, workspace, file, 'copy-a', 'refused text\n');
  await store.saveDraft(draft);
  const entry = await store.checkpoint(draft, null, 'text');
  assert.ok(entry !== null);

  // The server refused the save for good, so the queue parks it.
  await parkRefusedSave(store, account, entry, 'path_conflict');
  const parked = await store.listLocalConflicts(account, workspace);
  assert.equal(parked.length, 1);
  assert.equal(parked[0]?.errorCode, 'path_conflict');

  const kept = await store.recover(account, workspace);
  assert.equal(kept.length, 1);
  assert.equal(kept[0]?.text, 'refused text\n');
  assert.equal(kept[0]?.path, 'notes/one.md');
  assert.equal(kept[0]?.reason, 'save_refused');
  assert.equal(kept[0]?.code, 'path_conflict');
  assert.equal(kept[0]?.mutationId, entry.input.mutationId);
  assert.equal(kept[0]?.fileId, file);

  // Discarding the parked entry leaves the queue empty and never sends it.
  await store.discardQueueEntry(account, entry.input.mutationId);
  assert.deepEqual(await store.pending(account, workspace), []);
  await store.close();
});

await test('the footer reads a parked save of the store as no send', async () => {
  // The defect this covers: the footer counted every queue entry as a send,
  // so a parked save read "Sending your save to the server." for as long as
  // it waited in Needs attention.
  const backend = createBackend('parked-footer');
  const store = await openLocalStore(origin, backend.options());
  const account = randomUUID();
  const workspace = randomUUID();
  const footerNow = async (): Promise<string> =>
    syncFooter({
      state: syncStateOfQueue(
        startingSyncState,
        syncQueueOf(await store.pending(account, workspace)),
      ),
      online: true,
      noteName: null,
      openNoteWriteFailed: false,
    }).line;

  const refused = draftOf(account, workspace, randomUUID(), 'copy-a', 'a\n');
  await store.saveDraft(refused);
  const entry = await store.checkpoint(refused, null, 'text');
  assert.ok(entry !== null);
  await parkRefusedSave(
    store,
    account,
    entry,
    'unrenderable_note',
    'note_too_many_marks',
  );
  assert.equal(await footerNow(), '1 save needs attention.');

  // A save of another note waits behind it, and the parked save stays in view.
  const other = draftOf(account, workspace, randomUUID(), 'copy-b', 'b\n');
  await store.saveDraft(other);
  assert.ok((await store.checkpoint(other, null, 'text')) !== null);
  assert.equal(await footerNow(), '1 save needs attention.');

  // The row states the cause and the time as separate sentences.
  const row = parkedSaves(await store.recover(account, workspace))[0];
  assert.ok(row !== undefined);
  assert.deepEqual(parkedSaveLines(row, new Date(row.createdAt)), {
    cause:
      'A paragraph of this note has too many formatting marks. Divide the paragraph. The text stays on this device.',
    kept: 'Kept less than a minute ago.',
  });

  // Discard ends the attention, and the other save is a send.
  await store.discardQueueEntry(account, entry.input.mutationId);
  assert.equal(await footerNow(), 'Sending your save to the server.');
  await store.close();
});

await test('an unknown refusal code still parks the text', async () => {
  const backend = createBackend('parked-unknown');
  const store = await openLocalStore(origin, backend.options());
  const account = randomUUID();
  const workspace = randomUUID();
  const file = randomUUID();

  const draft = draftOf(account, workspace, file, 'copy-a', 'kept text\n');
  await store.saveDraft(draft);
  const entry = await store.checkpoint(draft, null, 'text');
  assert.ok(entry !== null);
  await parkRefusedSave(store, account, entry, 'deleted_remotely');

  const kept = await store.recover(account, workspace);
  assert.equal(kept[0]?.code, 'deleted_remotely');
  assert.equal(kept[0]?.reason, 'save_refused');
  await store.close();
});

await test('a parked save keeps the limit of the grammar that refused its note', async () => {
  // Record 0182. The record kept only the answer code, which is one code for
  // every limit, so Needs attention named no cause and no change that helps.
  const backend = createBackend('parked-refusal');
  const store = await openLocalStore(origin, backend.options());
  const account = randomUUID();
  const workspace = randomUUID();
  const draft = draftOf(account, workspace, randomUUID(), 'copy-a', 'cells\n');
  await store.saveDraft(draft);
  const entry = await store.checkpoint(draft, null, 'text');
  assert.ok(entry !== null);
  await parkRefusedSave(
    store,
    account,
    entry,
    'unrenderable_note',
    'note_too_many_cells',
  );
  await store.close();

  // The record is read again through the validation of a new open.
  const reopened = await openLocalStore(origin, backend.options());
  const kept = await reopened.recover(account, workspace);
  assert.equal(kept[0]?.noteRefusal, 'note_too_many_cells');
  assert.equal(
    parkedSaves(kept)[0]?.reason,
    'The tables of this note have too many cells. Move some rows to another note.',
  );
  await reopened.close();
});

await test('a parked save of the schema before the cause keeps the sentence of its code', async () => {
  // A device of the earlier release kept the record with no cause. The step
  // to the new schema gives it none, so the record still opens and reads the
  // sentence of its answer code.
  const backend = createBackend('parked-before-cause');
  const store = await openLocalStore(origin, backend.options());
  const account = randomUUID();
  const workspace = randomUUID();
  const draft = draftOf(account, workspace, randomUUID(), 'copy-a', 'old\n');
  await store.saveDraft(draft);
  const entry = await store.checkpoint(draft, null, 'text');
  assert.ok(entry !== null);
  await parkRefusedSave(store, account, entry, 'unrenderable_note');
  await store.close();

  await withRawDatabase(backend, async (tables) => {
    // Put the record and the schema back in the shape of version 8.
    await tables.recovery.toCollection().modify((value) => {
      const stored: Record<string, unknown> = value;
      delete stored['noteRefusal'];
    });
    const meta = await storedMeta(tables);
    await tables.meta.put({ ...meta, schemaVersion: 8 });
  });

  const reopened = await openLocalStore(origin, backend.options());
  const kept = await reopened.recover(account, workspace);
  assert.equal(kept.length, 1);
  assert.equal(kept[0]?.noteRefusal, null);
  assert.equal(kept[0]?.code, 'unrenderable_note');
  assert.equal(
    parkedSaves(kept)[0]?.reason,
    parkedSaveReason('save_refused', 'unrenderable_note'),
  );
  const meta = await withRawDatabase(backend, (tables) => storedMeta(tables));
  assert.equal(meta.schemaVersion, currentSchemaVersion);
  await reopened.close();
});

await test('a draft with no base is not reported as stale', async () => {
  const backend = createBackend('draft-no-base');
  const store = await openLocalStore(origin, backend.options());
  const account = randomUUID();
  const workspace = randomUUID();
  const file = randomUUID();

  // The note starts on this device, so its first draft names no base.
  const created = draftOf(account, workspace, file, 'copy-a', 'first\n');
  await store.saveDraft(created);
  const entry = await store.checkpoint(created, null, 'text');
  const revisionId = entry?.input.revisions[0]?.id ?? '';
  await store.acknowledge(account, acceptanceOf(entry, account, '10'));

  // A second working copy of the same file writes without a base, which is
  // what a caller does when its own draft row was already removed. An
  // unknown base is not evidence that the server moved on, so no stale
  // choice is offered and no false warning reaches the person. The accepted
  // row is then the newer statement of the file and it opens instead.
  await store.saveDraft(
    draftOf(account, workspace, file, 'copy-b', 'later text\n', {
      baseRevisionId: null,
      sequence: 1,
    }),
  );
  const cached = await store.readCachedNote(account, workspace, file);
  assert.equal(cached?.stale, false);
  assert.equal(cached?.acceptedText, null);
  assert.equal(cached?.text, 'first\n');
  assert.equal(cached?.acceptedRevisionId, revisionId);
  await store.close();
});

await test('a queued save of this device never reads as a stale draft', async () => {
  const backend = createBackend('own-head-not-stale');
  const store = await openLocalStore(origin, backend.options());
  const account = randomUUID();
  const workspace = randomUUID();
  const file = randomUUID();

  const first = draftOf(account, workspace, file, 'copy-a', 'one\n');
  await store.saveDraft(first);
  const accepted = await store.checkpoint(first, null, 'text');
  const acceptedRevision = accepted?.input.revisions[0]?.id ?? '';
  await store.acknowledge(account, acceptanceOf(accepted, account, '10'));

  // A second save waits for the server, so the accepted head is behind the
  // work of this device rather than ahead of it. That is not a stale draft.
  const second = { ...first, text: 'two\n', sequence: 2 };
  await store.saveDraft(second);
  const queued = await store.checkpoint(second, null, 'text');
  assert.ok(queued !== null);
  await store.saveDraft({ ...second, text: 'three\n', sequence: 3 });

  const cached = await store.readCachedNote(account, workspace, file);
  assert.equal(cached?.stale, false);
  assert.equal(cached?.acceptedText, null);
  assert.equal(cached?.text, 'three\n');
  assert.equal(cached?.acceptedRevisionId, acceptedRevision);
  await store.close();
});

await test('a draft already in the merged document opens on the new head', async () => {
  const store = await openLocalStore(
    origin,
    createBackend('merged-draft-open').options(),
  );
  const accountId = randomUUID();
  const workspaceId = randomUUID();
  const fileId = randomUUID();
  try {
    const draft = draftOf(accountId, workspaceId, fileId, 'copy-a', 'Start\n');
    const created = await store.checkpoint(draft, null, 'text');
    assert.ok(created);
    await store.acknowledge(accountId, acceptanceOf(created, accountId, '1'));
    const base = await store.readNoteDocument(accountId, workspaceId, fileId);
    assert.ok(base);
    const local = replaceDocumentText(base.bytes, 'Start\nLocal\n');
    const remote = replaceDocumentText(base.bytes, 'Remote\nStart\n');
    assert.ok(local.ok && remote.ok);
    const vector = documentStateVector(base.bytes);
    await store.appendNoteWork(
      accountId,
      workspaceId,
      fileId,
      base.epoch,
      encodeDocumentDelta(local.value.document, vector),
      draft.workingCopyId,
    );
    await store.saveDraft({
      ...draft,
      baseRevisionId: created.input.revisions[0]?.id ?? null,
      text: 'Start\nLocal\n',
      sequence: 2,
      documentVector: documentStateVector(local.value.document),
    });
    const revisionId = randomUUID();
    await store.applyRemoteChanges(
      accountId,
      workspaceId,
      [
        {
          file: {
            fileId,
            revisionId,
            path: draft.path,
            fileKind: 'note',
            deleted: false,
            digest: await contentDigest('Remote\nStart\n'),
            text: 'Remote\nStart\n',
            document: {
              kind: 'document',
              bytes: remote.value.document,
              epoch: base.epoch,
            },
          },
          purgedFileId: null,
        },
      ],
      '2',
    );
    const reopened = await store.readCachedNote(accountId, workspaceId, fileId);
    assert.equal(reopened?.stale, false);
    assert.equal(reopened?.workingCopyId, draft.workingCopyId);
    assert.equal(reopened?.acceptedRevisionId, revisionId);
    assert.equal(reopened?.text, 'Remote\nStart\nLocal\n');
  } finally {
    await store.close();
  }
});

await test('forgetting a purged file removes every local trace of it', async () => {
  const backend = createBackend('forget-purged');
  const store = await openLocalStore(origin, backend.options());
  const account = randomUUID();
  const workspace = randomUUID();
  const file = randomUUID();

  // The file exists on the device: an accepted head, a queued edit, and a
  // recovery copy parked for it. A purge must take all three.
  const draft = draftOf(account, workspace, file, 'copy-a', '# One\n');
  await store.saveDraft(draft);
  const created = await store.checkpoint(draft, null, 'text');
  await store.acknowledge(account, acceptanceOf(created, account, '1'));
  const edited = { ...draft, text: '# Two\n', sequence: 2 };
  await store.saveDraft(edited);
  const queued = await store.checkpoint(edited, null, 'text');
  assert.ok(queued !== null);
  await parkRefusedSave(store, account, queued, 'purged');

  const changes: LocalChange[] = [];
  const unsubscribe = store.subscribe((change) => changes.push(change));
  await store.forgetPurgedFiles(account, workspace, [file]);
  unsubscribe();

  assert.deepEqual(changes, [
    {
      accountId: account,
      workspaceId: workspace,
      fileId: file,
      kind: 'purge',
    },
  ]);
  assert.deepEqual(await store.listLocalFiles(account, workspace), []);
  assert.deepEqual(await store.listAcceptedFiles(account, workspace), []);
  assert.deepEqual(await store.pending(account, workspace), []);
  assert.deepEqual(await store.recover(account, workspace), []);
  assert.equal(await store.readDraft(account, workspace, 'copy-a'), null);
  await withRawDatabase(backend, async (tables) => {
    const checkpoints = await tables.checkpoints
      .where('[serverOrigin+accountId+workspaceId+fileId]')
      .equals([origin, account, workspace, file])
      .toArray();
    assert.deepEqual(checkpoints, []);
  });
  await store.close();
});

await test('a purge marker forgets the queue and recovery, not only the file row', async () => {
  const backend = createBackend('purge-marker-forget');
  const store = await openLocalStore(origin, backend.options());
  const account = randomUUID();
  const workspace = randomUUID();
  const file = randomUUID();

  const draft = draftOf(account, workspace, file, 'copy-a', 'purge me\n');
  await store.saveDraft(draft);
  const created = await store.checkpoint(draft, null, 'text');
  await store.acknowledge(account, acceptanceOf(created, account, '1'));
  // A queued edit and a parked recovery copy are still on the device when the
  // purge marker arrives. A re-send of the edit, or the recovery copy, would
  // bring the note back, so the marker must clear both.
  const edited = { ...draft, text: 'edit\n', sequence: 2 };
  await store.saveDraft(edited);
  const queued = await store.checkpoint(edited, null, 'text');
  assert.ok(queued !== null);
  await parkRefusedSave(store, account, queued, 'save_refused');

  const changes: LocalChange[] = [];
  const unsubscribe = store.subscribe((change) => changes.push(change));
  await store.applyRemoteChanges(
    account,
    workspace,
    [{ file: null, purgedFileId: file }],
    '2',
  );
  unsubscribe();

  assert.deepEqual(changes, [
    {
      accountId: account,
      workspaceId: workspace,
      fileId: file,
      kind: 'purge',
    },
  ]);
  assert.deepEqual(await store.listLocalFiles(account, workspace), []);
  assert.deepEqual(await store.pending(account, workspace), []);
  assert.deepEqual(await store.recover(account, workspace), []);
  await store.close();
});

await test('a fresh snapshot forgets a purged note but keeps unsent local work', async () => {
  const backend = createBackend('snapshot-forget');
  const store = await openLocalStore(origin, backend.options());
  const account = randomUUID();
  const workspace = randomUUID();
  const purged = randomUUID();
  const local = randomUUID();
  const kept = randomUUID();

  // One note is accepted and then purged on the server. One note is a local
  // draft this device has not sent. The snapshot below contains neither, plus
  // one note the server does hold.
  const purgedDraft = draftOf(account, workspace, purged, 'copy-p', 'gone\n');
  await store.saveDraft(purgedDraft);
  const acceptedPurged = await store.checkpoint(purgedDraft, null, 'text');
  await store.acknowledge(account, acceptanceOf(acceptedPurged, account, '1'));
  const localDraft = draftOf(account, workspace, local, 'copy-l', 'mine\n', {
    path: 'notes/mine.md',
  });
  await store.saveDraft(localDraft);
  const localEntry = await store.checkpoint(localDraft, null, 'text');
  assert.ok(localEntry !== null);

  const text = '# Kept\n';
  const digest = await contentDigest(text);
  await store.stageSnapshot(
    account,
    workspace,
    'token',
    ['rev-kept'],
    '9',
    'engine-1',
  );
  await store.storeSnapshotRevision(account, workspace, {
    token: 'token',
    revisionId: 'rev-kept',
    fileId: kept,
    path: 'notes/kept.md',
    kind: 'note',
    deleted: false,
    digest,
    text,
    document: startDocument(text),
    epoch: 1,
    serverTime: null,
  });
  await store.activateSnapshot('token');

  const files = (await store.listLocalFiles(account, workspace)).map(
    (file) => file.fileId,
  );
  assert.ok(files.includes(kept), 'the snapshot note is present');
  assert.ok(files.includes(local), 'the unsent local note is kept');
  assert.ok(!files.includes(purged), 'the purged note is forgotten');
  const stillQueued = (await store.pending(account, workspace)).some((entry) =>
    entry.input.revisions.some((revision) => revision.fileId === local),
  );
  assert.ok(stillQueued, 'the unsent local mutation is kept');
  await store.close();
});

await test('acknowledging a tombstone removes the leftover deletion draft', async () => {
  const backend = createBackend('ack-tombstone-draft');
  const store = await openLocalStore(origin, backend.options());
  const account = randomUUID();
  const workspace = randomUUID();
  const file = randomUUID();

  const draft = draftOf(account, workspace, file, 'copy-a', '# Body\n');
  await store.saveDraft(draft);
  const created = await store.checkpoint(draft, null, 'text');
  await store.acknowledge(account, acceptanceOf(created, account, '1'));
  const removal = { ...draft, deleted: true, text: '', sequence: 2 };
  await store.saveDraft(removal);
  const removed = await store.checkpoint(removal, null, 'text');
  await store.acknowledge(account, acceptanceOf(removed, account, '2'));

  // The deletion draft is redundant once the server accepts the tombstone,
  // and a leftover would shadow a later restore of the same file.
  assert.equal(await store.readDraft(account, workspace, 'copy-a'), null);
  await withRawDatabase(backend, async (tables) => {
    const drafts = await tables.drafts
      .where('[serverOrigin+accountId+workspaceId+fileId]')
      .equals([origin, account, workspace, file])
      .toArray();
    assert.deepEqual(drafts, []);
  });
  assert.deepEqual(
    (await store.listLocalFiles(account, workspace)).map(
      (file) => file.deleted,
    ),
    [true],
  );
  await store.close();
});

await test('a move survives the next save of an open working copy', async () => {
  const backend = createBackend('move-open-copy');
  const store = await openLocalStore(origin, backend.options());
  const account = randomUUID();
  const workspace = randomUUID();
  const fileId = randomUUID();
  // The person opens a note and it reaches the server, so the editor holds
  // working copy `copy-a` over the accepted head.
  const opened = draftOf(account, workspace, fileId, 'copy-a', 'text\n');
  await store.saveDraft(opened);
  const first = await store.checkpoint(opened, null, 'text');
  await store.acknowledge(account, acceptanceOf(first, account, '2'));

  const [queued] = await store.moveFiles(account, workspace, [
    { fileId, toPath: 'Work/one.md' },
  ]);
  assert.ok(queued !== undefined, 'the move queues one mutation');
  assert.equal(queued.input.revisions[0]?.path, 'Work/one.md');
  await store.acknowledge(account, acceptanceOf(queued, account, '3'));
  assert.deepEqual(
    (await store.listLocalFiles(account, workspace)).map((file) => file.path),
    ['Work/one.md'],
    'the move shows at once',
  );
  // The move gave every working copy of the file the new path, so the open
  // editor cannot write the old one back.
  assert.equal(
    (await store.readDraft(account, workspace, 'copy-a'))?.path,
    'Work/one.md',
  );

  // The person types one more character into the open editor and it becomes
  // a version. The editor writes the working copy it holds, whose path is
  // the one the move gave it.
  const held = await store.readDraft(account, workspace, 'copy-a');
  assert.ok(held !== null);
  const typed: Draft = { ...held, text: 'text edited\n', sequence: 2 };
  await store.saveDraft(typed);
  const after = await store.checkpoint(typed, null, 'text');

  assert.deepEqual(
    (await store.listLocalFiles(account, workspace)).map((file) => file.path),
    ['Work/one.md'],
    'the note stays in the folder',
  );
  assert.equal(after?.input.revisions[0]?.path, 'Work/one.md');
  assert.equal(
    (await store.readCachedNote(account, workspace, fileId))?.path,
    'Work/one.md',
  );
  await store.close();
});

await test('a move keeps text that is typed and not yet a version', async () => {
  const backend = createBackend('move-unsaved');
  const store = await openLocalStore(origin, backend.options());
  const account = randomUUID();
  const workspace = randomUUID();
  const fileId = randomUUID();
  const opened = draftOf(account, workspace, fileId, 'copy-a', 'saved\n');
  await store.saveDraft(opened);
  const first = await store.checkpoint(opened, null, 'text');
  await store.acknowledge(account, acceptanceOf(first, account, '2'));
  await store.saveDraft({ ...opened, text: 'typed\n', sequence: 2 });

  const [queued] = await store.moveFiles(account, workspace, [
    { fileId, toPath: 'Work/one.md' },
  ]);

  // The move carries what the note reads with, so nothing the person typed
  // is reverted by the move.
  assert.equal(queued?.input.revisions[0]?.path, 'Work/one.md');
  const cached = await store.readCachedNote(account, workspace, fileId);
  assert.equal(cached?.text, 'typed\n');
  assert.equal(cached?.path, 'Work/one.md');
  await store.close();
});

await test('a folder move writes every note or none of them', async () => {
  const backend = createBackend('move-folder');
  const store = await openLocalStore(origin, backend.options());
  const account = randomUUID();
  const workspace = randomUUID();
  const first = randomUUID();
  const second = randomUUID();
  for (const [index, fileId] of [first, second].entries()) {
    const draft = draftOf(
      account,
      workspace,
      fileId,
      `copy-${String(index)}`,
      `note ${String(index)}\n`,
      { path: `Inbox/note-${String(index)}.md` },
    );
    await store.saveDraft(draft);
    const queued = await store.checkpoint(draft, null, 'text');
    await store.acknowledge(
      account,
      acceptanceOf(queued, account, String(index + 2)),
    );
  }

  const moved = await store.moveFiles(account, workspace, [
    { fileId: first, toPath: 'Done/note-0.md' },
    { fileId: second, toPath: 'Done/note-1.md' },
  ]);
  assert.equal(moved.length, 2);
  assert.deepEqual(
    (await store.listLocalFiles(account, workspace)).map((file) => file.path),
    ['Done/note-0.md', 'Done/note-1.md'],
  );

  // A file this device does not know refuses the whole set, so a folder
  // rename never leaves half of its notes moved.
  await assert.rejects(
    () =>
      store.moveFiles(account, workspace, [
        { fileId: first, toPath: 'Later/note-0.md' },
        { fileId: randomUUID(), toPath: 'Later/gone.md' },
      ]),
    (error: unknown) => isLocalStorageError(error) && error.kind === 'stale',
  );
  assert.deepEqual(
    (await store.listLocalFiles(account, workspace)).map((file) => file.path),
    ['Done/note-0.md', 'Done/note-1.md'],
  );
  await store.close();
});

await test('a move to the path a note already carries writes nothing', async () => {
  const backend = createBackend('move-in-place');
  const store = await openLocalStore(origin, backend.options());
  const account = randomUUID();
  const workspace = randomUUID();
  const fileId = randomUUID();
  const draft = draftOf(account, workspace, fileId, 'copy-a', 'text\n');
  await store.saveDraft(draft);
  const queued = await store.checkpoint(draft, null, 'text');
  await store.acknowledge(account, acceptanceOf(queued, account, '2'));

  assert.deepEqual(
    await store.moveFiles(account, workspace, [
      { fileId, toPath: 'notes/one.md' },
    ]),
    [],
  );
  assert.equal((await store.pending(account, workspace)).length, 0);
  assert.equal(
    (await store.listCheckpoints(account, workspace, fileId)).length,
    1,
  );
  await store.close();
});

await test('a deletion survives the next save of an open working copy', async () => {
  const backend = createBackend('trash-open-copy');
  const store = await openLocalStore(origin, backend.options());
  const account = randomUUID();
  const workspace = randomUUID();
  const fileId = randomUUID();
  // The person opens a note and it reaches the server, so the editor holds
  // working copy `copy-a` over the accepted head.
  const opened = draftOf(account, workspace, fileId, 'copy-a', 'text\n');
  await store.saveDraft(opened);
  const first = await store.checkpoint(opened, null, 'text');
  await store.acknowledge(account, acceptanceOf(first, account, '2'));

  // The sidebar moves the note to Trash while the editor is open.
  const [queued] = await store.trashFiles(account, workspace, [fileId]);
  assert.ok(queued !== undefined, 'the deletion queues one mutation');
  const tombstone = queued.input.revisions[0];
  assert.equal(tombstone?.deleted, true);
  assert.equal(
    tombstone?.content.kind === 'markdown'
      ? tombstone.content.document.work.kind
      : null,
    'none',
    'a tombstone carries no text work',
  );

  // The deletion reached every working copy, so the editor cannot state the
  // note live again.
  assert.equal(
    (await store.readDraft(account, workspace, 'copy-a'))?.deleted,
    true,
  );
  assert.equal(
    (await store.readFileSaveSnapshot(account, workspace, fileId)).deleted,
    true,
  );

  await store.acknowledge(account, acceptanceOf(queued, account, '3'));
  assert.deepEqual(
    (await store.listLocalFiles(account, workspace)).filter(
      (file) => !file.deleted,
    ),
    [],
    'the note stays in Trash',
  );
  await store.close();
});

await test('a folder deletion writes every tombstone or none of them', async () => {
  const backend = createBackend('trash-folder');
  const store = await openLocalStore(origin, backend.options());
  const account = randomUUID();
  const workspace = randomUUID();
  const first = randomUUID();
  const second = randomUUID();
  for (const [index, fileId] of [first, second].entries()) {
    const draft = draftOf(
      account,
      workspace,
      fileId,
      `copy-${String(index)}`,
      `note ${String(index)}\n`,
      { path: `Inbox/note-${String(index)}.md` },
    );
    await store.saveDraft(draft);
    const queued = await store.checkpoint(draft, null, 'text');
    await store.acknowledge(
      account,
      acceptanceOf(queued, account, String(index + 2)),
    );
  }

  // A file this device does not know refuses the whole set, so a folder
  // deletion never leaves half of its notes behind.
  await assert.rejects(
    () => store.trashFiles(account, workspace, [first, randomUUID()]),
    (error: unknown) => isLocalStorageError(error) && error.kind === 'stale',
  );
  assert.deepEqual(
    (await store.listLocalFiles(account, workspace))
      .filter((file) => !file.deleted)
      .map((file) => file.path),
    ['Inbox/note-0.md', 'Inbox/note-1.md'],
  );

  assert.equal(
    (await store.trashFiles(account, workspace, [first, second])).length,
    2,
  );
  assert.deepEqual(
    (await store.listLocalFiles(account, workspace)).filter(
      (file) => !file.deleted,
    ),
    [],
  );
  // Deleting a note that is already in Trash writes nothing.
  assert.deepEqual(await store.trashFiles(account, workspace, [first]), []);
  await store.close();
});

await test('a note in Trash refuses a move', async () => {
  const backend = createBackend('trash-then-move');
  const store = await openLocalStore(origin, backend.options());
  const account = randomUUID();
  const workspace = randomUUID();
  const fileId = randomUUID();
  const draft = draftOf(account, workspace, fileId, 'copy-a', 'text\n');
  await store.saveDraft(draft);
  const queued = await store.checkpoint(draft, null, 'text');
  await store.acknowledge(account, acceptanceOf(queued, account, '2'));
  await store.trashFiles(account, workspace, [fileId]);

  await assert.rejects(
    () =>
      store.moveFiles(account, workspace, [{ fileId, toPath: 'Work/one.md' }]),
    (error: unknown) => isLocalStorageError(error) && error.kind === 'stale',
  );
  await store.close();
});

await test('an editor that has not learned of a deletion cannot undo it', async () => {
  const backend = createBackend('trash-late-editor');
  const store = await openLocalStore(origin, backend.options());
  const account = randomUUID();
  const workspace = randomUUID();
  const fileId = randomUUID();
  const opened = draftOf(account, workspace, fileId, 'copy-a', 'text\n');
  await store.saveDraft(opened);
  const first = await store.checkpoint(opened, null, 'text');
  await store.acknowledge(account, acceptanceOf(first, account, '2'));

  // The sidebar, another tab, or another device moves the note to Trash.
  await store.trashFiles(account, workspace, [fileId]);

  // The open editor flushes one last version before it learns. It still holds
  // the note as live, so its write would undo the deletion. The store refuses
  // the version and keeps the tombstone on the draft it writes.
  await store.saveDraft({ ...opened, text: 'late\n', sequence: 2 });
  assert.equal(
    (await store.readDraft(account, workspace, 'copy-a'))?.deleted,
    true,
    'a draft never states a trashed file live',
  );
  await assert.rejects(
    () =>
      store.checkpoint(
        { ...opened, text: 'late\n', sequence: 2 },
        null,
        'text',
      ),
    (error: unknown) => isLocalStorageError(error) && error.kind === 'stale',
  );
  assert.deepEqual(
    (await store.listLocalFiles(account, workspace)).filter(
      (file) => !file.deleted,
    ),
    [],
    'the note stays in Trash',
  );
  // Only the tombstone is on its way up, so no live revision reaches the
  // server to be refused and kept as a second note.
  const pending = await store.pending(account, workspace);
  assert.equal(pending.length, 1);
  assert.equal(pending[0]?.input.revisions[0]?.deleted, true);
  await store.close();
});

await test('a note whose document this device lacks does not reach Trash', async () => {
  const backend = createBackend('trash-without-body');
  const store = await openLocalStore(origin, backend.options());
  const account = randomUUID();
  const workspace = randomUUID();
  const fileId = randomUUID();
  // The ordered feed can name a file without carrying its body, so a second
  // device holds the note in its tree with no content row behind it.
  await store.applyRemoteChanges(
    account,
    workspace,
    [
      {
        file: {
          fileId,
          revisionId: 'server-1',
          path: 'notes/one.md',
          fileKind: 'note',
          document: null,
          deleted: false,
          digest: 'digest-not-stored',
          text: null,
        },
        purgedFileId: null,
      },
    ],
    '2',
  );
  assert.equal(
    (await store.listLocalFiles(account, workspace)).length,
    1,
    'the note is in the tree',
  );
  assert.equal(
    await store.hasContent(account, workspace, 'digest-not-stored'),
    false,
  );

  // A deletion states the complete state that this device had seen, and a
  // device without the document of the note has seen none of its text. The
  // server refuses such a deletion (record 0083), so the store refuses it
  // first and the note stays until its document arrives (record 0088).
  await assert.rejects(
    () => store.trashFiles(account, workspace, [fileId]),
    (error: unknown) => isLocalStorageError(error) && error.kind === 'stale',
  );
  assert.deepEqual(
    (await store.listLocalFiles(account, workspace)).map((file) => file.path),
    ['notes/one.md'],
  );
  assert.deepEqual(await store.pending(account, workspace), []);
  await store.close();
});

await test('a move refuses a note whose body this device lacks', async () => {
  const backend = createBackend('move-without-body');
  const store = await openLocalStore(origin, backend.options());
  const account = randomUUID();
  const workspace = randomUUID();
  const fileId = randomUUID();
  await store.applyRemoteChanges(
    account,
    workspace,
    [
      {
        file: {
          fileId,
          revisionId: 'server-1',
          path: 'notes/one.md',
          fileKind: 'note',
          document: null,
          deleted: false,
          digest: 'digest-not-stored',
          text: null,
        },
        purgedFileId: null,
      },
    ],
    '2',
  );

  // A move keeps the text, so it cannot run without the body. Guessing it
  // would write the wrong content as a version.
  await assert.rejects(
    () =>
      store.moveFiles(account, workspace, [{ fileId, toPath: 'Work/one.md' }]),
    (error: unknown) => isLocalStorageError(error) && error.kind === 'stale',
  );
  assert.deepEqual(
    (await store.listLocalFiles(account, workspace)).map((file) => file.path),
    ['notes/one.md'],
  );
  await store.close();
});

await test('a note read from the server becomes one this device can act on', async () => {
  const backend = createBackend('cache-server-note');
  const store = await openLocalStore(origin, backend.options());
  const account = randomUUID();
  const workspace = randomUUID();
  const fileId = randomUUID();
  const text = '# Read over HTTP\n';
  const digest = await contentDigest(text);

  // The screen reached the note before the ordered feed reached the store.
  await store.cacheServerNote(account, workspace, {
    fileId,
    path: 'notes/one.md',
    kind: 'note',
    revisionId: 'server-head',
    digest,
    text,
    document: startDocument(text),
    epoch: 1,
  });

  const cached = await store.readCachedNote(account, workspace, fileId);
  assert.equal(cached?.text, text);
  assert.equal(cached?.baseRevisionId, 'server-head');
  // The action now names the head the server has, not a create precondition.
  const [queued] = await store.trashFiles(account, workspace, [fileId]);
  assert.equal(queued?.input.expectedHeads[fileId], 'server-head');
  assert.equal(queued?.input.revisions[0]?.deleted, true);
  assert.equal(queued?.input.revisions[0]?.parents[0], 'server-head');
  // The cursor belongs to the ordered feed and this read never moves it.
  assert.equal(await store.readCursor(account, workspace), null);
  await store.close();
});

await test('a read of the server never writes over what this device holds', async () => {
  const backend = createBackend('cache-server-note-keeps-local');
  const store = await openLocalStore(origin, backend.options());
  const account = randomUUID();
  const workspace = randomUUID();
  const fileId = randomUUID();
  const draft = draftOf(account, workspace, fileId, 'copy-a', 'mine\n');
  await store.saveDraft(draft);
  await store.checkpoint(draft, null, 'text');

  await store.cacheServerNote(account, workspace, {
    fileId,
    path: 'somewhere/else.md',
    kind: 'note',
    revisionId: 'server-head',
    digest: await contentDigest('theirs\n'),
    text: 'theirs\n',
  });

  const cached = await store.readCachedNote(account, workspace, fileId);
  assert.equal(cached?.text, 'mine\n', 'local work stays');
  assert.equal(cached?.path, 'notes/one.md');
  await store.close();
});

/** A store of release 0.4 with one queued save over a server head. */
async function release04Store(
  prefix: string,
  texts: {
    readonly base: string;
    readonly local: string;
    readonly deleted?: boolean;
    readonly state?: 'pending' | 'sending';
    readonly digest?: string | null;
  },
): Promise<{
  readonly backend: Backend;
  readonly account: string;
  readonly workspace: string;
  readonly fileId: string;
  readonly mutationId: string;
  readonly revisionId: string;
}> {
  const backend = createBackend(prefix);
  await (await openLocalStore(origin, backend.options())).close();
  const account = randomUUID();
  const workspace = randomUUID();
  const fileId = randomUUID();
  const mutationId = randomUUID();
  const revisionId = randomUUID();
  const baseDigest = await contentDigest(texts.base);
  await withRawDatabase(backend, async (tables) => {
    await tables.contents.put({
      serverOrigin: origin,
      accountId: account,
      workspaceId: workspace,
      digest: baseDigest,
      text: texts.base,
      bytes: null,
      size: texts.base.length,
    });
    // The row of release 0.4 names no accepted path, and the upgrade gives
    // it one (record 0184).
    await tables.acceptedFiles.db
      .table<Record<string, unknown>, unknown>('acceptedFiles')
      .put({
        serverOrigin: origin,
        accountId: account,
        workspaceId: workspace,
        fileId,
        kind: 'note',
        path: 'notes/one.md',
        deleted: false,
        acceptedHeadRevisionId: 'server-head',
        acceptedHeadDigest: baseDigest,
        localHeadRevisionId: 'server-head',
        updatedAt: '2026-09-06T10:00:00.000Z',
      });
    await tables.cursors.put({
      serverOrigin: origin,
      accountId: account,
      workspaceId: workspace,
      cursor: '41',
      updatedAt: '2026-09-06T10:00:00.000Z',
    });
  });
  const { db, tables } = createDatabase(backend.name, {
    indexedDB: backend.factory,
    IDBKeyRange: FakeKeyRange,
  });
  await db.open();
  try {
    await storeRelease04Save(
      { db, tables },
      {
        serverOrigin: origin,
        accountId: account,
        workspaceId: workspace,
        fileId,
        mutationId,
        revisionId,
        parentId: 'server-head',
        expectedHead: 'server-head',
        path: 'notes/one.md',
        text: texts.local,
        sequence: 1,
        state: texts.state ?? 'pending',
        digest: texts.digest ?? null,
        deleted: texts.deleted ?? false,
      },
    );
    await markRelease04({ db, tables });
  } finally {
    db.close();
  }
  return { backend, account, workspace, fileId, mutationId, revisionId };
}

/** Writes the document that a snapshot of the server brings. */
async function snapshotBrings(
  backend: Backend,
  key: { account: string; workspace: string; fileId: string },
  serverText: string,
): Promise<void> {
  await withRawDatabase(backend, async (tables) => {
    const bytes = startDocument(serverText);
    await tables.documents.put({
      serverOrigin: origin,
      accountId: key.account,
      workspaceId: key.workspace,
      fileId: key.fileId,
      bytes,
      epoch: 1,
      appliedVector: documentStateVector(bytes),
    });
    await tables.cursors.put({
      serverOrigin: origin,
      accountId: key.account,
      workspaceId: key.workspace,
      cursor: '42',
      updatedAt: '2026-09-06T10:00:00.000Z',
    });
  });
}

await test('a store of release 0.4 opens and keeps its work for placement', async () => {
  // Release 0.5.0 refused this store with "no migration step leads away from
  // schema version 4" (record 0088).
  const legacy = await release04Store('release-0-4-opens', {
    base: 'alpha\nbeta\ngamma\n',
    local: 'alpha\nbeta, written offline\ngamma\n',
  });
  const store = await openLocalStore(origin, legacy.backend.options());
  try {
    const { account, workspace } = legacy;
    assert.deepEqual(await store.pending(account, workspace), []);
    assert.deepEqual(await store.legacySaves(account, workspace), [
      { mutationId: legacy.mutationId, state: 'pending', digest: null },
    ]);
    // The next pull is a full snapshot, which carries every document.
    assert.equal(await store.readCursor(account, workspace), null);
    assert.deepEqual(await store.queuedWorkspaces(account), [workspace]);
    // Nothing waits for a document before the snapshot runs.
    assert.deepEqual(await store.placeLegacyWork(account, workspace), {
      waiting: 2,
    });
  } finally {
    await store.close();
  }
  await withRawDatabase(legacy.backend, async (tables) => {
    const base = await tables.legacyBases.get([
      origin,
      legacy.account,
      legacy.workspace,
      'server-head',
    ]);
    assert.equal(base?.text, 'alpha\nbeta\ngamma\n');
  });
});

await test('placement joins earlier work with the document of the server', async () => {
  const legacy = await release04Store('release-0-4-joins', {
    base: 'alpha\nbeta\ngamma\ndelta\n',
    local: 'alpha, written offline\nbeta\ngamma\ndelta\n',
  });
  const { account, workspace, fileId } = legacy;
  await (await openLocalStore(origin, legacy.backend.options())).close();
  // Another device changed a line apart from it while this device waited.
  await snapshotBrings(
    legacy.backend,
    legacy,
    'alpha\nbeta\ngamma\ndelta, written elsewhere\n',
  );
  const store = await openLocalStore(origin, legacy.backend.options());
  try {
    assert.deepEqual(await store.placeLegacyWork(account, workspace), {
      waiting: 0,
    });
    const joined =
      'alpha, written offline\nbeta\ngamma\ndelta, written elsewhere\n';
    const [entry] = await store.pending(account, workspace);
    assert.equal(entry?.input.mutationId, legacy.mutationId);
    assert.equal(entry?.state, 'pending');
    const content = entry?.input.revisions[0]?.content;
    assert.equal(content?.kind, 'markdown');
    assert.equal(
      content?.kind === 'markdown' ? content.document.work.kind : null,
      'update',
    );
    const document = await store.readNoteDocument(account, workspace, fileId);
    assert.equal(readDocumentText(document?.bytes ?? new Uint8Array()), joined);
    const cached = await store.readCachedNote(account, workspace, fileId);
    assert.equal(cached?.text, joined);
    assert.deepEqual(await store.legacySaves(account, workspace), []);
    assert.deepEqual(await store.recover(account, workspace), []);
  } finally {
    await store.close();
  }
});

await test('earlier work that cannot be placed goes to Needs attention once', async () => {
  const legacy = await release04Store('release-0-4-keeps', {
    base: 'alpha\nbeta\ngamma\n',
    local: 'alpha\nbeta, written offline\ngamma\n',
  });
  const { account, workspace, fileId } = legacy;
  await (await openLocalStore(origin, legacy.backend.options())).close();
  // Another device changed the same line, so the texts cannot say which wins.
  await snapshotBrings(
    legacy.backend,
    legacy,
    'alpha\nbeta, written elsewhere\ngamma\n',
  );
  const store = await openLocalStore(origin, legacy.backend.options());
  try {
    assert.deepEqual(await store.placeLegacyWork(account, workspace), {
      waiting: 0,
    });
    const kept = await store.recover(account, workspace);
    assert.equal(kept.length, 1);
    assert.equal(kept[0]?.text, 'alpha\nbeta, written offline\ngamma\n');
    assert.equal(kept[0]?.code, 'unplaced_work');
    assert.deepEqual(await store.pending(account, workspace), []);
    // The note reads the text of the server, which no work of this device
    // replaced.
    const document = await store.readNoteDocument(account, workspace, fileId);
    assert.equal(
      readDocumentText(document?.bytes ?? new Uint8Array()),
      'alpha\nbeta, written elsewhere\ngamma\n',
    );
    // The note offers Review of the kept text, so one action reaches it
    // (record 0087).
    const [offered] = await store.listReviews(account, workspace, fileId);
    assert.deepEqual(offered?.cause, {
      kind: 'recovery',
      recoveryId: kept[0]?.recoveryId,
    });
    assert.equal(offered?.text, 'alpha\nbeta, written offline\ngamma\n');
    assert.deepEqual(await store.placeLegacyWork(account, workspace), {
      waiting: 0,
    });
    assert.equal((await store.recover(account, workspace)).length, 1);
    assert.equal(
      (await store.listReviews(account, workspace, fileId)).length,
      1,
      'a second placement run keeps one Review',
    );
    // A kept text that the person removes takes its Review with it.
    await store.removeRecovery(account, workspace, kept[0]?.recoveryId ?? '');
    assert.deepEqual(await store.listReviews(account, workspace, fileId), []);
  } finally {
    await store.close();
  }
});

await test('a note of the server takes no save before its document is here', async () => {
  const backend = createBackend('save-needs-document');
  const store = await openLocalStore(origin, backend.options());
  const account = randomUUID();
  const workspace = randomUUID();
  const fileId = randomUUID();
  try {
    await store.cacheServerNote(account, workspace, {
      fileId,
      path: 'notes/one.md',
      kind: 'note',
      revisionId: 'server-head',
      digest: await contentDigest('theirs\n'),
      text: 'theirs\n',
    });
    const draft = draftOf(account, workspace, fileId, 'copy-a', 'mine\n', {
      baseRevisionId: 'server-head',
    });
    await store.saveDraft(draft);
    // A document started here would hold the text twice once it joins the
    // document of the server (record 0084). Nothing is written.
    await assert.rejects(
      store.checkpoint(draft, null, 'text'),
      (error: unknown) =>
        error instanceof LocalStorageError && error.kind === 'stale',
    );
    await assert.rejects(
      store.trashFiles(account, workspace, [fileId]),
      (error: unknown) =>
        error instanceof LocalStorageError && error.kind === 'stale',
    );
    assert.deepEqual(await store.pending(account, workspace), []);
    // The server read brings the document, and the save then works on it.
    await store.cacheServerNote(account, workspace, {
      fileId,
      path: 'notes/one.md',
      kind: 'note',
      revisionId: 'server-head',
      digest: await contentDigest('theirs\n'),
      text: 'theirs\n',
      document: startDocument('theirs\n'),
      epoch: 1,
    });
    assert.ok((await store.checkpoint(draft, null, 'text')) !== null);
  } finally {
    await store.close();
  }
});

await test('sign-out leaves no document of a note on the device', async () => {
  const backend = createBackend('sign-out-documents');
  const store = await openLocalStore(origin, backend.options());
  const account = randomUUID();
  const workspace = randomUUID();
  const fileId = randomUUID();
  try {
    const draft = draftOf(account, workspace, fileId, 'copy-a', 'private\n');
    await store.saveDraft(draft);
    await store.checkpoint(draft, null, 'text');
    assert.ok(
      (await store.readNoteDocument(account, workspace, fileId)) !== null,
    );
    await store.clearPrivateData(account);
    // The document holds the text of the note, so it leaves with the rest.
    assert.equal(
      await store.readNoteDocument(account, workspace, fileId),
      null,
    );
  } finally {
    await store.close();
  }
});

await test('a sign-in deletes the idle data of every other account', async () => {
  // Record 0113. A shared device keeps no private data of an absent account,
  // except the partitions that hold work, which wait for their account.
  const backend = createBackend('idle-accounts');
  const store = await openLocalStore(origin, backend.options());
  const elsewhere = await openLocalStore(
    'https://other.example.test',
    backend.options({ id: createIds('elsewhere') }),
  );
  const signedIn = randomUUID();
  const absent = randomUUID();
  const withRecovery = randomUUID();
  const withTyping = randomUUID();
  const settingsOnly = randomUUID();
  const idle = randomUUID();
  const queued = randomUUID();
  const recovered = randomUUID();
  const typed = randomUUID();
  const own = randomUUID();
  const idleFile = randomUUID();
  const typedFile = randomUUID();
  const resets: LocalChange[] = [];
  const unsubscribe = store.subscribe((change) => {
    if (change.kind === 'reset') resets.push(change);
  });
  try {
    // A saved note that reached the server holds no work.
    const saved = draftOf(absent, idle, idleFile, 'copy-idle', 'saved\n');
    await store.saveDraft(saved);
    await store.acknowledge(
      absent,
      acceptanceOf(await store.checkpoint(saved, null, 'text'), absent, '1'),
    );
    await store.setAttachmentPinned(absent, idle, 'b'.repeat(64), true);
    // A save that waits for the server is work.
    const waiting = draftOf(absent, queued, randomUUID(), 'copy-q', 'queued\n');
    await store.saveDraft(waiting);
    await store.checkpoint(waiting, null, 'text');
    // Kept text of the recovery area is work.
    await store.addRecovery(withRecovery, recovered, {
      fileId: randomUUID(),
      path: 'notes/kept.md',
      text: 'kept\n',
      reason: 'save_refused',
    });
    // Text that was typed after the last version is work.
    const typing = draftOf(withTyping, typed, typedFile, 'copy-t', 'saved\n');
    await store.saveDraft(typing);
    await store.acknowledge(
      withTyping,
      acceptanceOf(
        await store.checkpoint(typing, null, 'text'),
        withTyping,
        '1',
      ),
    );
    await store.saveDraft({ ...typing, text: 'saved\ntyped\n', sequence: 2 });
    // An account that signed out offline keeps its marker and nothing else.
    await store.setSignOutMarker(settingsOnly);
    await withRawDatabase(backend, async (tables) => {
      await tables.preferences.put({
        serverOrigin: origin,
        accountId: settingsOnly,
        workspaceId: '',
        name: 'theme',
        value: 'dark',
      });
    });
    // The data of the signed-in account and of another installation stay.
    const mine = draftOf(signedIn, own, randomUUID(), 'copy-own', 'mine\n');
    await store.saveDraft(mine);
    await store.acknowledge(
      signedIn,
      acceptanceOf(await store.checkpoint(mine, null, 'text'), signedIn, '1'),
    );
    const theirs = draftOf(absent, idle, idleFile, 'copy-else', 'other\n');
    await elsewhere.saveDraft(theirs);
    await elsewhere.acknowledge(
      absent,
      acceptanceOf(
        await elsewhere.checkpoint(theirs, null, 'text'),
        absent,
        '1',
      ),
    );

    const kept = await store.clearIdleAccounts(signedIn);

    assert.deepEqual(
      [...kept].sort(),
      [absent, withRecovery, withTyping].sort(),
    );
    // The idle partition is gone, with its text and its document.
    assert.deepEqual(await store.listLocalFiles(absent, idle), []);
    assert.equal(await store.readDraft(absent, idle, 'copy-idle'), null);
    assert.equal(await store.readNoteDocument(absent, idle, idleFile), null);
    assert.equal(
      await store.isAttachmentPinned(absent, idle, 'b'.repeat(64)),
      false,
    );
    // The store of this tab marks the changes it announces (record 0175).
    assert.deepEqual(resets, [
      {
        accountId: absent,
        workspaceId: idle,
        fileId: null,
        kind: 'reset',
      },
    ]);
    // Every partition with work stays as it was.
    assert.equal((await store.pending(absent, queued)).length, 1);
    assert.equal((await store.recover(withRecovery, recovered)).length, 1);
    assert.equal(
      (await store.readDraft(withTyping, typed, 'copy-t'))?.text,
      'saved\ntyped\n',
    );
    assert.ok(
      (await store.readNoteDocument(withTyping, typed, typedFile)) !== null,
    );
    // The settings of an account with no work go, and its marker stays, so
    // the next start of that account still revokes the old session first.
    assert.equal(await store.hasSignOutMarker(settingsOnly), true);
    await withRawDatabase(backend, async (tables) => {
      assert.equal(
        await tables.preferences.get([origin, settingsOnly, '', 'theme']),
        undefined,
      );
    });
    // Nothing of the signed-in account or of another installation moved.
    assert.equal((await store.listLocalFiles(signedIn, own)).length, 1);
    assert.equal((await elsewhere.listLocalFiles(absent, idle)).length, 1);
    // A second sign-in finds nothing more to delete.
    assert.deepEqual(
      [...(await store.clearIdleAccounts(signedIn))].sort(),
      [absent, withRecovery, withTyping].sort(),
    );
    assert.equal(resets.length, 1);
  } finally {
    unsubscribe();
    await elsewhere.close();
    await store.close();
  }
});

await test('a store of release 0.5.0 keeps its drafts and reads a snapshot again', async () => {
  // Only the step from release 0.4 marks drafts. A draft of 0.5 holds work
  // that its document already holds, and a three-way join would refuse it.
  const backend = createBackend('release-0-5-0');
  const store = await openLocalStore(origin, backend.options());
  const account = randomUUID();
  const workspace = randomUUID();
  const fileId = randomUUID();
  const draft = draftOf(account, workspace, fileId, 'copy-a', 'saved\n');
  await store.saveDraft(draft);
  await store.checkpoint(draft, null, 'text');
  await store.saveDraft({ ...draft, text: 'saved\ntyped\n', sequence: 2 });
  // The editor writes each keystroke into the document at once, so the
  // document can hold more than the last draft write.
  const held = await store.readNoteDocument(account, workspace, fileId);
  assert.ok(held !== null);
  const ahead = replaceDocumentText(held.bytes, 'saved\ntyped\nmore\n');
  assert.ok(ahead.ok);
  await store.mergeNoteWork(
    account,
    workspace,
    fileId,
    1,
    encodeDocumentDelta(ahead.value.document, documentStateVector(held.bytes)),
  );
  await store.close();
  await withRawDatabase(backend, async (tables) => {
    await tables.cursors.put({
      serverOrigin: origin,
      accountId: account,
      workspaceId: workspace,
      cursor: '9',
      updatedAt: '2026-09-06T10:00:00.000Z',
    });
    const meta = await storedMeta(tables);
    await tables.meta.put({ ...meta, schemaVersion: 5 });
  });
  const reopened = await openLocalStore(origin, backend.options());
  try {
    assert.deepEqual(await reopened.legacySaves(account, workspace), []);
    assert.deepEqual(await reopened.placeLegacyWork(account, workspace), {
      waiting: 0,
    });
    const cached = await reopened.readCachedNote(account, workspace, fileId);
    assert.equal(cached?.text, 'saved\ntyped\n');
    assert.equal((await reopened.pending(account, workspace)).length, 1);
    assert.deepEqual(await reopened.recover(account, workspace), []);
    // The feed of 0.5.0 could keep a note empty, so the next pull reads a
    // snapshot, which carries the whole document of every note.
    assert.equal(await reopened.readCursor(account, workspace), null);
  } finally {
    await reopened.close();
  }
});

await test('a batch that release 0.4 sent settles every save it covered', async () => {
  // Release 0.4 sent a run of unsent saves as one request under the first
  // identity and marked only that one as sent. The receipt names every
  // revision, so no covered save goes out a second time.
  const legacy = await release04Store('release-0-4-batch', {
    base: 'one\n',
    local: 'one\ntwo\n',
    state: 'sending',
    digest: 'b'.repeat(64),
  });
  const { account, workspace, fileId } = legacy;
  const second = { mutationId: randomUUID(), revisionId: randomUUID() };
  const raw = createDatabase(legacy.backend.name, {
    indexedDB: legacy.backend.factory,
    IDBKeyRange: FakeKeyRange,
  });
  await raw.db.open();
  try {
    await storeRelease04Save(raw, {
      serverOrigin: origin,
      accountId: account,
      workspaceId: workspace,
      fileId,
      mutationId: second.mutationId,
      revisionId: second.revisionId,
      parentId: legacy.revisionId,
      expectedHead: 'server-head',
      path: 'notes/one.md',
      text: 'one\ntwo\nthree\n',
      sequence: 2,
      state: 'pending',
      digest: null,
    });
    await markRelease04(raw);
  } finally {
    raw.db.close();
  }
  const store = await openLocalStore(origin, legacy.backend.options());
  try {
    assert.equal((await store.legacySaves(account, workspace)).length, 2);
    await store.settleLegacySave(account, legacy.mutationId, {
      kind: 'accepted',
      result: {
        mutationId: legacy.mutationId,
        revisionIds: [legacy.revisionId, second.revisionId],
        revisions: [],
        cursor: '12',
        superseded: [],
      },
    });
    assert.deepEqual(await store.legacySaves(account, workspace), []);
    const kept = await store.listCheckpoints(account, workspace, fileId);
    assert.deepEqual(
      kept.map((checkpoint) => checkpoint.accepted),
      [true, true],
    );
  } finally {
    await store.close();
  }
});

await test('a deletion of release 0.4 over text it never saw leaves the note', async () => {
  // The document holds work that 0.4 never saw, and a deletion must not hide
  // it (record 0083). The note stays and nothing is sent.
  const legacy = await release04Store('release-0-4-deletion', {
    base: 'alpha\n',
    local: '',
    deleted: true,
  });
  const { account, workspace } = legacy;
  await (await openLocalStore(origin, legacy.backend.options())).close();
  await snapshotBrings(legacy.backend, legacy, 'alpha\nwritten elsewhere\n');
  const store = await openLocalStore(origin, legacy.backend.options());
  try {
    assert.deepEqual(await store.placeLegacyWork(account, workspace), {
      waiting: 0,
    });
    assert.deepEqual(await store.pending(account, workspace), []);
    assert.deepEqual(await store.legacySaves(account, workspace), []);
    assert.deepEqual(await store.recover(account, workspace), []);
  } finally {
    await store.close();
  }
});

await test('a snapshot keeps the instant each note was saved', async () => {
  // A snapshot used to write every note at the instant it arrived, so every
  // note read "just now" on a device that had just downloaded the workspace.
  const backend = createBackend('snapshot-saved-instant');
  const store = await openLocalStore(origin, backend.options());
  const account = randomUUID();
  const workspace = randomUUID();
  const file = randomUUID();
  const text = '# Written last week\n';
  try {
    await store.stageSnapshot(
      account,
      workspace,
      'token-saved',
      ['rev-1'],
      '7',
      'engine-1',
    );
    await store.storeSnapshotRevision(account, workspace, {
      token: 'token-saved',
      revisionId: 'rev-1',
      fileId: file,
      path: 'notes/last-week.md',
      kind: 'note',
      deleted: false,
      digest: await contentDigest(text),
      text,
      document: startDocument(text),
      epoch: 1,
      serverTime: '2026-09-16T08:30:00.000Z',
    });
    await store.activateSnapshot('token-saved');
    const [listed] = await store.listLocalFiles(account, workspace);
    assert.equal(listed?.updatedAt, '2026-09-16T08:30:00.000Z');
  } finally {
    await store.close();
  }
});

/** The same acceptance, with every note revision marked as merged. */
function mergedAcceptanceOf(
  entry: QueueEntry | null,
  accountId: string,
  cursor: string,
): AcceptedChangeset {
  const accepted = acceptanceOf(entry, accountId, cursor);
  return {
    ...accepted,
    revisions: accepted.revisions.map((revision) => ({
      ...revision,
      merged: revision.epoch !== null,
    })),
  };
}

await test('a merged save keeps its own checkpoint for Review', async () => {
  const backend = createBackend('review-merge');
  const store = await openLocalStore(origin, backend.options());
  const account = randomUUID();
  const workspace = randomUUID();
  const file = randomUUID();
  try {
    const first = draftOf(account, workspace, file, 'copy-a', 'one\n');
    await store.saveDraft(first);
    const created = await store.checkpoint(first, null, 'text');
    // A save that saw everything is not a merge, so nothing waits.
    await store.acknowledge(account, acceptanceOf(created, account, '1'));
    assert.deepEqual(await store.listReviews(account, workspace, file), []);

    const second = { ...first, text: 'one\ntwo\n', sequence: 2 };
    await store.saveDraft(second);
    const merging = await store.checkpoint(second, null, 'text');
    const changes: LocalChange[] = [];
    const unsubscribe = store.subscribe((change) => changes.push(change));
    await store.acknowledge(account, mergedAcceptanceOf(merging, account, '2'));
    unsubscribe();
    assert.ok(
      changes.some((change) => change.kind === 'review'),
      'the answer announces the Review',
    );

    // Later work of this device never becomes the base: not a draft, and not
    // a later save that saw everything.
    const third = { ...first, text: 'one\ntwo\nthree\n', sequence: 3 };
    await store.saveDraft(third);
    const later = await store.checkpoint(third, null, 'text');
    await store.saveDraft({ ...third, text: 'typing\n', sequence: 4 });
    await store.acknowledge(account, acceptanceOf(later, account, '3'));

    const reviews = await store.listReviews(account, workspace, file);
    assert.equal(reviews.length, 1);
    assert.deepEqual(reviews[0]?.cause, {
      kind: 'merge',
      revisionId: merging?.input.revisions[0]?.id,
    });
    assert.equal(reviews[0]?.text, 'one\ntwo\n');
  } finally {
    await store.close();
  }
});

await test('a canonical merged receipt settles only its matching readable draft', async () => {
  const backend = createBackend('canonical-draft');
  const store = await openLocalStore(origin, backend.options());
  const account = randomUUID();
  const workspace = randomUUID();
  const file = randomUUID();
  try {
    const submitted = draftOf(
      account,
      workspace,
      file,
      'copy-b',
      'Submitted B.\n',
    );
    const entry = await store.checkpoint(submitted, null, 'text');
    assert.ok(entry);
    const revision = entry.input.revisions[0]?.id;
    assert.ok(revision);
    const original = await store.readNoteDocument(account, workspace, file);
    assert.ok(original);
    const canonicalText = 'Submitted B.\nAccepted A.\n';
    const canonical = replaceDocumentText(original.bytes, canonicalText);
    assert.ok(canonical.ok);
    const digest = await contentDigest(canonicalText);
    const receipt = mergedAcceptanceOf(entry, account, '1');
    await store.acknowledge(account, {
      ...receipt,
      revisions: receipt.revisions.map((item) => ({
        ...item,
        digest,
        size: new TextEncoder().encode(canonicalText).length,
        acceptedState: canonical.value.document,
      })),
    });
    await store.applyRemoteChanges(
      account,
      workspace,
      [
        {
          file: {
            fileId: file,
            revisionId: revision,
            path: submitted.path,
            fileKind: 'note',
            document: {
              kind: 'document',
              bytes: canonical.value.document,
              epoch: 1,
            },
            deleted: false,
            digest,
            text: canonicalText,
          },
          purgedFileId: null,
        },
      ],
      '2',
    );
    const draft = {
      ...submitted,
      baseRevisionId: revision,
      text: canonicalText,
      sequence: 2,
    };
    await store.saveDraft(draft);
    await withRawDatabase(backend, async (tables) => {
      const row: unknown = await tables.drafts.get([
        origin,
        account,
        workspace,
        draft.workingCopyId,
      ]);
      assert.ok(typeof row === 'object' && row !== null);
      assert.equal(Reflect.get(row, 'lastCheckpointId'), null);
    });
    assert.equal(
      (await store.readFileSaveSnapshot(account, workspace, file))
        .hasUncheckpointedDraft,
      false,
    );
    assert.equal(await store.checkpoint(draft, null, 'text'), null);
    await withRawDatabase(backend, async (tables) => {
      const row: unknown = await tables.drafts.get([
        origin,
        account,
        workspace,
        draft.workingCopyId,
      ]);
      assert.ok(typeof row === 'object' && row !== null);
      assert.equal(Reflect.get(row, 'lastCheckpointId'), revision);
    });
    assert.equal(
      (await store.readFileSaveSnapshot(account, workspace, file))
        .hasUncheckpointedDraft,
      false,
    );
    assert.equal(
      await store.readRevisionText(account, workspace, revision),
      submitted.text,
    );
    assert.equal(
      (await store.listReviews(account, workspace, file))[0]?.text,
      submitted.text,
    );
    // A receipt alone cannot prove unreadable content. Keep pending until
    // the canonical accepted body is available for comparison again.
    await withRawDatabase(backend, async (tables) => {
      await tables.contents.delete([origin, account, workspace, digest]);
    });
    assert.equal(
      (await store.readFileSaveSnapshot(account, workspace, file))
        .hasUncheckpointedDraft,
      true,
    );
    await withRawDatabase(backend, async (tables) => {
      await tables.contents.put({
        serverOrigin: origin,
        accountId: account,
        workspaceId: workspace,
        digest,
        text: canonicalText,
        bytes: null,
        size: new TextEncoder().encode(canonicalText).length,
      });
    });
    assert.equal(
      (await store.readFileSaveSnapshot(account, workspace, file))
        .hasUncheckpointedDraft,
      false,
    );
    await store.saveDraft({
      ...draft,
      text: canonicalText + 'New local text.\n',
      sequence: 3,
    });
    assert.equal(
      (await store.readFileSaveSnapshot(account, workspace, file))
        .hasUncheckpointedDraft,
      true,
    );
    await store.saveDraft({ ...draft, path: 'Renamed.md', sequence: 4 });
    assert.equal(
      (await store.readFileSaveSnapshot(account, workspace, file))
        .hasUncheckpointedDraft,
      true,
    );
    await store.dropDraft(account, workspace, draft.workingCopyId);
    await store.saveDraft({
      ...draft,
      workingCopyId: 'unknown-base',
      baseRevisionId: null,
      sequence: 5,
    });
    assert.equal(
      (await store.readFileSaveSnapshot(account, workspace, file))
        .hasUncheckpointedDraft,
      true,
    );
    assert.deepEqual(await store.pending(account, workspace), []);
  } finally {
    await store.close();
  }
});

await test('one commit makes one Review and a later merge makes another', async () => {
  const backend = createBackend('review-batch');
  const store = await openLocalStore(origin, backend.options());
  const account = randomUUID();
  const workspace = randomUUID();
  const file = randomUUID();
  try {
    const draft = draftOf(account, workspace, file, 'copy-a', 'a\n');
    await store.saveDraft(draft);
    const firstSave = await store.checkpoint(draft, null, 'text');
    const next = { ...draft, text: 'a\nb\n', sequence: 2 };
    await store.saveDraft(next);
    const secondSave = await store.checkpoint(next, null, 'text');
    // One sent batch is one commit, and every answer of it shares the cursor.
    // The Review compares the last text that the batch sent.
    await store.acknowledge(
      account,
      mergedAcceptanceOf(firstSave, account, '5'),
    );
    await store.acknowledge(
      account,
      mergedAcceptanceOf(secondSave, account, '5'),
    );
    const batch = await store.listReviews(account, workspace, file);
    assert.equal(batch.length, 1);
    assert.equal(batch[0]?.text, 'a\nb\n');

    const last = { ...draft, text: 'a\nb\nc\n', sequence: 3 };
    await store.saveDraft(last);
    const thirdSave = await store.checkpoint(last, null, 'text');
    await store.acknowledge(
      account,
      mergedAcceptanceOf(thirdSave, account, '6'),
    );
    const both = await store.listReviews(account, workspace, file);
    assert.deepEqual(
      both.map((review) => review.text),
      ['a\nb\n', 'a\nb\nc\n'],
      'the Reviews read oldest first',
    );

    // Clearing one Review leaves the other, and clearing it again does
    // nothing.
    const changes: LocalChange[] = [];
    const unsubscribe = store.subscribe((change) => changes.push(change));
    await store.clearReview(account, workspace, both[0]?.reviewId ?? '');
    await store.clearReview(account, workspace, both[0]?.reviewId ?? '');
    unsubscribe();
    assert.deepEqual(changes, [
      {
        accountId: account,
        workspaceId: workspace,
        fileId: file,
        kind: 'review',
      },
    ]);
    const left = await store.listReviews(account, workspace, file);
    assert.deepEqual(
      left.map((review) => review.reviewId),
      [both[1]?.reviewId],
    );
    // The checkpoint that the cleared Review named stays in local history.
    assert.equal(
      (await store.listCheckpoints(account, workspace, file)).length,
      3,
    );

    // A later merge offers Review again.
    await store.clearReview(account, workspace, both[1]?.reviewId ?? '');
    const again = { ...draft, text: 'a\nb\nc\nd\n', sequence: 4 };
    await store.saveDraft(again);
    const fourthSave = await store.checkpoint(again, null, 'text');
    await store.acknowledge(
      account,
      mergedAcceptanceOf(fourthSave, account, '7'),
    );
    const offered = await store.listReviews(account, workspace, file);
    assert.deepEqual(
      offered.map((review) => review.text),
      ['a\nb\nc\nd\n'],
    );
  } finally {
    await store.close();
  }
});

await test('a purge and a reset take the Reviews of their notes', async () => {
  const backend = createBackend('review-forget');
  const store = await openLocalStore(origin, backend.options());
  const account = randomUUID();
  const workspace = randomUUID();
  const purged = randomUUID();
  const other = randomUUID();
  try {
    for (const file of [purged, other]) {
      const draft = draftOf(account, workspace, file, `copy-${file}`, 'x\n');
      await store.saveDraft(draft);
      const entry = await store.checkpoint(draft, null, 'text');
      await store.acknowledge(
        account,
        mergedAcceptanceOf(entry, account, file),
      );
    }
    await store.forgetPurgedFiles(account, workspace, [purged]);
    assert.deepEqual(await store.listReviews(account, workspace, purged), []);
    assert.equal(
      (await store.listReviews(account, workspace, other)).length,
      1,
    );

    await store.clearPrivateData(account, workspace);
    assert.deepEqual(await store.listReviews(account, workspace, other), []);
    await withRawDatabase(backend, async (tables) => {
      assert.deepEqual(await tables.reviews.toArray(), []);
    });
  } finally {
    await store.close();
  }
});

/** Writes one text into the stored document, as a device with its own identity. */
async function writeIntoDocument(
  store: LocalStore,
  key: { account: string; workspace: string; fileId: string },
  text: string,
): Promise<void> {
  const held = await store.readNoteDocument(
    key.account,
    key.workspace,
    key.fileId,
  );
  assert.ok(held !== null, 'the note must hold a document');
  const written = replaceDocumentText(held.bytes, text);
  assert.ok(written.ok);
  await store.mergeNoteWork(
    key.account,
    key.workspace,
    key.fileId,
    1,
    encodeDocumentDelta(
      written.value.document,
      documentStateVector(held.bytes),
    ),
  );
}

await test('a checkpoint of an open note freezes its document and writes no text', async () => {
  // Record 0133: the buffer of an open editor can lag work that the store
  // took first. A diff of that buffer wrote a revert of the work as work of
  // this device, and a task box toggled on two devices read "[  ]".
  const backend = createBackend('frozen-document');
  const store = await openLocalStore(origin, backend.options());
  const key = {
    account: randomUUID(),
    workspace: randomUUID(),
    fileId: randomUUID(),
  };
  try {
    const made = draftOf(
      key.account,
      key.workspace,
      key.fileId,
      'copy-frozen',
      '- [ ] task\n',
    );
    await store.saveDraft(made);
    assert.ok((await store.checkpoint(made, null, 'text')) !== null);
    // Work of another device reaches the document before the editor joins it.
    await writeIntoDocument(store, key, '- [x] task\n');

    // The editor still shows the box unchecked and saves.
    const lagging = { ...made, sequence: 2 };
    await store.saveDraft(lagging);
    const entry = await store.checkpoint(lagging, 'Saved', {
      kind: 'document',
      epoch: 1,
    });
    assert.ok(entry !== null, 'the checkpoint must queue a mutation');

    const held = await store.readNoteDocument(
      key.account,
      key.workspace,
      key.fileId,
    );
    assert.equal(
      readDocumentText(held?.bytes ?? startDocument('')),
      '- [x] task\n',
    );
    // The version and the draft say what the document says.
    const revisionId = entry.input.revisions[0]?.id ?? '';
    assert.equal(
      await store.readRevisionText(key.account, key.workspace, revisionId),
      '- [x] task\n',
    );
    assert.equal(
      (await store.readDraft(key.account, key.workspace, 'copy-frozen'))?.text,
      '- [x] task\n',
    );
  } finally {
    await store.close();
  }
});

await test('a checkpoint of an open note refuses a note whose document is not here', async () => {
  // Record 0084: a device never starts the document of a note that the
  // server holds, and a frozen save has no text to start one from.
  const backend = createBackend('frozen-missing');
  const store = await openLocalStore(origin, backend.options());
  const account = randomUUID();
  const workspace = randomUUID();
  const fileId = randomUUID();
  try {
    const draft = draftOf(account, workspace, fileId, 'copy-missing', 'x\n', {
      baseRevisionId: randomUUID(),
    });
    await store.saveDraft(draft);
    await assert.rejects(
      store.checkpoint(draft, null, { kind: 'document', epoch: 1 }),
      (failure: unknown) =>
        isLocalStorageError(failure) && failure.kind === 'stale',
    );
    assert.equal(
      await store.readNoteDocument(account, workspace, fileId),
      null,
    );
  } finally {
    await store.close();
  }
});

await test('a feed page between the checkpoint read and write keeps both edits', async (context) => {
  const backend = createBackend('checkpoint-feed-race');
  const store = await openLocalStore(origin, backend.options());
  const feed = await openLocalStore(origin, backend.options());
  const account = randomUUID();
  const workspace = randomUUID();
  const file = randomUUID();
  try {
    const head = await cacheHeldNote(store, account, workspace, file, 'body\n');
    const local = typeInto(head, 'body\nlocal key\n');
    const remote = typeInto(head, 'remote key\nbody\n');
    const draft = draftOf(
      account,
      workspace,
      file,
      'copy-a',
      readDocumentText(local.document),
      {
        baseRevisionId: 'rev-1',
      },
    );
    await store.appendNoteWork(
      account,
      workspace,
      file,
      1,
      local.update,
      draft.workingCopyId,
    );

    const digest = crypto.subtle.digest.bind(crypto.subtle);
    let feedApplied = false;
    // The first digest runs after the read transaction and before the write.
    context.mock.method(
      crypto.subtle,
      'digest',
      async (...args: Parameters<typeof digest>) => {
        await feedPage(
          feed,
          account,
          workspace,
          file,
          readDocumentText(remote.document),
          { kind: 'update', bytes: remote.update },
          1,
          '2',
        );
        feedApplied = true;
        return digest(...args);
      },
      { times: 1 },
    );

    const entry = await store.checkpoint(draft, null, {
      kind: 'document',
      epoch: 1,
    });
    assert.equal(feedApplied, true, 'the feed ran before the checkpoint write');
    const revision = entry?.input.revisions[0];
    assert.ok(revision);
    assert.equal(
      await store.readRevisionText(account, workspace, revision.id),
      'remote key\nbody\nlocal key\n',
    );
  } finally {
    await feed.close();
    await store.close();
  }
});

await test('a cached note gives the document of the same read as its text', async () => {
  // Record 0133: the loader read the text and the document in two reads, so
  // work between them made the open write the difference as new work.
  const backend = createBackend('cached-document');
  const store = await openLocalStore(origin, backend.options());
  const key = {
    account: randomUUID(),
    workspace: randomUUID(),
    fileId: randomUUID(),
  };
  try {
    const made = draftOf(
      key.account,
      key.workspace,
      key.fileId,
      'copy-cached',
      '- [ ] task\n',
    );
    await store.saveDraft(made);
    await store.checkpoint(made, null, 'text');
    await writeIntoDocument(store, key, '- [x] task\n');
    await store.saveDraft({ ...made, text: '- [x] task\n', sequence: 2 });

    const cached = await store.readCachedNote(
      key.account,
      key.workspace,
      key.fileId,
    );
    assert.equal(cached?.text, '- [x] task\n');
    assert.equal(
      readDocumentText(cached?.document?.bytes ?? startDocument('')),
      '- [x] task\n',
    );
  } finally {
    await store.close();
  }
});

/** One note that the server accepted, with its working copy. */
async function acceptedNote(
  store: LocalStore,
  account: string,
  workspace: string,
  path: string,
  text: string,
): Promise<{ readonly draft: Draft; readonly revisionId: string }> {
  const draft = draftOf(account, workspace, randomUUID(), randomUUID(), text, {
    path,
  });
  await store.saveDraft(draft);
  const created = await store.checkpoint(draft, null, 'text');
  await store.acknowledge(account, acceptanceOf(created, account, '1'));
  return { draft, revisionId: created?.input.revisions[0]?.id ?? '' };
}

/** Writes one more text of a working copy as a version. */
async function versionOf(store: LocalStore, draft: Draft): Promise<QueueEntry> {
  await store.saveDraft(draft);
  const entry = await store.checkpoint(draft, null, 'text');
  assert.ok(entry !== null, 'the version must be queued');
  return entry;
}

await test('a save after a parked save builds on the accepted head and ends the row', async () => {
  // The defect: the next save named the parked revision as its parent, which
  // the server does not hold, so every edit was refused with invalid_graph
  // and Needs attention grew by one row for each (record 0183).
  const backend = createBackend('parked-then-edit');
  const store = await openLocalStore(origin, backend.options());
  const account = randomUUID();
  const workspace = randomUUID();
  const note = await acceptedNote(store, account, workspace, 'n.md', 'a\n');
  const { fileId } = note.draft;
  const refused = await versionOf(store, {
    ...note.draft,
    text: 'one long paragraph\n',
    sequence: 2,
  });
  await parkRefusedSave(
    store,
    account,
    refused,
    'unrenderable_note',
    'note_too_many_marks',
  );
  // The person divides the paragraph, as the sentence asks.
  const divided = await versionOf(store, {
    ...note.draft,
    text: 'one long\n\nparagraph\n',
    sequence: 3,
  });
  assert.deepEqual(divided.input.revisions[0]?.parents, [note.revisionId]);
  assert.equal(divided.input.expectedHeads[fileId], note.revisionId);
  assert.equal(
    syncQueueOf(await store.pending(account, workspace)).parked,
    1,
    'the refused save waits until a save carries its work',
  );

  await store.acknowledge(account, acceptanceOf(divided, account, '2'));
  assert.deepEqual(await store.pending(account, workspace), []);
  assert.deepEqual(await store.recover(account, workspace), []);
  const history = await store.listCheckpoints(account, workspace, fileId);
  assert.ok(
    history.every(
      (checkpoint) => checkpoint.revisionId !== refused.input.revisions[0]?.id,
    ),
    'the refused version leaves the local history with its row',
  );
  await store.close();
});

await test('parking a save moves its unsent child to its own parent', async () => {
  const backend = createBackend('parked-child');
  const store = await openLocalStore(origin, backend.options());
  const account = randomUUID();
  const workspace = randomUUID();
  const note = await acceptedNote(store, account, workspace, 'n.md', 'a\n');
  const refused = await versionOf(store, {
    ...note.draft,
    text: 'too much\n',
    sequence: 2,
  });
  // The child is made before the server answers the first save.
  const child = await versionOf(store, {
    ...note.draft,
    text: 'fits\n',
    sequence: 3,
  });
  assert.deepEqual(child.input.revisions[0]?.parents, [
    refused.input.revisions[0]?.id,
  ]);
  await parkRefusedSave(store, account, refused, 'unrenderable_note');
  const waiting = (await store.pending(account, workspace)).find(
    (entry) => entry.input.mutationId === child.input.mutationId,
  );
  assert.deepEqual(waiting?.input.revisions[0]?.parents, [note.revisionId]);
  assert.equal(
    waiting?.input.expectedHeads[note.draft.fileId],
    note.revisionId,
  );
  const history = await store.listCheckpoints(
    account,
    workspace,
    note.draft.fileId,
  );
  const moved = history.find(
    (checkpoint) => checkpoint.revisionId === child.input.revisions[0]?.id,
  );
  assert.deepEqual(moved?.parents, [note.revisionId]);
  await store.close();
});

await test('a newer refused save of a note stands for the one it carries', async () => {
  const backend = createBackend('parked-twice');
  const store = await openLocalStore(origin, backend.options());
  const account = randomUUID();
  const workspace = randomUUID();
  const note = await acceptedNote(store, account, workspace, 'n.md', 'a\n');
  const first = await versionOf(store, {
    ...note.draft,
    text: 'too much\n',
    sequence: 2,
  });
  await parkRefusedSave(store, account, first, 'unrenderable_note');
  const second = await versionOf(store, {
    ...note.draft,
    text: 'too much, and more\n',
    sequence: 3,
  });
  await parkRefusedSave(store, account, second, 'unrenderable_note');
  const kept = await store.recover(account, workspace);
  assert.deepEqual(
    kept.map((record) => record.text),
    ['too much, and more\n'],
  );
  assert.equal(syncQueueOf(await store.pending(account, workspace)).parked, 1);
  await store.close();
});

await test('a discarded parked save leaves no working copy on its version', async () => {
  // The defect: Discard, Retry and Save as new note removed the version and
  // left the open working copy naming it, so its next save was refused.
  const backend = createBackend('parked-discard');
  const store = await openLocalStore(origin, backend.options());
  const account = randomUUID();
  const workspace = randomUUID();
  const note = await acceptedNote(store, account, workspace, 'n.md', 'a\n');
  const refused = await versionOf(store, {
    ...note.draft,
    text: 'too much\n',
    sequence: 2,
  });
  await parkRefusedSave(store, account, refused, 'unrenderable_note');
  await store.discardQueueEntry(account, refused.input.mutationId);
  const next = await versionOf(store, {
    ...note.draft,
    text: 'fits\n',
    sequence: 3,
  });
  assert.deepEqual(next.input.revisions[0]?.parents, [note.revisionId]);
  assert.equal(next.input.expectedHeads[note.draft.fileId], note.revisionId);
  await store.close();
});

/**
 * A chain of three parked saves of one note, as an earlier release left it.
 *
 * That release named the last checkpoint as the parent of the next save, so
 * each later save named a parked one and the server refused it with
 * invalid_graph. Needs attention lists all three.
 */
async function earlierParkedChain(
  store: LocalStore,
  account: string,
  workspace: string,
): Promise<{
  readonly note: { readonly draft: Draft; readonly revisionId: string };
  readonly saves: readonly QueueEntry[];
}> {
  const note = await acceptedNote(store, account, workspace, 'n.md', 'a\n');
  const saves: QueueEntry[] = [];
  for (const [index, text] of ['a\nb\n', 'a\nb\nc\n', 'a\nb\nc\nd\n'].entries())
    saves.push(
      await versionOf(store, { ...note.draft, text, sequence: index + 2 }),
    );
  // Each save was sent, so its body is frozen.
  for (const save of saves)
    await store.markSending(
      account,
      save.input.mutationId,
      `digest-${save.input.mutationId}`,
    );
  // This release lets a later refused save stand for the earlier ones, and
  // that release did not, so the saves park newest first and each row stays.
  for (const [index, save] of [...saves.entries()].reverse())
    await parkRefusedSave(
      store,
      account,
      save,
      index === 0 ? 'unrenderable_note' : 'invalid_graph',
    );
  const [first, second, third] = saves;
  assert.deepEqual(second?.input.revisions[0]?.parents, [
    first?.input.revisions[0]?.id,
  ]);
  assert.deepEqual(third?.input.revisions[0]?.parents, [
    second?.input.revisions[0]?.id,
  ]);
  assert.equal((await store.recover(account, workspace)).length, 3);
  return { note, saves };
}

/** The row of Needs attention that one parked save keeps. */
async function rowOf(
  store: LocalStore,
  account: string,
  workspace: string,
  save: QueueEntry | undefined,
): Promise<ParkedSave> {
  const row = parkedSaves(await store.recover(account, workspace)).find(
    (candidate) => candidate.mutationId === save?.input.mutationId,
  );
  assert.ok(row !== undefined, 'the parked save must keep a row');
  return row;
}

/** The parents of one checkpoint of a note, as the device stores them. */
async function parentsOf(
  store: LocalStore,
  account: string,
  workspace: string,
  fileId: string,
  save: QueueEntry | undefined,
): Promise<readonly string[] | undefined> {
  const history = await store.listCheckpoints(account, workspace, fileId);
  return history.find(
    (checkpoint) => checkpoint.revisionId === save?.input.revisions[0]?.id,
  )?.parents;
}

for (const [action, run] of [
  ['Discard', discardParked],
  ['Retry', retryParked],
  ['Save as new note', keepParkedAsNote],
] as const)
  await test(`${action} of the oldest row of an earlier parked chain leaves the next save on the accepted head`, async () => {
    // The defect: the action removed the checkpoint of the oldest save and
    // left the next parked save naming it. The next save of the note passed
    // the parked saves and named that removed checkpoint, a revision that
    // only this device ever knew (record 0183).
    const backend = createBackend(`parked-chain-${action}`);
    const store = await openLocalStore(origin, backend.options());
    const account = randomUUID();
    const workspace = randomUUID();
    const { note, saves } = await earlierParkedChain(store, account, workspace);
    const { fileId } = note.draft;
    const place = { store, accountId: account, workspaceId: workspace };
    await run(place, await rowOf(store, account, workspace, saves[0]));

    assert.deepEqual(
      await parentsOf(store, account, workspace, fileId, saves[1]),
      [note.revisionId],
    );
    const next = await versionOf(store, {
      ...note.draft,
      text: 'a\nb\nc\nd\ne\n',
      sequence: 5,
    });
    assert.deepEqual(next.input.revisions[0]?.parents, [note.revisionId]);
    assert.equal(next.input.expectedHeads[fileId], note.revisionId);
    await store.close();
  });

await test('the document of a note holds the work of its parked saves', async () => {
  // A Retry saves the document when it holds the work, so it never writes
  // an older kept text over the words of a later parked save (record 0183).
  const backend = createBackend('parked-held');
  const store = await openLocalStore(origin, backend.options());
  const account = randomUUID();
  const workspace = randomUUID();
  const { note, saves } = await earlierParkedChain(store, account, workspace);
  const { fileId } = note.draft;
  const document = await store.readNoteDocument(account, workspace, fileId);
  for (const save of saves)
    assert.equal(
      await store.parkedWorkHeld(
        account,
        workspace,
        save.input.mutationId,
        fileId,
      ),
      document?.epoch,
    );
  // A save that is not parked, and a note that the save does not name, ask
  // for the kept text.
  const waiting = await versionOf(store, {
    ...note.draft,
    text: 'a\nb\nc\nd\nwaiting\n',
    sequence: 5,
  });
  assert.equal(
    await store.parkedWorkHeld(
      account,
      workspace,
      waiting.input.mutationId,
      fileId,
    ),
    null,
  );
  assert.equal(
    await store.parkedWorkHeld(
      account,
      workspace,
      saves[0]?.input.mutationId ?? '',
      randomUUID(),
    ),
    null,
  );
  await store.close();
});

await test('a discarded save moves its unsent child to its own parent', async () => {
  // The defect: the unsent child kept naming the removed checkpoint over the
  // precondition of the accepted head, so the server refused it with
  // invalid_graph.
  const backend = createBackend('discard-child');
  const store = await openLocalStore(origin, backend.options());
  const account = randomUUID();
  const workspace = randomUUID();
  const note = await acceptedNote(store, account, workspace, 'n.md', 'a\n');
  const { fileId } = note.draft;
  const sent = await versionOf(store, {
    ...note.draft,
    text: 'sent\n',
    sequence: 2,
  });
  await store.markSending(account, sent.input.mutationId, 'digest-sent');
  const child = await versionOf(store, {
    ...note.draft,
    text: 'child\n',
    sequence: 3,
  });
  assert.deepEqual(child.input.revisions[0]?.parents, [
    sent.input.revisions[0]?.id,
  ]);
  await store.discardQueueEntry(account, sent.input.mutationId);
  const [waiting] = await store.pending(account, workspace);
  assert.equal(waiting?.input.mutationId, child.input.mutationId);
  assert.deepEqual(waiting?.input.revisions[0]?.parents, [note.revisionId]);
  assert.equal(waiting?.input.expectedHeads[fileId], note.revisionId);
  assert.deepEqual(await parentsOf(store, account, workspace, fileId, child), [
    note.revisionId,
  ]);
  await store.close();
});

await test('the upgrade to version 11 moves a save off a checkpoint that an earlier release removed', async () => {
  // An earlier release removed the checkpoint of a discarded save and left
  // the later saves naming it. The step reads the precondition of each save,
  // which names the revision of the server below it.
  const backend = createBackend('removed-parent-upgrade');
  const store = await openLocalStore(origin, backend.options());
  const account = randomUUID();
  const workspace = randomUUID();
  const { note, saves } = await earlierParkedChain(store, account, workspace);
  const { fileId } = note.draft;
  const removedId = saves[0]?.input.revisions[0]?.id ?? '';
  const removedMutation = saves[0]?.input.mutationId ?? '';
  const unsent = await versionOf(store, {
    ...note.draft,
    workingCopyId: randomUUID(),
    baseRevisionId: note.revisionId,
    text: 'a\nunsent\n',
    sequence: 1,
  });
  await store.close();
  await withRawDatabase(backend, async (tables) => {
    // The Discard of that release: the save and its checkpoint went, and
    // nothing moved off the checkpoint.
    await tables.queue.delete([origin, account, workspace, removedMutation]);
    await tables.checkpoints.delete([origin, account, workspace, removedId]);
    // An unsent save of that release named the removed checkpoint as well.
    const stored = await tables.queue.get([
      origin,
      account,
      workspace,
      unsent.input.mutationId,
    ]);
    assert.ok(stored !== undefined);
    await tables.queue.put({
      ...stored,
      input: {
        ...stored.input,
        revisions: stored.input.revisions.map((revision) => ({
          ...revision,
          parents: [removedId],
        })),
      },
    });
    const meta = await storedMeta(tables);
    await tables.meta.put({ ...meta, schemaVersion: 10 });
  });
  const reopened = await openLocalStore(origin, backend.options());
  assert.deepEqual(
    await parentsOf(reopened, account, workspace, fileId, saves[1]),
    [note.revisionId],
  );
  const moved = (await reopened.pending(account, workspace)).find(
    (entry) => entry.input.mutationId === unsent.input.mutationId,
  );
  assert.deepEqual(moved?.input.revisions[0]?.parents, [note.revisionId]);
  const next = await versionOf(reopened, {
    ...note.draft,
    text: 'a\nb\nc\nd\ne\n',
    sequence: 5,
  });
  assert.deepEqual(next.input.revisions[0]?.parents, [note.revisionId]);
  assert.equal(next.input.expectedHeads[fileId], note.revisionId);
  await reopened.close();
});

await test('a draft whose last version left the device builds on the accepted head', async () => {
  // An earlier release removed the version of a discarded save and left the
  // draft naming it, so the next save and the next move of the note named a
  // revision that only this device ever knew.
  const backend = createBackend('draft-on-removed');
  const store = await openLocalStore(origin, backend.options());
  const account = randomUUID();
  const workspace = randomUUID();
  const edited = await acceptedNote(store, account, workspace, 'e.md', 'e\n');
  const moved = await acceptedNote(store, account, workspace, 'm.md', 'm\n');
  const refused = [
    await versionOf(store, { ...edited.draft, text: 'e2\n', sequence: 2 }),
    await versionOf(store, { ...moved.draft, text: 'm2\n', sequence: 2 }),
  ];
  await store.close();
  await withRawDatabase(backend, async (tables) => {
    for (const save of refused) {
      await tables.queue.delete([
        origin,
        account,
        workspace,
        save.input.mutationId,
      ]);
      await tables.checkpoints.delete([
        origin,
        account,
        workspace,
        save.input.revisions[0]?.id ?? '',
      ]);
    }
  });
  const reopened = await openLocalStore(origin, backend.options());
  const next = await versionOf(reopened, {
    ...edited.draft,
    text: 'e3\n',
    sequence: 3,
  });
  assert.deepEqual(next.input.revisions[0]?.parents, [edited.revisionId]);
  assert.equal(
    next.input.expectedHeads[edited.draft.fileId],
    edited.revisionId,
  );
  const [move] = await reopened.moveFiles(account, workspace, [
    { fileId: moved.draft.fileId, toPath: 'm2.md' },
  ]);
  assert.deepEqual(move?.input.revisions[0]?.parents, [moved.revisionId]);
  assert.equal(move?.input.expectedHeads[moved.draft.fileId], moved.revisionId);
  await reopened.close();
});

await test('the held paths name the path the server keeps for a renamed note', async () => {
  // The defect: a new note took its name from the local paths only, and a
  // note whose new name was parked had freed its old name on this device and
  // not on the server, which refused the next new note (record 0184).
  const backend = createBackend('held-paths');
  const store = await openLocalStore(origin, backend.options());
  const account = randomUUID();
  const workspace = randomUUID();
  const note = await acceptedNote(store, account, workspace, 'New note.md', '');
  const renamed = await versionOf(store, {
    ...note.draft,
    path: 'Plan.md',
    text: '# Plan\n',
    sequence: 2,
  });
  await parkRefusedSave(store, account, renamed, 'unrenderable_note');
  const local = await store.listLocalFiles(account, workspace);
  assert.deepEqual(
    local.map((file) => file.path),
    ['Plan.md'],
  );
  const held = await store.listHeldPaths(account, workspace);
  assert.deepEqual(held.map((entry) => entry.path).sort(), [
    'New note.md',
    'Plan.md',
  ]);
  assert.ok(held.every((entry) => entry.fileId === note.draft.fileId));
  // A note in Trash holds no live path on the server once its deletion is
  // accepted, and an unsent deletion still holds the name.
  const trashed = await acceptedNote(store, account, workspace, 'Old.md', '');
  const [deletion] = await store.trashFiles(account, workspace, [
    trashed.draft.fileId,
  ]);
  assert.ok(
    (await store.listHeldPaths(account, workspace)).some(
      (entry) => entry.path === 'Old.md',
    ),
  );
  await store.acknowledge(
    account,
    acceptanceOf(deletion ?? null, account, '3'),
  );
  assert.ok(
    (await store.listHeldPaths(account, workspace)).every(
      (entry) => entry.path !== 'Old.md',
    ),
  );
  await store.close();
});

await test('the upgrade to version 10 states the path the server holds', async () => {
  const backend = createBackend('accepted-path-upgrade');
  const store = await openLocalStore(origin, backend.options());
  const account = randomUUID();
  const workspace = randomUUID();
  const clean = await acceptedNote(store, account, workspace, 'a.md', '');
  const renamed = await acceptedNote(store, account, workspace, 'b.md', '');
  await versionOf(store, { ...renamed.draft, path: 'b2.md', sequence: 2 });
  await store.close();
  const remoteFile = randomUUID();
  await withRawDatabase(backend, async (tables) => {
    // A row whose accepted head came from the server while local work waits.
    await tables.acceptedFiles.put({
      serverOrigin: origin,
      accountId: account,
      workspaceId: workspace,
      fileId: remoteFile,
      kind: 'note',
      path: 'd2.md',
      deleted: false,
      acceptedHeadRevisionId: 'server-head',
      acceptedHeadDigest: null,
      acceptedPath: null,
      localHeadRevisionId: 'local-head',
      updatedAt: '2026-10-03T10:00:00.000Z',
    });
    await tables.cursors.put({
      serverOrigin: origin,
      accountId: account,
      workspaceId: workspace,
      cursor: '7',
      updatedAt: '2026-10-03T10:00:00.000Z',
    });
    // Put the rows and the schema back in the shape of version 9.
    await tables.acceptedFiles.toCollection().modify((value) => {
      const stored: Record<string, unknown> = value;
      delete stored['acceptedPath'];
    });
    const meta = await storedMeta(tables);
    await tables.meta.put({ ...meta, schemaVersion: 9 });
  });
  const reopened = await openLocalStore(origin, backend.options());
  const files = await reopened.listAcceptedFiles(account, workspace);
  const pathOf = (fileId: string): string | null | undefined =>
    files.find((file) => file.fileId === fileId)?.acceptedPath;
  assert.equal(pathOf(clean.draft.fileId), 'a.md');
  assert.equal(pathOf(renamed.draft.fileId), 'b.md');
  // The device keeps no path of a revision of the server, so the next pull
  // is a snapshot that states it.
  assert.equal(pathOf(remoteFile), 'd2.md');
  assert.equal(await reopened.readCursor(account, workspace), null);
  await reopened.close();
});

await test('the version 2 snapshot keeps local work and commits task changes with the cursor', async () => {
  const backend = createBackend('task-upgrade');
  const local = await openLocalStore(origin, backend.options());
  const account = 'alice',
    workspace = 'work';
  try {
    await local.stageSnapshot(
      account,
      workspace,
      'old',
      [],
      '14',
      'tab',
      [],
      1,
    );
    await local.activateSnapshot('old');
    assert.equal(await local.readCursor(account, workspace, 1), '14');
    assert.equal(await local.readCursor(account, workspace, 2), null);
    const draft = draftOf(account, workspace, 'note', 'copy', 'offline draft');
    await local.saveDraft(draft);
    const noteSave = await local.checkpoint(
      draftOf(
        account,
        workspace,
        'pending-note',
        'pending-copy',
        'Unsent note',
      ),
      null,
      'text',
    );
    assert.ok(noteSave);
    await local.addRecovery(account, workspace, {
      fileId: 'note',
      path: 'Note.md',
      text: 'earlier text',
      reason: 'save_refused',
    });
    const body = {
      id: 'task',
      mutationId: 'create',
      deviceId: 'device',
      occurrenceId: 'occurrence',
      position: 'a',
      title: 'Pay rent',
    };
    await local.tasks.enqueue(account, workspace, {
      operation: 'createTask',
      body,
    });
    await assert.rejects(
      local.tasks.enqueue(account, workspace, {
        operation: 'createTask',
        body: { ...body, title: 'Another command with the same ID' },
      }),
    );
    assert.deepEqual(
      (await local.tasks.list(account, workspace)).map(
        (entry) => entry.mutationId,
      ),
      ['create'],
    );
    body.title = 'Local form changed';
    const [create] = await local.tasks.list(account, workspace);
    assert.ok(create?.command.operation === 'createTask');
    assert.equal(create.command.body.title, 'Pay rent');
    await local.tasks.enqueue(account, workspace, {
      operation: 'completeTask',
      taskId: 'task',
      body: {
        mutationId: 'complete',
        deviceId: 'device',
        seenRevision: 1,
        occurrenceId: 'occurrence',
        completionId: 'completion',
      },
    });
    const task = {
      id: 'task',
      workspaceId: workspace,
      revision: 1,
      state: 'open' as const,
      occurrenceId: 'occurrence',
      position: 'a',
      source: null,
      createdBy: account,
      createdByGrant: null,
      trashedAt: null,
      trashToken: null,
      reminders: [],
      title: 'Pay rent',
      description: '',
      due: null,
      priority: 4 as const,
      assigneeId: account,
      repeat: null,
    };
    const completion = {
      id: 'completion',
      workspaceId: workspace,
      taskId: task.id,
      occurrenceId: task.occurrenceId,
      completedAt: '2026-11-30T08:00:00Z',
      completedBy: account,
      due: null,
    };
    await local.stageSnapshot(
      account,
      workspace,
      'new',
      [],
      '16',
      'tab',
      [{ kind: 'task', task, completions: [completion] }],
      2,
    );
    assert.deepEqual(await local.tasks.read(account, workspace), {
      tasks: [],
      completions: [],
    });
    const outcome = await pullNew(
      local,
      account,
      workspace,
      {
        start: async () => ({
          ok: true,
          value: { token: 'upgrade', cursor: '16', itemCount: 1 },
        }),
        page: async (token) => ({
          ok: true,
          value: {
            token,
            cursor: '16',
            nextPosition: null,
            items: [{ kind: 'task', task, completions: [completion] }],
          },
        }),
        revision: () => {
          throw new Error('A frozen task has no file revision.');
        },
        changes: async (cursor) => {
          assert.equal(cursor, '16');
          return { ok: true, value: { changes: [], nextCursor: cursor } };
        },
      },
      {
        syncVersion: 2,
        owner: 'tab',
        signal: new AbortController().signal,
        announce: () => {},
        sleep: async () => {},
        random: () => 0,
        id: randomUUID,
      },
    );
    assert.equal(outcome, 'done');
    assert.deepEqual(await local.pending(account, workspace), [noteSave]);
    assert.equal(await local.readCursor(account, workspace, 2), '16');
    assert.equal(await local.readCursor(account, workspace, 1), null);
    assert.deepEqual(await local.tasks.read(account, workspace), {
      tasks: [task],
      completions: [completion],
    });
    assert.deepEqual(await local.tasks.read('somebody-else', workspace), {
      tasks: [],
      completions: [],
    });
    assert.deepEqual(
      (await local.tasks.list(account, workspace)).map((x) => x.mutationId),
      ['create', 'complete'],
    );
    assert.equal(
      (await local.readDraft(account, workspace, 'copy'))?.text,
      'offline draft',
    );
    assert.equal(
      (await local.recover(account, workspace))[0]?.text,
      'earlier text',
    );
    await assert.rejects(
      local.applyRemoteChanges(
        account,
        workspace,
        [
          {
            file: null,
            purgedFileId: null,
            taskRecord: { kind: 'task_purge', taskId: 'task' },
          },
          {
            file: null,
            purgedFileId: null,
            taskRecord: {
              kind: 'task',
              task: { ...task, workspaceId: 'another' },
            },
          },
        ],
        '17',
        2,
      ),
    );
    assert.equal(await local.readCursor(account, workspace, 2), '16');
    assert.equal((await local.tasks.read(account, workspace)).tasks.length, 1);
    await local.applyRemoteChanges(
      account,
      workspace,
      [
        {
          file: null,
          purgedFileId: null,
          taskRecord: { kind: 'task_purge', taskId: 'task' },
        },
      ],
      '17',
      2,
    );
    assert.deepEqual(await local.tasks.read(account, workspace), {
      tasks: [],
      completions: [],
    });
    await local.tasks.cacheList(account, workspace, 'today', [task], '16');
    assert.deepEqual(
      await local.tasks.readList(account, workspace, 'today'),
      [],
    );
    assert.deepEqual((await local.tasks.read(account, workspace)).tasks, []);
    await local.tasks.settle(account, workspace, create, {
      kind: 'refused',
      reason: 'invalid',
    });
    assert.equal(
      (await local.tasks.list(account, workspace))[0]?.refusal,
      'invalid',
    );
    await local.tasks.resolve(account, workspace, 'create', {
      operation: 'createTask',
      body: { ...body, mutationId: 'new-create' },
    });
    assert.deepEqual(
      (await local.tasks.list(account, workspace)).map((x) => x.mutationId),
      ['complete', 'new-create'],
    );
  } finally {
    await local.close();
  }
});

await test('acknowledged quick actions stay visible while the task feed catches up', async () => {
  const backend = createBackend('task-acknowledgement');
  let local = await openLocalStore(origin, backend.options());
  const account = 'alice';
  const workspace = 'work';
  const at = '2026-11-30T08:00:00Z';
  const now = Date.parse(at);
  const zone = () => 'UTC';
  const first: Task = {
    id: 'first',
    workspaceId: workspace,
    revision: 1,
    state: 'open',
    occurrenceId: randomUUID(),
    position: 'a',
    source: null,
    createdBy: account,
    createdByGrant: null,
    trashedAt: null,
    trashToken: null,
    reminders: [],
    title: 'Pay rent',
    description: '',
    due: { date: '2026-11-30' },
    priority: 4,
    assigneeId: account,
    repeat: null,
  };
  const second: Task = {
    ...first,
    id: 'second',
    occurrenceId: randomUUID(),
    position: 'b',
    title: 'Water plants',
  };
  const completed = { ...first, revision: 2, state: 'completed' as const };
  const completion = {
    id: 'completion',
    workspaceId: workspace,
    taskId: first.id,
    occurrenceId: first.occurrenceId,
    completedAt: at,
    completedBy: account,
    due: first.due,
  };
  async function view() {
    const {
      tasks: cachedTasks,
      completions: cachedCompletions,
      queue,
    } = await local.tasks.readView(account, workspace);
    const { tasks, completions } = await tasksWithPending(
      cachedTasks,
      cachedCompletions,
      queue,
      account,
      workspace,
      'owner',
      zone,
      now,
    );
    return {
      today: rowsForList('today', tasks, completions, account, now, zone).map(
        ({ task }) => task.id,
      ),
      completed: completions.map((item) => item.id),
    };
  }
  async function apply(cursor: string, ...records: TaskFeedRecord[]) {
    await local.applyRemoteChanges(
      account,
      workspace,
      records.map((taskRecord) => ({
        taskRecord,
        file: null,
        purgedFileId: null,
      })),
      cursor,
      2,
    );
  }
  try {
    await apply(
      '1',
      { kind: 'task', task: first },
      { kind: 'task', task: second },
    );
    const firstRead = local.tasks.readView(account, workspace);
    assert.equal(local.tasks.readView(account, workspace), firstRead);
    const otherRead = local.tasks.readView(account, 'other-workspace');
    assert.notEqual(otherRead, firstRead);
    await Promise.all([firstRead, otherRead]);
    const laterRead = local.tasks.readView(account, workspace);
    assert.notEqual(laterRead, firstRead);
    await laterRead;
    assert.deepEqual(await view(), {
      today: ['first', 'second'],
      completed: [],
    });
    for (const task of [first, second]) {
      await local.tasks.enqueue(account, workspace, {
        operation: 'completeTask',
        taskId: task.id,
        body: {
          mutationId: 'complete-' + task.id,
          deviceId: 'device',
          seenRevision: 1,
          occurrenceId: task.occurrenceId,
          completionId: task === first ? completion.id : 'second-completion',
        },
      });
    }
    const [completeFirst, completeSecond] = await local.tasks.list(
      account,
      workspace,
    );
    assert.ok(completeFirst && completeSecond);
    assert.deepEqual(await view(), {
      today: [],
      completed: ['completion', 'second-completion'],
    });

    await local.tasks.settle(account, workspace, completeFirst, {
      kind: 'completed',
      task: completed,
      completion,
    });
    assert.deepEqual(await view(), {
      today: [],
      completed: ['completion', 'second-completion'],
    });
    await apply('2', {
      kind: 'task',
      task: { ...first, title: 'Old task from the feed' },
    });
    assert.deepEqual(await view(), {
      today: [],
      completed: ['completion', 'second-completion'],
    });

    await local.tasks.settle(account, workspace, completeSecond, {
      kind: 'refused',
      reason: 'invalid',
    });
    assert.deepEqual(await view(), {
      today: ['second'],
      completed: ['completion'],
    });
    const changes: LocalChange[] = [];
    const unsubscribe = local.subscribe((change) => changes.push(change));
    await apply(
      '3',
      { kind: 'task', task: completed },
      { kind: 'task_completion', completion },
    );
    unsubscribe();
    assert.ok(changes.some((change) => change.kind === 'queue'));
    assert.deepEqual(await view(), {
      today: ['second'],
      completed: ['completion'],
    });

    await local.tasks.enqueue(account, workspace, {
      operation: 'reopenTask',
      taskId: first.id,
      body: {
        mutationId: 'reopen',
        deviceId: 'device',
        seenRevision: 2,
        completionId: completion.id,
      },
    });
    const reopen = (await local.tasks.list(account, workspace)).find(
      (entry) => entry.mutationId === 'reopen',
    );
    assert.ok(reopen);
    assert.deepEqual(await view(), {
      today: ['first', 'second'],
      completed: [],
    });
    const reopened: Task = { ...completed, revision: 3, state: 'open' };
    await local.tasks.settle(account, workspace, reopen, {
      kind: 'reopened',
      task: reopened,
      completionId: completion.id,
    });
    assert.deepEqual(await view(), {
      today: ['first', 'second'],
      completed: [],
    });

    const trashed: Task = {
      ...reopened,
      revision: 4,
      trashedAt: at,
      trashToken: 'trash-token',
    };
    await local.tasks.enqueue(account, workspace, {
      operation: 'trashTask',
      taskId: first.id,
      body: {
        mutationId: 'trash',
        deviceId: 'device',
        seenRevision: 3,
        trashToken: 'trash-token',
      },
    });
    const trash = (await local.tasks.list(account, workspace)).find(
      (entry) => entry.mutationId === 'trash',
    );
    assert.ok(trash);
    assert.deepEqual(await view(), { today: ['second'], completed: [] });
    await local.tasks.settle(account, workspace, trash, {
      kind: 'applied',
      task: trashed,
      conflicts: [],
    });
    assert.deepEqual(await view(), { today: ['second'], completed: [] });
    await apply(
      '4',
      { kind: 'task', task: reopened },
      {
        kind: 'task_reopen',
        taskId: first.id,
        completionId: completion.id,
        occurrenceId: first.occurrenceId,
      },
    );
    assert.deepEqual(await view(), { today: ['second'], completed: [] });
    await apply('5', { kind: 'task', task: { ...reopened, revision: 5 } });
    assert.deepEqual(await view(), {
      today: ['first', 'second'],
      completed: [],
    });
    assert.deepEqual(
      (await local.tasks.list(account, workspace)).map(
        ({ mutationId, refusal }) => [mutationId, refusal],
      ),
      [['complete-second', 'invalid']],
    );

    const repeating: Task = {
      ...reopened,
      revision: 6,
      repeat: {
        pattern: { frequency: 'daily' },
        anchor: '2026-11-30',
        interval: 1,
      },
    };
    await apply('6', { kind: 'task', task: repeating });
    const body = {
      mutationId: 'complete-repeat',
      deviceId: 'device',
      seenRevision: 6,
      occurrenceId: repeating.occurrenceId,
      completionId: 'repeat-completion',
    };
    await local.tasks.enqueue(account, workspace, {
      operation: 'completeTask',
      taskId: first.id,
      body,
    });
    const repeat = (await local.tasks.list(account, workspace)).find(
      (entry) => entry.mutationId === body.mutationId,
    );
    assert.ok(repeat);
    const repeated = completeTask(repeating, {
      ...body,
      accountId: account,
      role: 'owner',
      at,
      today: '2026-11-30',
    });
    assert.ok(repeated.kind === 'completed');
    assert.equal(repeated.task.due?.date, '2026-12-01');
    const repeatedView = {
      today: ['second'],
      completed: ['repeat-completion'],
    };
    assert.deepEqual(await view(), repeatedView);
    await local.tasks.settle(account, workspace, repeat, repeated);
    assert.deepEqual(await view(), repeatedView);

    const context = {
      syncVersion: 2,
      owner: 'tab',
      signal: new AbortController().signal,
      announce: () => {},
      sleep: async () => {},
      random: () => 0,
      id: randomUUID,
    };
    const unexpected = () => {
      throw new Error('Unexpected server request');
    };
    const offline = {
      start: unexpected,
      page: unexpected,
      revision: unexpected,
      changes: async () =>
        ({
          ok: false,
          problem: { status: 503, code: 'unavailable', fileIds: [] },
        }) as const,
    };
    assert.equal(
      await pullNew(local, account, workspace, offline, context),
      'deferred',
    );
    await local.close();
    local = await openLocalStore(origin, backend.options());
    assert.deepEqual(await view(), repeatedView);
    assert.deepEqual(
      (await local.tasks.list(account, workspace)).find(
        (entry) => entry.mutationId === body.mutationId,
      )?.accepted,
      repeated,
    );

    const remoteTask: Task = { ...repeating, revision: 8 };
    const snapshot = {
      start: async () =>
        ({
          ok: true,
          value: { token: 'task-fresh', cursor: '8', itemCount: 2 },
        }) as const,
      page: async (token: string) =>
        ({
          ok: true,
          value: {
            token,
            cursor: '8',
            nextPosition: null,
            items: [remoteTask, second].map((task) => ({
              kind: 'task' as const,
              task,
              completions: [],
            })),
          },
        }) as const,
      revision: unexpected,
      changes: async (cursor: string) => {
        if (cursor === '6')
          return {
            ok: false,
            problem: { status: 410, code: 'expired', fileIds: [] },
          } as const;
        assert.equal(cursor, '8');
        assert.deepEqual(await view(), {
          today: ['first', 'second'],
          completed: [],
        });
        assert.deepEqual(
          (await local.tasks.list(account, workspace)).map(
            (entry) => entry.mutationId,
          ),
          ['complete-second'],
        );
        return {
          ok: true,
          value: { changes: [], nextCursor: cursor },
        } as const;
      },
    };
    assert.equal(
      await pullNew(local, account, workspace, snapshot, context),
      'done',
    );

    await local.tasks.enqueue(account, workspace, {
      operation: 'completeTask',
      taskId: first.id,
      body: {
        ...body,
        mutationId: 'already-completed',
        occurrenceId: randomUUID(),
      },
    });
    const unchanged = (await local.tasks.list(account, workspace)).find(
      (entry) => entry.mutationId === 'already-completed',
    );
    assert.ok(unchanged);
    await local.tasks.settle(account, workspace, unchanged, {
      kind: 'unchanged',
      task: remoteTask,
      conflicts: [],
    });
    const caughtUp = {
      ...offline,
      changes: async (cursor: string) =>
        ({
          ok: true,
          value: { changes: [], nextCursor: cursor },
        }) as const,
    };
    assert.equal(
      await pullNew(local, account, workspace, caughtUp, context),
      'done',
    );
    assert.deepEqual(
      (await local.tasks.list(account, workspace)).map(
        (entry) => entry.mutationId,
      ),
      ['complete-second'],
    );
  } finally {
    await local.close();
  }
});

/** A task of the completion checks, due today in the Today list. */
const completionTask: Task = {
  id: 'task',
  title: 'Send the drawings',
  description: 'Include the floor plan',
  workspaceId: 'workspace',
  position: 'b',
  occurrenceId: '4a39f077-7946-4cf4-a19b-42b76605a729',
  revision: 1,
  state: 'open',
  assigneeId: 'owner',
  createdBy: 'owner',
  createdByGrant: null,
  due: { date: '2026-12-04', time: '09:00' },
  repeat: null,
  priority: 1,
  reminders: [{ id: 'reminder', kind: 'relative', minutes: 30 }],
  source: null,
  trashedAt: null,
  trashToken: null,
};

/** The completion that the Tasks page starts when a row is checked. */
function completionOf(task: Task) {
  return {
    task,
    completionId: `done-${task.id}`,
    mutationId: `complete-${task.id}`,
    save: () => Promise.resolve(true),
    reopen: () => Promise.resolve(true),
    onExit() {},
  };
}

function tasksByKey(...tasks: Task[]) {
  return new Map(tasks.map((task) => [taskKey(task), task]));
}

/**
 * One local store with `tasks` accepted, and the task view of the Tasks page
 * after the queued `commands`.
 */
async function completionStore(name: string, tasks: readonly Task[]) {
  const local = await openLocalStore(
    origin,
    createBackend(`completion-${name}`).options(),
  );
  await local.applyRemoteChanges(
    'owner',
    'workspace',
    tasks.map((task) => ({
      taskRecord: { kind: 'task', task },
      file: null,
      purgedFileId: null,
    })),
    '1',
    2,
  );
  const instant = Date.parse('2026-12-04T10:00:00Z');
  const zone = () => 'UTC';
  return {
    local,
    enqueue: (command: TaskQueueEntry['command']) =>
      local.tasks.enqueue('owner', 'workspace', command),
    async view() {
      const {
        tasks: cached,
        completions,
        queue,
      } = await local.tasks.readView('owner', 'workspace');
      const projected = await tasksWithPending(
        cached,
        completions,
        queue,
        'owner',
        'workspace',
        'owner',
        zone,
        instant,
      );
      return {
        ...projected,
        queue,
        today: rowsForList(
          'today',
          projected.tasks,
          projected.completions,
          'owner',
          instant,
          zone,
        ).map(({ task }) => task.id),
      };
    },
  };
}

await test('a checked task row saves at once and each row has its own pause and exit', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const feedback = createCompletionFeedback(
    () => {},
    () => false,
  );
  const saved = Promise.withResolvers<boolean>();
  let started = false;
  let exits = 0;
  const first = feedback.start({
    ...completionOf(completionTask),
    save() {
      started = true;
      return saved.promise;
    },
    onExit: () => exits++,
  });
  assert.ok(started);
  assert.equal(
    feedback.attempts.get(taskKey(completionTask))?.phase,
    'checked',
  );
  const pendingNotice = feedback.notice;
  assert.equal(pendingNotice, undefined);
  const stored: Task = { ...completionTask, state: 'completed', revision: 2 };
  assert.deepEqual(
    tasksDuringCompletion(tasksByKey(stored), feedback.attempts),
    [completionTask],
  );
  t.mock.timers.tick(100);
  const other = {
    ...completionTask,
    id: 'other',
    title: 'Check the drawing scale',
  };
  await feedback.start(completionOf(other));
  saved.resolve(true);
  await first;
  assert.equal(feedback.notice?.task, other);
  t.mock.timers.tick(completionPauseMs - 101);
  assert.equal(exits, 0);
  t.mock.timers.tick(1);
  assert.equal(exits, 1);
  assert.equal(
    feedback.attempts.get(taskKey(completionTask))?.phase,
    'leaving',
  );
  assert.equal(feedback.attempts.get(taskKey(other))?.phase, 'checked');
  t.mock.timers.tick(200);
  assert.equal(feedback.attempts.get(taskKey(completionTask))?.phase, 'hidden');
  assert.deepEqual(
    tasksDuringCompletion(tasksByKey(completionTask), feedback.attempts),
    [],
  );
  feedback.observe(tasksByKey(stored), () => undefined);
  assert.ok(!feedback.attempts.has(taskKey(completionTask)));
  feedback.clear();
});

await test('reduced motion keeps the completion pause and Undo restores a row without an entrance animation', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const feedback = createCompletionFeedback(
    () => {},
    () => true,
  );
  await feedback.start(completionOf(completionTask));
  const attempt = feedback.notice;
  assert.ok(attempt);
  t.mock.timers.tick(completionPauseMs - 1);
  assert.equal(attempt.phase, 'checked');
  t.mock.timers.tick(1);
  assert.equal(attempt.phase, 'hidden');
  assert.ok(await feedback.undo(attempt, 'undo'));
  assert.equal(feedback.notice, undefined);
  assert.equal(attempt.phase, 'restoring');
  assert.equal(attempt.animateReturn, false);
  feedback.clear();
});

await test('a task reopened in another tab stays visible after the completion pause', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const feedback = createCompletionFeedback(
    () => {},
    () => false,
  );
  await feedback.start(completionOf(completionTask));
  const reopened = { ...completionTask, revision: 3 };
  t.mock.timers.tick(completionPauseMs);
  t.mock.timers.tick(200);
  feedback.observe(tasksByKey(reopened), () => undefined);
  assert.deepEqual(
    tasksDuringCompletion(tasksByKey(reopened), feedback.attempts),
    [reopened],
  );
  assert.equal(feedback.notice, undefined);
});

await test('leaving Tasks clears the completion timers and keeps the queued completion', async (t) => {
  const store = await completionStore('leave', [completionTask]);
  try {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const saved = Promise.withResolvers<boolean>();
    const refresh = t.mock.fn();
    const onExit = t.mock.fn();
    const feedback = createCompletionFeedback(refresh, () => false);
    const marking = feedback.start({
      ...completionOf(completionTask),
      async save() {
        await saved.promise;
        await store.enqueue({
          operation: 'completeTask',
          taskId: completionTask.id,
          body: {
            mutationId: 'complete-task',
            deviceId: 'device',
            seenRevision: 1,
            occurrenceId: completionTask.occurrenceId,
            completionId: 'done-task',
          },
        });
        return true;
      },
      onExit,
    });
    feedback.clear();
    t.mock.timers.tick(completionPauseMs);
    saved.resolve(true);
    assert.ok(await marking);
    assert.equal(onExit.mock.callCount(), 0);
    assert.equal(refresh.mock.callCount(), 1);
    assert.equal(feedback.attempts.size, 0);
    assert.equal(feedback.notice, undefined);
    const view = await store.view();
    assert.deepEqual(
      view.queue.map(({ command }) => command.operation),
      ['completeTask'],
    );
    assert.deepEqual(view.today, []);
  } finally {
    t.mock.timers.reset();
    await store.local.close();
  }
});

await test('Undo after an offline completion queues the reopen after it and restores the exact occurrence', async () => {
  const task: Task = {
    ...completionTask,
    repeat: {
      pattern: { frequency: 'daily' },
      interval: 1,
      anchor: '2026-12-04',
    },
  };
  const earlier = { ...completionTask, id: 'earlier', position: 'a' };
  const later = { ...completionTask, id: 'later', position: 'c' };
  const tasks = [earlier, task, later];
  const body = {
    completionId: 'done-task',
    seenRevision: 1,
    deviceId: 'device',
  };
  const complete = (mutationId = 'complete-task') =>
    ({
      operation: 'completeTask',
      taskId: task.id,
      body: { ...body, mutationId, occurrenceId: task.occurrenceId },
    }) as const;
  const reopen = (mutationId: string, seen = body) =>
    ({
      operation: 'reopenTask',
      taskId: task.id,
      body: { ...seen, mutationId },
    }) as const;

  const store = await completionStore('undo', tasks);
  try {
    const original = await store.view();
    assert.deepEqual(original.today.toSorted(), ['earlier', 'later', 'task']);
    const saved = Promise.withResolvers<boolean>();
    const feedback = createCompletionFeedback(
      () => {},
      () => false,
    );
    const marking = feedback.start({
      ...completionOf(task),
      async save() {
        await saved.promise;
        await store.enqueue(complete());
        return true;
      },
      async reopen(mutationId) {
        await store.enqueue(reopen(mutationId));
        return true;
      },
    });
    const attempt = feedback.attempts.get(taskKey(task));
    assert.ok(attempt);
    // A second click queues Undo after the save that is still pending.
    const restoring = feedback.undo(attempt, 'undo');
    assert.equal(attempt.phase, 'restoring');
    assert.equal(await feedback.undo(attempt, 'duplicate'), false);
    assert.deepEqual((await store.view()).queue, []);
    saved.resolve(true);
    await marking;
    assert.ok(await restoring);
    const restored = await store.view();
    assert.deepEqual(
      restored.queue.map(({ command }) => command.operation),
      ['completeTask', 'reopenTask'],
    );
    assert.deepEqual(restored.completions, []);
    // The store keeps its own order. The rows of the page are compared below.
    assert.deepEqual(
      restored.tasks.toSorted((left, right) => left.id.localeCompare(right.id)),
      [earlier, later, { ...task, revision: 3 }],
    );
    assert.deepEqual(restored.today, original.today);
    feedback.observe(tasksByKey(...restored.tasks), () => undefined);
    assert.equal(feedback.attempts.size, 0);
  } finally {
    await store.local.close();
  }

  // Undo of the next occurrence keeps the earlier completion.
  const nextStore = await completionStore('undo-next', tasks);
  try {
    await nextStore.enqueue(complete());
    const next = (await nextStore.view()).tasks.find(
      ({ id }) => id === task.id,
    );
    assert.equal(next?.due?.date, '2026-12-05');
    assert.ok(next);
    const nextBody = {
      ...body,
      completionId: 'done-next',
      seenRevision: next.revision,
    };
    await nextStore.enqueue({
      operation: 'completeTask',
      taskId: task.id,
      body: {
        ...nextBody,
        mutationId: 'next',
        occurrenceId: next.occurrenceId,
      },
    });
    await nextStore.enqueue(reopen('undo-next', nextBody));
    const restoredNext = await nextStore.view();
    assert.deepEqual(
      restoredNext.completions.map(({ id }) => id),
      [body.completionId],
    );
    assert.deepEqual(
      restoredNext.tasks.find(({ id }) => id === task.id),
      { ...next, revision: next.revision + 2 },
    );

    // An offline edit of the next occurrence stays when the completion is undone.
    const editStore = await completionStore('undo-edit', tasks);
    try {
      await editStore.enqueue(complete());
      const due = { date: '2026-12-08', time: '10:00' };
      const editedOccurrenceId = 'de69c6f5-31a7-4b6c-979b-c41e2ccb65bf';
      await editStore.enqueue({
        operation: 'updateTask',
        taskId: task.id,
        body: {
          deviceId: body.deviceId,
          mutationId: editedOccurrenceId,
          seenRevision: next.revision,
          command: { kind: 'edit', fields: { due, title: 'Saved offline' } },
        },
      });
      await editStore.enqueue(reopen('reopen-after-edit'));
      const restoredEdit = await editStore.view();
      assert.deepEqual(restoredEdit.completions, []);
      const edited = restoredEdit.tasks.find(({ id }) => id === task.id);
      assert.deepEqual(edited?.due, due);
      assert.equal(edited?.occurrenceId, editedOccurrenceId);
      assert.equal(edited?.title, 'Saved offline');
    } finally {
      await editStore.local.close();
    }

    // Edits that end on the next due date reopen the next occurrence.
    const legacyStore = await completionStore('undo-legacy', tasks);
    try {
      await legacyStore.enqueue(complete());
      const legacyEdits = [
        { repeat: null },
        { due: { date: '2026-12-08', time: '10:00' } },
        { due: next.due },
      ];
      for (const [offset, fields] of legacyEdits.entries())
        await legacyStore.enqueue({
          operation: 'updateTask',
          taskId: task.id,
          body: {
            deviceId: body.deviceId,
            mutationId: `legacy-edit-${String(offset)}`,
            seenRevision: next.revision + offset,
            command: { kind: 'edit', fields },
          },
        });
      await legacyStore.enqueue(reopen('reopen-after-legacy-edit'));
      const reopenedLegacy = (await legacyStore.view()).tasks.find(
        ({ id }) => id === task.id,
      );
      assert.deepEqual(reopenedLegacy?.due, next.due);
      assert.equal(reopenedLegacy?.occurrenceId, next.occurrenceId);
    } finally {
      await legacyStore.local.close();
    }
  } finally {
    await nextStore.local.close();
  }
});
