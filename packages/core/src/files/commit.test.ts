/**
 * The rules of `commitChangeset`, against an in-memory workspace.
 *
 * The fake store below keeps the parts of accepted state that the use case
 * reads and writes. It performs no permission check and no path uniqueness
 * check of its own, so every outcome here comes from the use case. The
 * PostgreSQL rules that only storage can enforce have no test here.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { verifyActor, type Actor, type Role } from '../identity/actor.ts';
import { commitChangeset, maxFilesPerChangeset } from './commit.ts';
import { contentDigest } from './digest.ts';
import { answeredRevisions } from './held-saves.ts';
import type { ReadOnlyFolder } from './read-only.ts';
import { isReplayedOutcome } from './replay.ts';
import type {
  AcceptedChangeset,
  AcceptedInput,
  ChangesetInput,
  ContentRef,
  DomainErrorCode,
  Result,
  RevisionInput,
  SupersededHead,
} from './model.ts';
import { fail, ok } from './model.ts';
import { restoreFile } from './trash.ts';
import type {
  AppliedDocument,
  DeletedFilePage,
  DocumentService,
  FilePage,
  FileRecord,
  MutationReceipt,
  PageRequest,
  RevisionRecord,
  StoredSave,
  WorkspaceStore,
  WorkspaceTransaction,
} from './ports.ts';

const workspaceId = 'w0000000-0000-4000-8000-000000000001';
const accountId = 'a0000000-0000-4000-8000-000000000001';

/** A verified actor with the given actions in the test workspace. */
function actorWith(actions: readonly ('read' | 'write')[]): Actor {
  const built = verifyActor(accountId, [{ workspaceId, actions }]);
  if (!built.ok) throw new Error('the test actor was rejected');
  return built.value;
}

/** One stored revision of the fake workspace. */
type StoredRevision = RevisionRecord;

/** The accepted state that the use case reads. */
class FakeWorkspace {
  readonly roles = new Map<string, Role>();
  readonly files = new Map<string, FileRecord>();
  readonly revisions = new Map<string, StoredRevision>();
  readonly receipts = new Map<string, MutationReceipt>();
  readonly saves = new Map<string, StoredSave>();
  readonly purged = new Set<string>();
  /** Every call of `onFilesDeleted`, so a test can prove that it ran. */
  readonly deletions: string[][] = [];
  /** The folders that apps can only read. */
  readonly marks: ReadOnlyFolder[] = [];
  /** Every changeset that reached `accept`. */
  readonly accepted: AcceptedInput[] = [];
  /** The document of each note, as the fake service encodes it. */
  readonly documents = new Map<string, { bytes: Uint8Array; epoch: number }>();
  cursor = 0;
  /** A domain failure that the next `accept` returns instead of writing. */
  refuse: Result<AcceptedChangeset> | null = null;
}

/** Builds the store port over one fake workspace. */
function fakeStore(state: FakeWorkspace): WorkspaceStore {
  const transaction = (actor: Actor): WorkspaceTransaction => ({
    readOnlyFolders: () => Promise.resolve(state.marks),
    addReadOnlyFolders: () => Promise.resolve(),
    removeReadOnlyFolders: () => Promise.resolve(),
    filesBelow: () => Promise.resolve(new Map()),
    folderLinks: () => ({
      list: () => Promise.resolve([]),
      follow: () => Promise.resolve(),
    }),
    tasks: () => {
      throw new Error('Unexpected task access.');
    },
    search: () => Promise.resolve([]),
    dailyNoteSettings: () => Promise.resolve(null),
    saveDailyNoteSettings: () => Promise.resolve(),
    templateSettings: () => Promise.resolve(null),
    favorites: () => Promise.resolve({ items: [], batches: [] }),
    saveFavorites: () => Promise.resolve(),
    foldersWithoutNote: () => Promise.resolve([]),
    saveTemplateSettings: () => Promise.resolve(),
    backlinks: () => Promise.resolve([]),
    tags: () => Promise.resolve([]),
    taggedNotes: () => Promise.resolve([]),
    notesToRead: () => Promise.resolve(0),
    unreadNotes: () => Promise.resolve([]),
    isAcceptedRevision: () => Promise.resolve(false),
    role: () => Promise.resolve(state.roles.get(actor.accountId) ?? null),
    archiveImports: () => {
      throw new Error('No archive import is expected.');
    },
    tagRenames: () => {
      throw new Error('No archive import is expected.');
    },
    receipt: (mutationId: string, id: string) =>
      Promise.resolve(state.receipts.get(`${id}:${mutationId}`) ?? null),
    documents: (fileIds: readonly string[]) =>
      Promise.resolve(
        new Map(
          fileIds.flatMap((fileId) => {
            const document = state.documents.get(fileId);
            return document === undefined ? [] : [[fileId, document] as const];
          }),
        ),
      ),
    heads: (fileIds: readonly string[]) =>
      Promise.resolve(
        new Map(
          fileIds.map((fileId) => [
            fileId,
            state.files.get(fileId)?.headRevisionId ?? null,
          ]),
        ),
      ),
    headStates: (fileIds: readonly string[]) =>
      Promise.resolve(
        new Map(
          fileIds.flatMap((fileId) => {
            const file = state.files.get(fileId);
            if (file === undefined || file.headRevisionId === null) return [];
            return [
              [
                fileId,
                {
                  revisionId: file.headRevisionId,
                  kind: file.kind,
                  path: file.path,
                  deleted: file.deleted,
                },
              ] as const,
            ];
          }),
        ),
      ),
    revisionPaths: (ids: readonly string[]) =>
      Promise.resolve(
        new Map(
          ids.flatMap((id) => {
            const revision = state.revisions.get(id);
            return revision === undefined ? [] : [[id, revision.path] as const];
          }),
        ),
      ),
    parents: (ids: readonly string[]) =>
      Promise.resolve(
        new Map(
          ids.flatMap((id) => {
            const revision = state.revisions.get(id);
            return revision === undefined ? [] : [[id, revision.fileId]];
          }),
        ),
      ),
    storedSaves: (ids: readonly string[]) =>
      Promise.resolve(
        new Map(
          ids.flatMap((revisionId) => {
            const save = state.saves.get(revisionId);
            return save === undefined ? [] : [[revisionId, save] as const];
          }),
        ),
      ),
    purgedFiles: (fileIds: readonly string[]) =>
      Promise.resolve(fileIds.filter((fileId) => state.purged.has(fileId))),
    listFiles: (page: PageRequest): Promise<FilePage> =>
      Promise.resolve({
        files: [...state.files.values()]
          .filter((file) => !file.deleted)
          .slice(0, page.limit),
        nextCursor: null,
      }),
    listDeletedFiles: (page: PageRequest): Promise<DeletedFilePage> =>
      Promise.resolve({
        files: [...state.files.values()]
          .filter((file) => file.deleted && file.headRevisionId !== null)
          .slice(0, page.limit)
          .map((file) => ({
            fileId: file.fileId,
            path: file.path,
            kind: file.kind,
            headRevisionId: file.headRevisionId ?? '',
            createdAt: file.createdAt,
            deletedAt: file.updatedAt,
          })),
        nextCursor: null,
      }),
    takenPaths: (paths: readonly string[]) =>
      Promise.resolve(
        paths.filter((path) =>
          [...state.files.values()].some(
            (file) => !file.deleted && file.path === path,
          ),
        ),
      ),
    file: (fileId: string) => Promise.resolve(state.files.get(fileId) ?? null),
    snapshotRevisions: () => Promise.resolve(null),
    revision: (revisionId: string) =>
      Promise.resolve(state.revisions.get(revisionId) ?? null),
    accept: (
      writer: Actor,
      input: AcceptedInput,
      digest: string,
      superseded: readonly SupersededHead[] = [],
    ): Promise<Result<AcceptedChangeset>> => {
      if (state.refuse !== null) return Promise.resolve(state.refuse);
      state.accepted.push(input);
      state.cursor += 1;
      // The documents of the changeset commit with its revisions, so a later
      // save in the same test reads what this one accepted.
      for (const document of input.documents)
        state.documents.set(document.fileId, {
          bytes: document.bytes,
          epoch: document.epoch,
        });
      for (const revision of input.revisions) {
        state.revisions.set(revision.id, {
          revisionId: revision.id,
          fileId: revision.fileId,
          path: revision.path,
          kind: revision.content.kind === 'markdown' ? 'note' : 'attachment',
          deleted: revision.deleted,
          parents: [...revision.parents],
          digest: revision.content.digest,
          size:
            revision.content.kind === 'markdown'
              ? revision.content.text.length
              : 0,
          text:
            revision.content.kind === 'markdown' ? revision.content.text : null,
          objectId:
            revision.content.kind === 'attachment'
              ? revision.content.objectId
              : null,
          message: revision.message,
          restoredFrom: revision.restoredFrom,
          clientTime: revision.clientTime,
          serverTime: '2026-09-06T10:00:00.000Z',
          document:
            input.documents.find(
              (document) => document.fileId === revision.fileId,
            )?.bytes ?? null,
          epoch:
            input.documents.find(
              (document) => document.fileId === revision.fileId,
            )?.epoch ?? null,
          merged: input.documents.some(
            (document) =>
              document.fileId === revision.fileId && document.merged,
          ),
        });
        state.files.set(revision.fileId, {
          fileId: revision.fileId,
          path: revision.path,
          kind: revision.content.kind === 'markdown' ? 'note' : 'attachment',
          headRevisionId: revision.id,
          deleted: revision.deleted,
          createdAt: '2026-09-06T10:00:00.000Z',
          updatedAt: '2026-09-06T10:00:00.000Z',
        });
      }
      const written = input.revisions.map((revision) => ({
        revisionId: revision.id,
        fileId: revision.fileId,
        parents: [...revision.parents],
        path: revision.path,
        deleted: revision.deleted,
        digest: revision.content.digest,
        size:
          revision.content.kind === 'markdown'
            ? revision.content.text.length
            : 0,
        actorAccountId: writer.accountId,
        serverTime: '2026-09-06T10:00:00.000Z',
        message: revision.message,
        epoch:
          input.documents.find(
            (document) => document.fileId === revision.fileId,
          )?.epoch ?? null,
        acceptedState:
          input.documents.find(
            (document) => document.fileId === revision.fileId,
          )?.state ?? null,
        merged: input.documents.some(
          (document) => document.fileId === revision.fileId && document.merged,
        ),
      }));
      const cursor = String(state.cursor);
      for (const save of written)
        state.saves.set(save.revisionId, {
          ...save,
          cursor,
          appAccess: input.appAccess,
        });
      const revisions = answeredRevisions(input.held, written);
      const outcome: AcceptedChangeset = {
        mutationId: input.mutationId,
        revisionIds: revisions.map((revision) => revision.revisionId),
        cursor,
        revisions,
        superseded: superseded.map((entry) => ({ ...entry })),
        ...(input.appAccess === undefined
          ? {}
          : { appAccess: input.appAccess }),
      };
      state.receipts.set(`${writer.accountId}:${input.mutationId}`, {
        digest,
        outcome,
      });
      return Promise.resolve(ok(outcome));
    },
    onFilesDeleted: (fileIds: readonly string[]) => {
      state.deletions.push([...fileIds]);
      return Promise.resolve();
    },
    listHistory: () => Promise.resolve({ revisions: [], nextCursor: null }),
    previewPurge: () =>
      Promise.resolve(
        ok({
          fileIds: [],
          revisionIds: [],
          contentDigests: [],
          attachmentObjectIds: [],
          blockingReferences: [],
          dependentRevisionCount: 0,
          reclaimableBytes: 0,
          canPurge: true,
        }),
      ),
    purgeFiles: () =>
      Promise.resolve(
        ok({
          mutationId: '',
          purgedFileIds: [],
          purgedRevisionIds: [],
          reclaimedBytes: 0,
        }),
      ),
    startSnapshot: () => Promise.reject(new Error('no snapshot in this test')),
    snapshotPage: () => Promise.resolve(null),
    syncChanges: () =>
      Promise.resolve({ changes: [], highWater: '0', oldestRetained: null }),
    changeSummaries: () =>
      assert.fail('This test does not read change summaries.'),
  });
  return {
    documents: documentService,
    transact: <T>(
      actor: Actor,
      _workspaceId: string,
      run: (tx: WorkspaceTransaction) => Promise<T>,
    ): Promise<T> => run(transaction(actor)),
  };
}

/** A commit reads all head state once while it holds the workspace lock. */
function singleHeadReadStore(
  store: WorkspaceStore,
  reads: string[][],
): WorkspaceStore {
  return {
    ...store,
    transact: (writer, scope, run, options) =>
      store.transact(
        writer,
        scope,
        (tx) => {
          let read = false;
          return run({
            ...tx,
            headStates: (fileIds) => {
              assert.equal(
                read,
                false,
                'a commit repeats its locked head read',
              );
              read = true;
              reads.push([...fileIds]);
              return tx.headStates(fileIds);
            },
          });
        },
        options,
      ),
  };
}

/** A workspace whose single member holds the given role. */
function workspaceWith(role: Role): FakeWorkspace {
  const state = new FakeWorkspace();
  state.roles.set(accountId, role);
  return state;
}

let counter = 0;

/** A distinct identifier for a test record. */
function id(prefix: string): string {
  counter += 1;
  return `${prefix}0000000-0000-4000-8000-${String(counter).padStart(12, '0')}`;
}

/**
 * The bytes of one text, as the fake document service encodes a document.
 *
 * The encoding keeps every code unit, including a lone surrogate, so a test
 * can prove that the workspace refuses text that is not well formed.
 */
const bytesOf = (text: string): Uint8Array =>
  new TextEncoder().encode(JSON.stringify(text));

/** The text of one encoded document. */
function textOf(bytes: Uint8Array): string {
  const value: unknown = JSON.parse(new TextDecoder().decode(bytes));
  return typeof value === 'string' ? value : '';
}

/**
 * The text work of one save.
 *
 * The fake document service below holds a document as the bytes of its text,
 * and an update as the whole text that the save produces. `seen` is the text
 * that the device had when it saved, so a test states unseen work by giving a
 * `seen` that differs from the stored text.
 */
function content(text: string, seen = text, epoch = 1): ContentRef {
  return {
    kind: 'markdown',
    document: {
      work: { kind: 'update', update: bytesOf(text) },
      epoch,
      observed: bytesOf(seen),
    },
  };
}

/** A save that carries no text work, which is how a deletion states its state. */
function seenOnly(seen: string, epoch = 1): ContentRef {
  return {
    kind: 'markdown',
    document: { work: { kind: 'none' }, epoch, observed: bytesOf(seen) },
  };
}

/**
 * A document service over plain text.
 *
 * It keeps the shape of the real one: an update applies to a document, the
 * observed state of a document is its own bytes, and coverage is whether the
 * device had seen exactly the stored document. The real merge behaviour is
 * proved in `packages/note-document`.
 */
let documentRefusal: DomainErrorCode | null = null;

const documentService: DocumentService = {
  start: (text: string) => bytesOf(text),
  apply: (_document: Uint8Array, update: Uint8Array) => {
    if (documentRefusal !== null) return fail(documentRefusal);
    const text = textOf(update);
    const applied: AppliedDocument = {
      bytes: update,
      text,
      state: update,
    };
    return ok(applied);
  },
  editRanges: () => {
    throw new Error('Range edits are not used here.');
  },
  replaceText: (_document: Uint8Array, text: string) =>
    ok({ bytes: bytesOf(text), text, state: bytesOf(text) }),
  observe: (document: Uint8Array) => document,
  stateVector: (document: Uint8Array) => document,
  delta: (document: Uint8Array) => document,
  readText: (document: Uint8Array) => ok(textOf(document)),
  covers: (observed: Uint8Array, document: Uint8Array) =>
    ok(
      observed.byteLength === document.byteLength &&
        observed.every((value, index) => value === document[index]),
    ),
};

/** One revision with test defaults. */
async function revision(
  seed: Partial<RevisionInput> & { fileId: string; path: string },
): Promise<RevisionInput> {
  return {
    id: seed.id ?? id('r'),
    fileId: seed.fileId,
    parents: seed.parents ?? [],
    path: seed.path,
    deleted: seed.deleted ?? false,
    content: seed.content ?? content(`# ${seed.path}\n`),
    clientTime: seed.clientTime ?? '2026-09-06T10:00:00.000Z',
    message: seed.message ?? null,
    restoredFrom: seed.restoredFrom ?? null,
  };
}

/** One changeset with test defaults. */
function changeset(
  revisions: readonly RevisionInput[],
  overrides: Partial<ChangesetInput> = {},
): ChangesetInput {
  return {
    workspaceId,
    mutationId: overrides.mutationId ?? id('m'),
    deviceId: overrides.deviceId ?? 'device-1',
    expectedHeads:
      overrides.expectedHeads ??
      Object.fromEntries(revisions.map((entry) => [entry.fileId, null])),
    revisions,
  };
}

/** The accepted outcome, or a clear failure. */
function accepted(result: Result<AcceptedChangeset>): AcceptedChangeset {
  if (!result.ok)
    assert.fail(`the changeset was rejected: ${result.error.code}`);
  return result.value;
}

/** The domain failure, or a clear failure. */
function rejected(result: Result<AcceptedChangeset>): {
  code: string;
  fileIds: readonly string[];
} {
  if (result.ok) assert.fail('the changeset was accepted');
  return result.error;
}

await test('an editor creates a file and the head advances', async () => {
  const state = workspaceWith('owner');
  const store = fakeStore(state);
  const actor = actorWith(['read', 'write']);
  const first = await revision({ fileId: id('f'), path: 'notes/one.md' });
  const outcome = accepted(
    await commitChangeset(store, actor, changeset([first]), 'digest-1'),
  );
  assert.deepEqual(outcome.revisionIds, [first.id]);
  assert.equal(state.files.get(first.fileId)?.headRevisionId, first.id);
  assert.equal(state.deletions.length, 0);
});

await test('a replay with the same digest returns the stored outcome after the head moved', async () => {
  const state = workspaceWith('owner');
  const store = fakeStore(state);
  const actor = actorWith(['read', 'write']);
  const fileId = id('f');
  const first = await revision({ fileId, path: 'notes/one.md' });
  const input = changeset([first]);
  const outcome = accepted(
    await commitChangeset(store, actor, input, 'digest-1'),
  );
  assert.equal(isReplayedOutcome(outcome), false);

  // Another device advances the head before the retry arrives.
  const second = await revision({
    fileId,
    path: 'notes/one.md',
    parents: [first.id],
  });
  accepted(
    await commitChangeset(
      store,
      actor,
      changeset([second], { expectedHeads: { [fileId]: first.id } }),
      'digest-2',
    ),
  );

  const replay = accepted(
    await commitChangeset(store, actor, input, 'digest-1'),
  );
  assert.deepEqual(replay, outcome);
  // The replay is marked, so a caller can act on new commits alone.
  assert.equal(isReplayedOutcome(replay), true);
  // The replay wrote nothing: the head still names the newer revision.
  assert.equal(state.files.get(fileId)?.headRevisionId, second.id);
  assert.equal(state.accepted.length, 2);
});

await test('the same mutation identity with another body is refused', async () => {
  const state = workspaceWith('owner');
  const store = fakeStore(state);
  const actor = actorWith(['read', 'write']);
  const fileId = id('f');
  const input = changeset([await revision({ fileId, path: 'notes/one.md' })]);
  accepted(await commitChangeset(store, actor, input, 'digest-1'));
  const changed = {
    ...input,
    revisions: [await revision({ fileId, path: 'notes/other.md' })],
  };
  const failure = rejected(
    await commitChangeset(store, actor, changed, 'digest-other'),
  );
  assert.equal(failure.code, 'mutation_reused');
  assert.deepEqual(failure.fileIds, [fileId]);
  assert.equal(state.accepted.length, 1);
});

await test('a stale save is rebased onto the current head', async () => {
  const state = workspaceWith('owner');
  const store = fakeStore(state);
  const actor = actorWith(['read', 'write']);
  const fileId = id('f');
  const first = await revision({ fileId, path: 'notes/one.md' });
  accepted(await commitChangeset(store, actor, changeset([first]), 'd-1'));
  const second = await revision({
    fileId,
    path: 'notes/one.md',
    parents: [first.id],
  });
  accepted(
    await commitChangeset(
      store,
      actor,
      changeset([second], { expectedHeads: { [fileId]: first.id } }),
      'd-2',
    ),
  );
  const stale = await revision({
    fileId,
    path: 'notes/one.md',
    parents: [first.id],
  });
  const result = accepted(
    await commitChangeset(
      store,
      actor,
      changeset([stale], { expectedHeads: { [fileId]: first.id } }),
      'd-3',
    ),
  );
  assert.deepEqual(result.revisions[0]?.parents, [second.id]);
  assert.deepEqual(state.revisions.get(stale.id)?.parents, [second.id]);
  assert.equal(state.files.get(fileId)?.headRevisionId, stale.id);
  // The later save still wins, and the answer says which head it passed, so
  // the client can tell the person where the other text went.
  assert.deepEqual(result.superseded, [
    {
      fileId,
      previousHeadRevisionId: second.id,
      acceptedRevisionId: stale.id,
    },
  ]);
});

await test('a save on the current head reports no superseded head', async () => {
  const state = workspaceWith('owner');
  const store = fakeStore(state);
  const actor = actorWith(['read', 'write']);
  const fileId = id('f');
  const first = await revision({ fileId, path: 'notes/one.md' });
  const result = accepted(
    await commitChangeset(store, actor, changeset([first]), 'd-1'),
  );
  assert.deepEqual(result.superseded, []);
});

await test('strict preconditions accept current heads and keep receipt replay', async () => {
  const state = workspaceWith('owner');
  const store = fakeStore(state);
  const actor = actorWith(['read', 'write']);
  const fileId = id('f');
  const first = await revision({ fileId, path: 'notes/strict.md' });
  accepted(await commitChangeset(store, actor, changeset([first]), 'd-1'));
  const next = await revision({
    fileId,
    path: first.path,
    parents: [first.id],
  });
  const input = changeset([next], { expectedHeads: { [fileId]: first.id } });
  const outcome = accepted(
    await commitChangeset(store, actor, input, 'd-2', 'strict'),
  );
  assert.deepEqual(outcome.superseded, []);
  assert.deepEqual(outcome.revisions[0]?.parents, [first.id]);
  // The head now differs from the precondition, but this mutation is a replay.
  assert.deepEqual(
    accepted(await commitChangeset(store, actor, input, 'd-2', 'strict')),
    outcome,
  );
  assert.equal(state.accepted.length, 2);
  assert.equal(
    rejected(await commitChangeset(store, actor, input, 'other', 'strict'))
      .code,
    'mutation_reused',
  );
});

await test('strict preconditions refuse a moved head before document work or any write', async () => {
  const state = workspaceWith('owner');
  const store = fakeStore(state);
  const actor = actorWith(['read', 'write']);
  const left = await revision({ fileId: id('f'), path: 'notes/left.md' });
  const right = await revision({ fileId: id('f'), path: 'notes/right.md' });
  accepted(
    await commitChangeset(store, actor, changeset([left, right]), 'd-1'),
  );
  const current = await revision({
    fileId: right.fileId,
    path: right.path,
    parents: [right.id],
  });
  accepted(
    await commitChangeset(
      store,
      actor,
      changeset([current], { expectedHeads: { [right.fileId]: right.id } }),
      'd-2',
    ),
  );
  const revisions = [
    await revision({
      fileId: left.fileId,
      path: left.path,
      parents: [left.id],
    }),
    await revision({
      fileId: right.fileId,
      path: right.path,
      parents: [right.id],
    }),
  ];
  const input = changeset(revisions, {
    expectedHeads: { [left.fileId]: left.id, [right.fileId]: right.id },
  });
  const before = structuredClone(state);
  let documentReads = 0;
  const guarded: WorkspaceStore = {
    ...store,
    transact: (writer, scope, run, options) =>
      store.transact(
        writer,
        scope,
        (tx) =>
          run({
            ...tx,
            documents: (fileIds) => {
              documentReads += 1;
              return tx.documents(fileIds);
            },
          }),
        options,
      ),
  };
  const failure = rejected(
    await commitChangeset(guarded, actor, input, 'd-3', 'strict'),
  );
  assert.deepEqual(failure, { code: 'stale_head', fileIds: [right.fileId] });
  assert.equal(documentReads, 0);
  assert.deepEqual(structuredClone(state), before);
});

await test('new text for a note in Trash is refused until a restore', async () => {
  const { state, store, actor, first, tombstone, send, head, restore } =
    await trashedNote();
  const typed = await revision({
    fileId: first.fileId,
    path: first.path,
    parents: [first.id],
    content: content('the words and more', 'the words'),
  });
  const input = changeset([typed], {
    expectedHeads: { [first.fileId]: first.id },
  });
  const before = structuredClone(state);
  assert.deepEqual(
    rejected(await commitChangeset(store, actor, input, input.mutationId)),
    { code: 'in_trash', fileIds: [first.fileId] },
  );
  assert.deepEqual(structuredClone(state), before);

  await send(tombstone, restore(tombstone));
  accepted(await commitChangeset(store, actor, input, input.mutationId));
  assert.deepEqual(head(), {
    deleted: false,
    text: 'the words and more',
    restoredFrom: null,
  });
});

await test('new text goes with the restore of its note, and not after a late one', async () => {
  const { store, actor, tombstone, send, head, restore } = await trashedNote();
  const more = { content: content('the words and more', 'the words') };
  const { last } = await send(tombstone, restore(tombstone), [more]);
  assert.equal(head().text, 'the words and more');
  const { last: again } = await send(last, {
    deleted: true,
    content: seenOnly('the words and more'),
  });

  const late = await revision({
    fileId: tombstone.fileId,
    path: tombstone.path,
    parents: [tombstone.id],
    content: content('the words, late', 'the words'),
    ...restore(tombstone),
  });
  const input = changeset([late], {
    expectedHeads: { [tombstone.fileId]: tombstone.id },
  });
  const refused = await commitChangeset(store, actor, input, 'late');
  assert.equal(rejected(refused).code, 'in_trash');
  assert.notEqual(again.id, tombstone.id);
  assert.equal(head().deleted, true);
});

await test('a save with no text work leaves a note in Trash', async () => {
  // A rename carries no text work, so it does not bring the note back. The note
  // stays where the person put it.
  const state = workspaceWith('owner');
  const store = fakeStore(state);
  const actor = actorWith(['read', 'write']);
  const fileId = id('f');
  const first = await revision({ fileId, path: 'notes/one.md' });
  accepted(await commitChangeset(store, actor, changeset([first]), 'd-1'));
  const startText = '# notes/one.md\n';
  const tombstone = await revision({
    fileId,
    path: 'notes/one.md',
    parents: [first.id],
    deleted: true,
    content: seenOnly(startText),
  });
  accepted(
    await commitChangeset(
      store,
      actor,
      changeset([tombstone], { expectedHeads: { [fileId]: first.id } }),
      'd-2',
    ),
  );
  const renamed = await revision({
    fileId,
    path: 'notes/renamed.md',
    parents: [first.id],
    content: seenOnly(startText),
  });
  accepted(
    await commitChangeset(
      store,
      actor,
      changeset([renamed], { expectedHeads: { [fileId]: first.id } }),
      'd-3',
    ),
  );
  assert.equal(state.files.get(fileId)?.deleted, true);
});

/** A note that a device saw in Trash, and what later requests make of it. */
async function trashedNote() {
  const state = workspaceWith('owner');
  const store = fakeStore(state);
  const actor = actorWith(['read', 'write']);
  const fileId = id('f');
  const path = 'notes/one.md';
  const text = 'the words';
  const send = async (
    parent: RevisionInput | null,
    seed: Partial<RevisionInput>,
    after: readonly Partial<RevisionInput>[] = [],
  ) => {
    const base = { fileId, path, content: seenOnly(text) };
    const revisions: RevisionInput[] = [];
    let last = parent;
    for (const one of [seed, ...after]) {
      const parents = last === null ? [] : [last.id];
      last = await revision({ ...base, parents, ...one });
      revisions.push(last);
    }
    const input = changeset(revisions, {
      expectedHeads: { [fileId]: parent?.id ?? null },
    });
    accepted(await commitChangeset(store, actor, input, input.mutationId));
    return { input, last: last ?? assert.fail('The request is empty.') };
  };
  const { last: first } = await send(null, { content: content(text) });
  const { last: tombstone } = await send(first, { deleted: true });
  const head = () => {
    const { headRevisionId, deleted } =
      state.files.get(fileId) ?? assert.fail('The note is gone.');
    const stored = state.revisions.get(headRevisionId ?? '');
    return { deleted, text: stored?.text, restoredFrom: stored?.restoredFrom };
  };
  const live = { deleted: false, text, restoredFrom: null };
  const restore = (from: RevisionInput) => ({ restoredFrom: from.id });
  return { state, store, actor, first, tombstone, send, head, live, restore };
}

await test('a restore brings the note of the named deletion back', async () => {
  const { state, store, actor, tombstone, send, head, live, restore } =
    await trashedNote();
  const { input } = await send(tombstone, restore(tombstone));
  assert.deepEqual(head(), live);

  const before = structuredClone(state);
  accepted(await commitChangeset(store, actor, input, input.mutationId));
  const again = { ...input, mutationId: id('m') };
  accepted(await commitChangeset(store, actor, again, again.mutationId));
  assert.deepEqual(state.files, before.files);
  assert.deepEqual(state.revisions, before.revisions);
});

await test('a restore never undoes a later deletion', async () => {
  const { tombstone, send, head, restore } = await trashedNote();
  const { last } = await send(tombstone, restore(tombstone));
  await send(last, { deleted: true });
  await send(tombstone, restore(tombstone));
  assert.equal(head().deleted, true);
});

await test('a restore never undoes a later deletion of the same request', async () => {
  const { tombstone, send, head, restore } = await trashedNote();
  const deletion = id('r');
  await send(tombstone, restore(tombstone), [
    { id: deletion, deleted: true },
    { parents: [deletion, tombstone.id], ...restore(tombstone) },
  ]);
  assert.equal(head().deleted, true);
});

await test('a restore of a note that is back changes no text', async () => {
  const { tombstone, send, head, live, restore } = await trashedNote();
  await send(tombstone, restore(tombstone));
  await send(tombstone, restore(tombstone));
  assert.deepEqual(head(), live);
});

for (const [name, change, path] of [
  [
    'a late rename',
    async ({ first, send }) => send(first, { path: 'notes/two.md' }),
    'notes/two.md',
  ],
  [
    'a late restore',
    async ({ tombstone, send, restore }) => {
      const { last } = await send(tombstone, restore(tombstone));
      await send(last, { deleted: true });
      await send(tombstone, restore(tombstone));
    },
    'notes/one.md',
  ],
] satisfies readonly [
  string,
  (note: Awaited<ReturnType<typeof trashedNote>>) => Promise<unknown>,
  string,
][])
  await test(`the server restores the text of a note in Trash after ${name}`, async () => {
    const note = await trashedNote();
    const { state, store, actor, first, head, live } = note;
    await change(note);
    assert.equal(head().deleted, true);
    accepted(
      await restoreFile(
        store,
        actor,
        {
          workspaceId,
          fileId: first.fileId,
          revisionId: id('r'),
          ids: {
            mutationId: id('m'),
            deviceId: 'device-1',
            clientTime: first.clientTime,
          },
        },
        'restore',
      ),
    );
    assert.deepEqual(head(), live);
    assert.equal(state.files.get(first.fileId)?.path, path);
  });

await test('one request deletes a note, restores it and renames it', async () => {
  const { first, tombstone, send, head, live } = await trashedNote();
  // Another device deleted the note first, so both deletions are in the chain.
  const own = id('r');
  await send(first, { id: own, deleted: true }, [
    { restoredFrom: own },
    { path: 'notes/two.md' },
  ]);
  assert.notEqual(own, tombstone.id);
  assert.deepEqual(head(), live);
});

await test('a restore cannot bring back a note that is deleted for good', async () => {
  const { state, store, actor, tombstone, head } = await trashedNote();
  state.purged.add(tombstone.fileId);
  const restored = await revision({
    ...tombstone,
    id: id('r'),
    parents: [tombstone.id],
    deleted: false,
    restoredFrom: tombstone.id,
  });
  const input = changeset([restored], {
    expectedHeads: { [tombstone.fileId]: tombstone.id },
  });
  const refused = await commitChangeset(store, actor, input, 'restore');
  assert.equal(rejected(refused).code, 'purged');
  assert.equal(head().deleted, true);
});

await test('a duplicate of accepted work never leaves Trash', async () => {
  // The update repeats work that the document already holds, so it adds
  // nothing and the note stays in Trash.
  const state = workspaceWith('owner');
  const store = fakeStore(state);
  const actor = actorWith(['read', 'write']);
  const fileId = id('f');
  const startText = '# notes/one.md\n';
  const first = await revision({ fileId, path: 'notes/one.md' });
  accepted(await commitChangeset(store, actor, changeset([first]), 'd-1'));
  const tombstone = await revision({
    fileId,
    path: 'notes/one.md',
    parents: [first.id],
    deleted: true,
    content: seenOnly(startText),
  });
  accepted(
    await commitChangeset(
      store,
      actor,
      changeset([tombstone], { expectedHeads: { [fileId]: first.id } }),
      'd-2',
    ),
  );
  const repeat = await revision({
    fileId,
    path: 'notes/one.md',
    parents: [first.id],
    content: content(startText, startText),
  });
  const reads: string[][] = [];
  accepted(
    await commitChangeset(
      singleHeadReadStore(store, reads),
      actor,
      changeset([repeat], { expectedHeads: { [fileId]: first.id } }),
      'd-3',
    ),
  );
  assert.deepEqual(reads, [[fileId]]);
  assert.equal(state.files.get(fileId)?.deleted, true);
});

await test('a delete that would hide unseen text is refused', async () => {
  const state = workspaceWith('owner');
  const store = fakeStore(state);
  const actor = actorWith(['read', 'write']);
  const fileId = id('f');
  const startText = '# notes/one.md\n';
  const first = await revision({ fileId, path: 'notes/one.md' });
  accepted(await commitChangeset(store, actor, changeset([first]), 'd-1'));
  const newer = await revision({
    fileId,
    path: 'notes/one.md',
    parents: [first.id],
    content: content('# text that must survive\n', startText),
  });
  accepted(
    await commitChangeset(
      store,
      actor,
      changeset([newer], { expectedHeads: { [fileId]: first.id } }),
      'd-2',
    ),
  );

  // The delete states the state of the first revision, so it never saw the
  // newer text. Accepting it would remove text that the person never read.
  const staleDelete = await revision({
    fileId,
    path: 'notes/one.md',
    parents: [first.id],
    deleted: true,
    content: seenOnly(startText),
  });
  const failure = rejected(
    await commitChangeset(
      store,
      actor,
      changeset([staleDelete], { expectedHeads: { [fileId]: first.id } }),
      'd-3',
    ),
  );
  assert.equal(failure.code, 'unseen_work');
  assert.deepEqual(failure.fileIds, [fileId]);
  assert.equal(state.files.get(fileId)?.headRevisionId, newer.id);
  assert.equal(state.files.get(fileId)?.deleted, false);
  assert.equal(state.deletions.length, 0);
});

await test('a delete of text the device has seen is accepted', async () => {
  const state = workspaceWith('owner');
  const store = fakeStore(state);
  const actor = actorWith(['read', 'write']);
  const fileId = id('f');
  const first = await revision({ fileId, path: 'notes/one.md' });
  accepted(await commitChangeset(store, actor, changeset([first]), 'd-1'));
  const tombstone = await revision({
    fileId,
    path: 'notes/one.md',
    parents: [first.id],
    deleted: true,
    content: seenOnly('# notes/one.md\n'),
  });
  accepted(
    await commitChangeset(
      store,
      actor,
      changeset([tombstone], { expectedHeads: { [fileId]: first.id } }),
      'd-2',
    ),
  );
  assert.equal(state.files.get(fileId)?.deleted, true);
  assert.deepEqual(state.deletions, [[fileId]]);
});

await test('a stale save after a rename elsewhere keeps the new name', async () => {
  const state = workspaceWith('owner');
  const store = fakeStore(state);
  const actor = actorWith(['read', 'write']);
  const fileId = id('f');
  const first = await revision({ fileId, path: 'notes/one.md' });
  accepted(await commitChangeset(store, actor, changeset([first]), 'd-1'));
  const renamed = await revision({
    fileId,
    path: 'notes/renamed.md',
    parents: [first.id],
  });
  accepted(
    await commitChangeset(
      store,
      actor,
      changeset([renamed], { expectedHeads: { [fileId]: first.id } }),
      'd-2',
    ),
  );

  // The other device saves text under the name it read. The path is content,
  // so keeping the submitted path would undo the rename.
  const stale = await revision({
    fileId,
    path: 'notes/one.md',
    parents: [first.id],
    content: content('# later text\n'),
  });
  const reads: string[][] = [];
  const result = accepted(
    await commitChangeset(
      singleHeadReadStore(store, reads),
      actor,
      changeset([stale], { expectedHeads: { [fileId]: first.id } }),
      'd-3',
    ),
  );
  assert.deepEqual(reads, [[fileId]]);
  assert.equal(result.revisions[0]?.path, 'notes/renamed.md');
  assert.equal(state.files.get(fileId)?.path, 'notes/renamed.md');
  assert.equal(state.revisions.get(stale.id)?.path, 'notes/renamed.md');
});

type Move = { readonly path: string; readonly deleted?: boolean };

/**
 * Sends the saves of one device as one changeset after another device moved
 * the note, and answers the accepted path of each save.
 */
async function pathsAfterMoves(
  elsewhere: readonly Move[],
  saves: readonly Move[],
): Promise<{
  readonly paths: readonly string[];
  readonly path: string | undefined;
  readonly replayed: readonly string[];
}> {
  const state = workspaceWith('owner');
  const store = fakeStore(state);
  const actor = actorWith(['read', 'write']);
  const fileId = id('f');
  const first = await revision({
    fileId,
    path: 'notes/one.md',
    content: content('one'),
  });
  accepted(await commitChangeset(store, actor, changeset([first]), 'seed'));
  let head = first.id;
  for (const { path, deleted = false } of elsewhere) {
    const move = await revision({
      fileId,
      path,
      parents: [head],
      deleted,
      content: seenOnly('one'),
    });
    accepted(
      await commitChangeset(
        store,
        actor,
        changeset([move], { expectedHeads: { [fileId]: head } }),
        move.id,
      ),
    );
    head = move.id;
  }
  const chain: RevisionInput[] = [];
  let text = 'one';
  for (const { path, deleted = false } of saves) {
    const next = `${text} ${String(chain.length + 2)}`;
    const last = chain.at(-1);
    chain.push(
      await revision({
        fileId,
        path,
        parents: [last?.id ?? first.id],
        restoredFrom: last?.deleted === true ? last.id : null,
        deleted,
        content: deleted ? seenOnly(text) : content(next, text),
      }),
    );
    if (!deleted) text = next;
  }
  const input = changeset(chain, { expectedHeads: { [fileId]: first.id } });
  const send = async () =>
    accepted(
      await commitChangeset(store, actor, input, 'queued'),
    ).revisions.map((entry) => entry.path);
  const paths = await send();
  const { path } = state.files.get(fileId) ?? {};
  return { paths, path, replayed: await send() };
}

const one = 'notes/one.md';
const two = 'notes/two.md';
const three = 'notes/three.md';
const renamed = 'notes/renamed.md';

/** Each of these is valid, and together they pass the limit of one path. */
const deepFolder = `${'folder/'.repeat(137)}plans`;
const longName = `notes/${'n'.repeat(200)}.md`;

const queuedSaves: readonly {
  readonly name: string;
  readonly elsewhere?: readonly Move[];
  readonly saves: readonly Move[];
  readonly paths: readonly string[];
}[] = [
  {
    name: 'two saves keep the new name',
    saves: [{ path: one }, { path: one }],
    paths: [renamed, renamed],
  },
  {
    name: 'four saves keep the new name',
    saves: [{ path: one }, { path: one }, { path: one }, { path: one }],
    paths: [renamed, renamed, renamed, renamed],
  },
  {
    name: 'a rename between the saves wins for the later ones',
    saves: [{ path: one }, { path: two }, { path: two }],
    paths: [renamed, two, two],
  },
  {
    name: 'a rename in the first save wins for all of them',
    saves: [{ path: two }, { path: two }],
    paths: [two, two],
  },
  {
    name: 'a rename away and back to the first name wins',
    saves: [{ path: two }, { path: one }, { path: one }],
    paths: [two, one, one],
  },
  {
    name: 'two renames elsewhere give the last name',
    elsewhere: [{ path: three }, { path: renamed }],
    saves: [{ path: one }, { path: one }],
    paths: [renamed, renamed],
  },
  {
    name: 'a move to another folder stays',
    elsewhere: [{ path: 'archive/one.md' }],
    saves: [{ path: one }, { path: one }],
    paths: ['archive/one.md', 'archive/one.md'],
  },
  {
    name: 'a rename here and a move elsewhere both stay',
    elsewhere: [{ path: 'archive/one.md' }],
    saves: [{ path: two }, { path: two }],
    paths: ['archive/two.md', 'archive/two.md'],
  },
  {
    name: 'a rename away and back stays in the folder of the move elsewhere',
    elsewhere: [{ path: 'archive/one.md' }],
    saves: [{ path: two }, { path: one }],
    paths: ['archive/two.md', 'archive/one.md'],
  },
  {
    name: 'a move here and a rename elsewhere both stay',
    saves: [{ path: 'archive/one.md' }, { path: 'archive/one.md' }],
    paths: ['archive/renamed.md', 'archive/renamed.md'],
  },
  {
    name: 'a move to the top folder here and a rename elsewhere both stay',
    saves: [{ path: 'one.md' }, { path: 'two.md' }],
    paths: ['renamed.md', 'two.md'],
  },
  {
    name: 'the folder and the name of this device win when both changed here',
    elsewhere: [{ path: 'archive/renamed.md' }],
    saves: [{ path: 'plans/two.md' }],
    paths: ['plans/two.md'],
  },
  {
    name: 'two parts that are too long together keep the place of this device',
    elsewhere: [{ path: `${deepFolder}/one.md` }],
    saves: [{ path: longName }, { path: longName }],
    paths: [longName, longName],
  },
  {
    name: 'a move to Trash and back keeps the new name',
    saves: [{ path: one }, { path: one, deleted: true }, { path: one }],
    paths: [renamed, renamed, renamed],
  },
];
for (const {
  name,
  elsewhere = [{ path: renamed }],
  saves,
  paths,
} of queuedSaves)
  await test(`queued saves after a move elsewhere: ${name}`, async () => {
    const outcome = await pathsAfterMoves(elsewhere, saves);
    assert.deepEqual(outcome.paths, paths);
    assert.equal(outcome.path, paths.at(-1));
    assert.deepEqual(outcome.replayed, paths);
  });

await test('each file of a changeset keeps its own names', async () => {
  const state = workspaceWith('owner');
  const store = fakeStore(state);
  const actor = actorWith(['read', 'write']);
  const a = await revision({ fileId: id('f'), path: 'old/a.md' });
  const b = await revision({ fileId: id('f'), path: 'old/b.md' });
  const c = await revision({ fileId: id('f'), path: 'old/c.md' });
  const files = [a, b, c];
  accepted(await commitChangeset(store, actor, changeset(files), 'seed'));
  const heads = Object.fromEntries(files.map((file) => [file.fileId, file.id]));
  const save = (parent: RevisionInput, path: string) =>
    revision({
      fileId: parent.fileId,
      path,
      parents: [parent.id],
      content: seenOnly(`# ${parent.path}\n`),
    });
  // Another device moves the folder of the first two notes.
  accepted(
    await commitChangeset(
      store,
      actor,
      changeset([await save(a, 'new/a.md'), await save(b, 'new/b.md')], {
        expectedHeads: {
          [a.fileId]: a.id,
          [b.fileId]: b.id,
        },
      }),
      'folder',
    ),
  );
  const firsts = await Promise.all(files.map((file) => save(file, file.path)));
  const later = await Promise.all(
    firsts.map((first) =>
      save(first, first.fileId === b.fileId ? 'old/mine.md' : first.path),
    ),
  );
  accepted(
    await commitChangeset(
      store,
      actor,
      changeset([...firsts, ...later], { expectedHeads: heads }),
      'queued',
    ),
  );
  assert.deepEqual(
    files.map((file) => state.files.get(file.fileId)?.path),
    ['new/a.md', 'new/mine.md', 'old/c.md'],
  );
});

await test('one locked head read serves all files and revisions of a changeset', async () => {
  const state = workspaceWith('owner');
  const store = fakeStore(state);
  const actor = actorWith(['read', 'write']);
  const first = await revision({
    fileId: id('f'),
    path: 'notes/first.md',
    content: content('first body'),
  });
  const second = await revision({
    fileId: id('f'),
    path: 'notes/second.md',
    content: content('second body'),
  });
  accepted(
    await commitChangeset(store, actor, changeset([first, second]), 'seed'),
  );
  const one = await revision({
    fileId: first.fileId,
    path: first.path,
    parents: [first.id],
    content: content('first edit', 'first body'),
  });
  const next = await revision({
    fileId: first.fileId,
    path: first.path,
    parents: [one.id],
    content: content('next edit', 'first edit'),
  });
  const two = await revision({
    fileId: second.fileId,
    path: second.path,
    parents: [second.id],
    content: content('second edit', 'second body'),
  });
  const created = await revision({
    fileId: id('f'),
    path: 'notes/created.md',
    content: content('new body'),
  });
  const reads: string[][] = [];
  const outcome = accepted(
    await commitChangeset(
      singleHeadReadStore(store, reads),
      actor,
      changeset([two, one, next, created], {
        expectedHeads: {
          [first.fileId]: first.id,
          [second.fileId]: second.id,
          [created.fileId]: null,
        },
      }),
      'all-files',
    ),
  );
  assert.deepEqual(reads, [
    [first.fileId, second.fileId, created.fileId].sort(),
  ]);
  assert.deepEqual(outcome.revisionIds, [two.id, one.id, next.id, created.id]);
  assert.equal(state.files.get(first.fileId)?.headRevisionId, next.id);
  assert.equal(state.files.get(second.fileId)?.headRevisionId, two.id);
  assert.equal(state.files.get(created.fileId)?.headRevisionId, created.id);
  assert.equal(state.revisions.get(next.id)?.text, 'next edit');
  assert.equal(state.revisions.get(two.id)?.text, 'second edit');
  assert.equal(state.revisions.get(created.id)?.text, 'new body');
  assert.deepEqual(state.revisions.get(next.id)?.parents, [one.id]);
});

await test('a stale save that renames the file wins its own rename', async () => {
  const state = workspaceWith('owner');
  const store = fakeStore(state);
  const actor = actorWith(['read', 'write']);
  const fileId = id('f');
  const first = await revision({ fileId, path: 'notes/one.md' });
  accepted(await commitChangeset(store, actor, changeset([first]), 'd-1'));
  const elsewhere = await revision({
    fileId,
    path: 'notes/from-other-device.md',
    parents: [first.id],
  });
  accepted(
    await commitChangeset(
      store,
      actor,
      changeset([elsewhere], { expectedHeads: { [fileId]: first.id } }),
      'd-2',
    ),
  );

  // This save renamed the note itself: its path differs from the path of the
  // head it saw, so the rename of this save is the newer decision.
  const staleRename = await revision({
    fileId,
    path: 'notes/chosen-here.md',
    parents: [first.id],
  });
  const result = accepted(
    await commitChangeset(
      store,
      actor,
      changeset([staleRename], { expectedHeads: { [fileId]: first.id } }),
      'd-3',
    ),
  );
  assert.equal(result.revisions[0]?.path, 'notes/chosen-here.md');
  assert.equal(state.files.get(fileId)?.path, 'notes/chosen-here.md');
});

await test('a duplicate create is not rebased into an update', async () => {
  const state = workspaceWith('owner');
  const store = fakeStore(state);
  const actor = actorWith(['read', 'write']);
  const fileId = id('f');
  const first = await revision({ fileId, path: 'notes/one.md' });
  accepted(await commitChangeset(store, actor, changeset([first]), 'd-1'));

  const duplicate = await revision({ fileId, path: 'notes/two.md' });
  const failure = rejected(
    await commitChangeset(
      store,
      actor,
      changeset([duplicate], { expectedHeads: { [fileId]: null } }),
      'd-2',
    ),
  );
  assert.equal(failure.code, 'stale_head');
  assert.deepEqual(failure.fileIds, [fileId]);
  assert.equal(state.files.get(fileId)?.headRevisionId, first.id);
  assert.equal(state.accepted.length, 1);
});

await test('a changeset without a precondition for a changed file is refused', async () => {
  const state = workspaceWith('owner');
  const store = fakeStore(state);
  const actor = actorWith(['read', 'write']);
  const first = await revision({ fileId: id('f'), path: 'notes/one.md' });
  const failure = rejected(
    await commitChangeset(
      store,
      actor,
      changeset([first], { expectedHeads: {} }),
      'd-1',
    ),
  );
  assert.equal(failure.code, 'invalid_graph');
  assert.deepEqual(failure.fileIds, [first.fileId]);
});

await test('a precondition for a file that the changeset does not change is refused', async () => {
  const state = workspaceWith('owner');
  const store = fakeStore(state);
  const actor = actorWith(['read', 'write']);
  const first = await revision({ fileId: id('f'), path: 'notes/one.md' });
  const other = id('f');
  const failure = rejected(
    await commitChangeset(
      store,
      actor,
      changeset([first], {
        expectedHeads: { [first.fileId]: null, [other]: null },
      }),
      'd-1',
    ),
  );
  assert.equal(failure.code, 'invalid_graph');
  assert.deepEqual(failure.fileIds, [other]);
});

await test('a purged file identifier can never be written again', async () => {
  const state = workspaceWith('owner');
  const store = fakeStore(state);
  const actor = actorWith(['read', 'write']);
  const fileId = id('f');
  state.purged.add(fileId);
  const failure = rejected(
    await commitChangeset(
      store,
      actor,
      changeset([await revision({ fileId, path: 'notes/gone.md' })]),
      'd-1',
    ),
  );
  assert.equal(failure.code, 'purged');
  assert.deepEqual(failure.fileIds, [fileId]);
  assert.equal(state.accepted.length, 0);
});

await test('an account without a membership is refused', async () => {
  const state = new FakeWorkspace();
  const store = fakeStore(state);
  const actor = actorWith(['read', 'write']);
  const failure = rejected(
    await commitChangeset(
      store,
      actor,
      changeset([await revision({ fileId: id('f'), path: 'notes/one.md' })]),
      'd-1',
    ),
  );
  assert.equal(failure.code, 'forbidden');
  assert.deepEqual(failure.fileIds, []);
});

await test('a narrow grant cannot widen the role', async () => {
  // The role permits the write, but the verified grant of the request does
  // not, so the intersection of the two refuses it.
  const owner = workspaceWith('owner');
  const narrow = rejected(
    await commitChangeset(
      fakeStore(owner),
      actorWith(['read']),
      changeset([await revision({ fileId: id('f'), path: 'notes/one.md' })]),
      'd-1',
    ),
  );
  assert.equal(narrow.code, 'forbidden');
  assert.equal(owner.accepted.length, 0);
});

await test('the accepted text and its digest come from the document', async () => {
  // A save carries work, not text, so a client can no longer state a digest
  // that names other bytes. The workspace derives both.
  const state = workspaceWith('owner');
  const store = fakeStore(state);
  const actor = actorWith(['read', 'write']);
  const fileId = id('f');
  const written = await revision({
    fileId,
    path: 'notes/one.md',
    content: content('# one\n'),
  });
  const result = accepted(
    await commitChangeset(store, actor, changeset([written]), 'd-1'),
  );
  assert.equal(state.revisions.get(written.id)?.text, '# one\n');
  assert.equal(result.revisions[0]?.digest, await contentDigest('# one\n'));
});

await test('markdown that is not well formed is refused', async () => {
  const state = workspaceWith('owner');
  const store = fakeStore(state);
  const actor = actorWith(['read', 'write']);
  // A lone surrogate becomes U+FFFD in UTF-8, so the stored bytes would differ
  // from the submitted string and the digest could never match again.
  const broken = '# \ud800\n';
  const fileId = id('f');
  const failure = rejected(
    await commitChangeset(
      store,
      actor,
      changeset([
        await revision({
          fileId,
          path: 'notes/broken.md',
          content: content(broken),
        }),
      ]),
      'd-1',
    ),
  );
  assert.equal(failure.code, 'invalid_content');
  assert.deepEqual(failure.fileIds, [fileId]);
  assert.equal(state.accepted.length, 0);
});

await test('a tombstone stores no text, whatever it carries', async () => {
  // The document of the note keeps the text, and History keeps the revision
  // before the tombstone. The tombstone itself adds no bytes, which is what
  // the quota reserve of a deletion depends on.
  const state = workspaceWith('owner');
  const store = fakeStore(state);
  const actor = actorWith(['read', 'write']);
  const fileId = id('f');
  const first = await revision({ fileId, path: 'notes/one.md' });
  accepted(await commitChangeset(store, actor, changeset([first]), 'd-1'));
  const tombstone = await revision({
    fileId,
    path: 'notes/one.md',
    parents: [first.id],
    deleted: true,
    content: seenOnly('# notes/one.md\n'),
  });
  accepted(
    await commitChangeset(
      store,
      actor,
      changeset([tombstone], { expectedHeads: { [fileId]: first.id } }),
      'd-2',
    ),
  );
  assert.equal(state.revisions.get(tombstone.id)?.text, '');
  assert.equal(state.revisions.get(first.id)?.text, '# notes/one.md\n');
});

await test('a path outside the rules is refused before any write', async () => {
  const state = workspaceWith('owner');
  const store = fakeStore(state);
  const actor = actorWith(['read', 'write']);
  for (const path of ['../escape.md', 'notes/one.txt', '/notes/one.md']) {
    const failure = rejected(
      await commitChangeset(
        store,
        actor,
        changeset([await revision({ fileId: id('f'), path })]),
        'd-1',
      ),
    );
    assert.equal(failure.code, 'invalid_path', path);
  }
  assert.equal(state.accepted.length, 0);
});

await test('an accepted path is stored in its normalized form', async () => {
  const state = workspaceWith('owner');
  const store = fakeStore(state);
  const actor = actorWith(['read', 'write']);
  const fileId = id('f');
  accepted(
    await commitChangeset(
      store,
      actor,
      changeset([await revision({ fileId, path: 'notes/cafe\u0301.md' })]),
      'd-1',
    ),
  );
  assert.equal(state.files.get(fileId)?.path, 'notes/caf\u00e9.md');
});

await test('a rename and a content change travel in one revision', async () => {
  const state = workspaceWith('owner');
  const store = fakeStore(state);
  const actor = actorWith(['read', 'write']);
  const fileId = id('f');
  const first = await revision({ fileId, path: 'notes/one.md' });
  accepted(await commitChangeset(store, actor, changeset([first]), 'd-1'));
  const moved = await revision({
    fileId,
    path: 'archive/one.md',
    parents: [first.id],
    content: content('# moved and edited\n'),
  });
  accepted(
    await commitChangeset(
      store,
      actor,
      changeset([moved], { expectedHeads: { [fileId]: first.id } }),
      'd-2',
    ),
  );
  const file = state.files.get(fileId);
  assert.equal(file?.path, 'archive/one.md');
  assert.equal(state.revisions.get(moved.id)?.text, '# moved and edited\n');
});

await test('two files swap their paths in one changeset', async () => {
  const state = workspaceWith('owner');
  const store = fakeStore(state);
  const actor = actorWith(['read', 'write']);
  const left = id('f');
  const right = id('f');
  const first = await revision({ fileId: left, path: 'a.md' });
  const second = await revision({ fileId: right, path: 'b.md' });
  accepted(
    await commitChangeset(store, actor, changeset([first, second]), 'd-1'),
  );
  const swapped = accepted(
    await commitChangeset(
      store,
      actor,
      changeset(
        [
          await revision({ fileId: left, path: 'b.md', parents: [first.id] }),
          await revision({ fileId: right, path: 'a.md', parents: [second.id] }),
        ],
        { expectedHeads: { [left]: first.id, [right]: second.id } },
      ),
      'd-2',
    ),
  );
  assert.equal(swapped.revisionIds.length, 2);
  assert.equal(state.files.get(left)?.path, 'b.md');
  assert.equal(state.files.get(right)?.path, 'a.md');
});

await test('a tombstone deletes the file and removes its side records', async () => {
  const state = workspaceWith('owner');
  const store = fakeStore(state);
  const actor = actorWith(['read', 'write']);
  const fileId = id('f');
  const first = await revision({ fileId, path: 'notes/one.md' });
  accepted(await commitChangeset(store, actor, changeset([first]), 'd-1'));
  accepted(
    await commitChangeset(
      store,
      actor,
      changeset(
        [
          await revision({
            fileId,
            path: 'notes/one.md',
            parents: [first.id],
            deleted: true,
            content: seenOnly('# notes/one.md\n'),
          }),
        ],
        { expectedHeads: { [fileId]: first.id } },
      ),
      'd-2',
    ),
  );
  assert.equal(state.files.get(fileId)?.deleted, true);
  assert.deepEqual(state.deletions, [[fileId]]);
});

await test('side records are removed only when the write succeeded', async () => {
  const state = workspaceWith('owner');
  const store = fakeStore(state);
  const actor = actorWith(['read', 'write']);
  state.refuse = fail<AcceptedChangeset>('path_conflict', ['x']);
  const failure = rejected(
    await commitChangeset(
      store,
      actor,
      changeset([
        await revision({
          fileId: id('f'),
          path: 'notes/one.md',
          deleted: true,
          content: content(''),
        }),
      ]),
      'd-1',
    ),
  );
  assert.equal(failure.code, 'path_conflict');
  assert.deepEqual(state.deletions, []);
});

await test('a changeset over the file limit is refused before any query', async () => {
  const state = workspaceWith('owner');
  const store = fakeStore(state);
  const actor = actorWith(['read', 'write']);
  const revisions: RevisionInput[] = [];
  for (let index = 0; index <= maxFilesPerChangeset; index += 1) {
    revisions.push(
      await revision({ fileId: id('f'), path: `notes/${String(index)}.md` }),
    );
  }
  const failure = rejected(
    await commitChangeset(store, actor, changeset(revisions), 'd-1'),
  );
  assert.equal(failure.code, 'too_many_files');
  assert.equal(failure.fileIds.length, maxFilesPerChangeset + 1);
  assert.equal(state.accepted.length, 0);
  // The same submission without the last file is accepted.
  const fitting = revisions.slice(0, maxFilesPerChangeset);
  accepted(await commitChangeset(store, actor, changeset(fitting), 'd-2'));
  assert.equal(state.accepted.length, 1);
});

await test('an empty changeset is refused', async () => {
  const state = workspaceWith('owner');
  const failure = rejected(
    await commitChangeset(
      fakeStore(state),
      actorWith(['read', 'write']),
      changeset([]),
      'd-1',
    ),
  );
  assert.equal(failure.code, 'invalid_graph');
});

await test('a second root for an existing file is refused', async () => {
  const state = workspaceWith('owner');
  const store = fakeStore(state);
  const actor = actorWith(['read', 'write']);
  const fileId = id('f');
  const first = await revision({ fileId, path: 'notes/one.md' });
  accepted(await commitChangeset(store, actor, changeset([first]), 'd-1'));
  // A root revision names no parent, and the expected head is the stored one.
  const failure = rejected(
    await commitChangeset(
      store,
      actor,
      changeset([await revision({ fileId, path: 'notes/one.md' })], {
        expectedHeads: { [fileId]: first.id },
      }),
      'd-2',
    ),
  );
  assert.equal(failure.code, 'invalid_graph');
});

await test('a save of another generation is refused', async () => {
  // Identities of one generation say nothing about another, so the workspace
  // refuses the save instead of guessing where the work goes.
  const state = workspaceWith('owner');
  const store = fakeStore(state);
  const actor = actorWith(['read', 'write']);
  const fileId = id('f');
  const first = await revision({ fileId, path: 'notes/one.md' });
  accepted(await commitChangeset(store, actor, changeset([first]), 'd-1'));
  const later = await revision({
    fileId,
    path: 'notes/one.md',
    parents: [first.id],
    content: content('# next\n', '# notes/one.md\n', 2),
  });
  const failure = rejected(
    await commitChangeset(
      store,
      actor,
      changeset([later], { expectedHeads: { [fileId]: first.id } }),
      'd-2',
    ),
  );
  assert.equal(failure.code, 'epoch_mismatch');
  assert.deepEqual(failure.fileIds, [fileId]);
  assert.equal(state.accepted.length, 1);
});

await test('a save that joins unseen work is marked merged', async () => {
  // The mark comes from complete observed state: this device had not seen the
  // text that the workspace holds, so its save joined it.
  const state = workspaceWith('owner');
  const store = fakeStore(state);
  const actor = actorWith(['read', 'write']);
  const fileId = id('f');
  const startText = '# notes/one.md\n';
  const first = await revision({ fileId, path: 'notes/one.md' });
  accepted(await commitChangeset(store, actor, changeset([first]), 'd-1'));
  const fromAnother = await revision({
    fileId,
    path: 'notes/one.md',
    parents: [first.id],
    content: content('# from the phone\n', startText),
  });
  const seen = accepted(
    await commitChangeset(
      store,
      actor,
      changeset([fromAnother], { expectedHeads: { [fileId]: first.id } }),
      'd-2',
    ),
  );
  assert.equal(seen.revisions[0]?.merged, false);

  const offline = await revision({
    fileId,
    path: 'notes/one.md',
    parents: [fromAnother.id],
    content: content('# from the laptop\n', startText),
  });
  const merged = accepted(
    await commitChangeset(
      store,
      actor,
      changeset([offline], { expectedHeads: { [fileId]: fromAnother.id } }),
      'd-3',
    ),
  );
  assert.equal(merged.revisions[0]?.merged, true);
});

await test('a refused update leaves the accepted state unchanged', async () => {
  const state = workspaceWith('owner');
  const store = fakeStore(state);
  const actor = actorWith(['read', 'write']);
  const fileId = id('f');
  const first = await revision({ fileId, path: 'notes/one.md' });
  accepted(await commitChangeset(store, actor, changeset([first]), 'd-1'));
  documentRefusal = 'document_dependency_missing';
  try {
    const failure = rejected(
      await commitChangeset(
        store,
        actor,
        changeset(
          [
            await revision({
              fileId,
              path: 'notes/one.md',
              parents: [first.id],
            }),
          ],
          { expectedHeads: { [fileId]: first.id } },
        ),
        'd-2',
      ),
    );
    assert.equal(failure.code, 'document_dependency_missing');
  } finally {
    documentRefusal = null;
  }
  assert.equal(state.accepted.length, 1);
  assert.equal(state.files.get(fileId)?.headRevisionId, first.id);
});

/** A workspace that holds two saves of one note and a later save of another device. */
async function workspaceWithSavedChain() {
  const state = workspaceWith('owner');
  const store: WorkspaceStore = {
    ...fakeStore(state),
    // Each update adds its words, so work that the document holds adds nothing.
    documents: {
      ...documentService,
      apply: (document: Uint8Array, update: Uint8Array) => {
        const words = [textOf(document), textOf(update)]
          .flatMap((text) => text.split(' '))
          .filter((word) => word !== '');
        const text = [...new Set(words)].join(' ');
        return ok({ bytes: bytesOf(text), text, state: bytesOf(text) });
      },
    },
  };
  const actor = actorWith(['read', 'write']);
  const fileId = id('f');
  const path = 'notes/one.md';
  const first = await revision({ fileId, path, content: content('one') });
  const second = await revision({
    fileId,
    path,
    parents: [first.id],
    content: content('two'),
  });
  const sent = accepted(
    await commitChangeset(store, actor, changeset([first, second]), 'd-1'),
  );
  const elsewhere = await revision({
    fileId,
    path,
    parents: [second.id],
    content: content('three', 'one two'),
  });
  accepted(
    await commitChangeset(
      store,
      actor,
      changeset([elsewhere], { expectedHeads: { [fileId]: second.id } }),
      'd-2',
    ),
  );
  return { state, store, actor, fileId, path, first, second, elsewhere, sent };
}

await test('saved revisions under a new mutation are accepted and change nothing', async () => {
  const { state, store, actor, fileId, first, second, elsewhere, sent } =
    await workspaceWithSavedChain();
  // The owner is over the limit, so each write is refused.
  state.refuse = fail<AcceptedChangeset>('quota', [fileId]);
  const receipts = state.receipts.size;
  for (const [revisions, expectedHead] of [
    [[first, second], null],
    [[second], first.id],
    [[second], elsewhere.id],
  ] as const) {
    const input = changeset(revisions, {
      expectedHeads: { [fileId]: expectedHead },
    });
    const outcome = accepted(
      await commitChangeset(store, actor, input, 'again'),
    );
    assert.deepEqual(
      outcome.revisionIds,
      revisions.map((entry) => entry.id),
    );
    assert.deepEqual(
      outcome.revisions.map(({ parents, digest, merged }) => ({
        parents,
        digest,
        merged,
      })),
      revisions.map((entry) => ({
        parents: entry.parents,
        digest: sent.revisions.find((save) => save.revisionId === entry.id)
          ?.digest,
        merged: false,
      })),
    );
    assert.deepEqual(outcome.superseded, []);
    assert.equal(outcome.cursor, sent.cursor);
    assert.equal(isReplayedOutcome(outcome), true);
    assert.deepEqual(
      accepted(await commitChangeset(store, actor, input, 'again')),
      outcome,
    );
  }
  assert.equal(state.files.get(fileId)?.headRevisionId, elsewhere.id);
  assert.equal(state.revisions.size, 3);
  assert.equal(state.receipts.size, receipts);
});

await test('a request joins saved revisions and new ones in its own order', async () => {
  const { state, store, actor, fileId, path, second, elsewhere } =
    await workspaceWithSavedChain();
  const other = await revision({
    fileId: id('f'),
    path: 'notes/two.md',
    content: content('new', ''),
  });
  const third = await revision({
    fileId,
    path,
    parents: [second.id],
    content: content('four', 'one two'),
  });
  const outcome = accepted(
    await commitChangeset(
      store,
      actor,
      changeset([other, second, third], {
        expectedHeads: {
          [other.fileId]: null,
          [fileId]: second.parents[0] ?? null,
        },
      }),
      'mixed',
    ),
  );
  assert.deepEqual(
    outcome.revisions.map(({ revisionId, parents, merged }) => ({
      revisionId,
      parents,
      merged,
    })),
    [
      { revisionId: other.id, parents: [], merged: false },
      { revisionId: second.id, parents: second.parents, merged: false },
      { revisionId: third.id, parents: [elsewhere.id], merged: true },
    ],
  );
  assert.deepEqual(outcome.superseded, [
    {
      fileId,
      previousHeadRevisionId: elsewhere.id,
      acceptedRevisionId: third.id,
    },
  ]);
  assert.deepEqual(
    state.accepted.at(-1)?.revisions.map((entry) => entry.id),
    [other.id, third.id],
  );
  assert.equal(state.revisions.get(third.id)?.text, 'one two three four');
});

await test('a stored identity that is not the same save is refused', async () => {
  const { state, store, actor, fileId, first, second, elsewhere } =
    await workspaceWithSavedChain();
  const heads = { expectedHeads: { [fileId]: elsewhere.id } };
  const send = (entry: RevisionInput) =>
    commitChangeset(store, actor, changeset([entry], heads), 'other');
  for (const [name, entry] of [
    ['text', { ...second, content: content('other') }],
    ['parents', { ...second, parents: [elsewhere.id] }],
    ['path', { ...second, path: 'notes/other.md' }],
    ['generation', { ...second, content: content('two', 'two', 2) }],
    ['deletion', { ...second, deleted: true, content: seenOnly('one two') }],
  ] as const)
    assert.equal(rejected(await send(entry)).code, 'invalid_graph', name);

  const unlinked = { ...second, parents: [] };
  assert.equal(
    rejected(
      await commitChangeset(
        store,
        actor,
        changeset([first, unlinked], { expectedHeads: { [fileId]: null } }),
        'other',
      ),
    ).code,
    'invalid_graph',
  );

  const saved = state.saves.get(second.id);
  assert.ok(saved);
  state.saves.set(second.id, { ...saved, actorAccountId: id('a') });
  assert.equal(rejected(await send(second)).code, 'invalid_graph');
  state.saves.set(second.id, saved);

  state.roles.set(accountId, 'viewer');
  assert.deepEqual(rejected(await send(second)), {
    code: 'forbidden',
    fileIds: [],
  });
  assert.equal(state.accepted.length, 2);
});

await test('a saved attachment is held only with the same deletion state', async () => {
  const state = workspaceWith('owner');
  const store = fakeStore(state);
  const actor = actorWith(['read', 'write']);
  const saved = await revision({
    fileId: id('f'),
    path: 'files/one.png',
    content: { kind: 'attachment', digest: 'a'.repeat(64), objectId: id('b') },
  });
  accepted(await commitChangeset(store, actor, changeset([saved]), 'd-1'));
  const resend = (entry: RevisionInput) =>
    commitChangeset(
      store,
      actor,
      changeset([entry], { expectedHeads: { [saved.fileId]: saved.id } }),
      'again',
    );
  assert.deepEqual(accepted(await resend(saved)).revisionIds, [saved.id]);
  assert.equal(
    rejected(await resend({ ...saved, deleted: true })).code,
    'invalid_graph',
  );
});

await test('each answer of a move names the files that apps can change now', async () => {
  const state = workspaceWith('owner');
  const store = fakeStore(state);
  const person = verifyActor(
    accountId,
    [{ workspaceId, actions: ['read', 'write'] }],
    { actsAs: 'person' },
  );
  assert.ok(person.ok);
  const actor = person.value;
  const [one, two] = [id('1'), id('2')];
  const written = [
    await revision({ fileId: one, path: 'Work/one.md' }),
    await revision({ fileId: two, path: 'Work/two.md' }),
  ];
  const made = accepted(
    await commitChangeset(store, actor, changeset(written), 'made'),
  );
  assert.equal(made.appAccess, undefined);

  state.marks.push({ path: 'Work', movedFrom: null });
  const moved = await Promise.all(
    written.map(({ fileId, id: parent, path }) =>
      revision({ fileId, path: path.slice(5), parents: [parent] }),
    ),
  );
  const heads = Object.fromEntries(
    written.map((entry) => [entry.fileId, entry.id]),
  );
  const move = changeset(moved, { expectedHeads: heads });
  const first = accepted(await commitChangeset(store, actor, move, 'move'));
  const opened = { openedFileIds: [one, two], markedFolders: [] };
  assert.deepEqual(first.appAccess, opened);
  // The answer was lost, and the same request goes again.
  const again = accepted(await commitChangeset(store, actor, move, 'move'));
  assert.deepEqual(again.appAccess, opened);
  // One save of the lost request goes again alone.
  const [, second] = moved;
  assert.ok(second);
  const alone = accepted(
    await commitChangeset(
      store,
      actor,
      changeset([second], { expectedHeads: { [two]: heads[two] ?? null } }),
      'alone',
    ),
  );
  assert.deepEqual(alone.appAccess, {
    openedFileIds: [two],
    markedFolders: [],
  });
});
