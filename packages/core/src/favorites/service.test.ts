/**
 * The rules of the favourites of a member, over an in-memory transaction. No test
 * runs them against PostgreSQL and its row policy.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { verifyActor, type Actor, type Role } from '../identity/actor.ts';
import type { WorkspaceStore, WorkspaceTransaction } from '../files/ports.ts';
import type { Favorite } from './model.ts';
import { changeFavorites, readFavorites } from './service.ts';

const workspaceId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const alice = '11111111-1111-4111-8111-111111111111';
const bob = '22222222-2222-4222-8222-222222222222';
const note: Favorite = { kind: 'note', fileId: 'a' };
const folder: Favorite = { kind: 'folder', path: 'Work' };

function actorFor(
  accountId: string,
  actions: readonly ('read' | 'write')[],
): Actor {
  const built = verifyActor(accountId, [
    { workspaceId, actions: [...actions] },
  ]);
  if (!built.ok) throw new Error('The test actor was rejected.');
  return built.value;
}

/** A call that these use cases must never make. */
function unused(): Promise<never> {
  return Promise.reject(new Error('The use case called an unrelated method.'));
}

/** One workspace in memory, with the favourites of each account. */
function fakeStore(): WorkspaceStore & {
  readonly stored: Map<string, readonly Favorite[]>;
  readonly roles: Map<string, Role>;
  readonly readOnly: boolean[];
} {
  const stored = new Map<string, readonly Favorite[]>();
  const roles = new Map<string, Role>([[alice, 'owner']]);
  const readOnly: boolean[] = [];
  const transaction = (actor: Actor): WorkspaceTransaction => ({
    tasks: () => {
      throw new Error('Unexpected task access.');
    },
    role: () => Promise.resolve(roles.get(actor.accountId) ?? null),
    templateSettings: unused,
    saveTemplateSettings: unused,
    favorites: () => Promise.resolve(stored.get(actor.accountId) ?? []),
    saveFavorites: (items) => {
      stored.set(actor.accountId, items);
      return Promise.resolve();
    },
    file: unused,
    dailyNoteSettings: unused,
    saveDailyNoteSettings: unused,
    archiveImports: () => {
      throw new Error('No archive import is expected.');
    },
    receipt: unused,
    documents: unused,
    heads: unused,
    headStates: unused,
    revisionPaths: unused,
    storedSaves: unused,
    parents: unused,
    purgedFiles: unused,
    listFiles: unused,
    listDeletedFiles: unused,
    takenPaths: unused,
    snapshotRevisions: () => Promise.resolve(null),
    revision: unused,
    search: unused,
    backlinks: unused,
    isAcceptedRevision: unused,
    accept: unused,
    onFilesDeleted: unused,
    listHistory: unused,
    previewPurge: unused,
    purgeFiles: unused,
    startSnapshot: unused,
    snapshotPage: unused,
    syncChanges: unused,
    changeSummaries: unused,
  });
  return {
    stored,
    roles,
    readOnly,
    documents: {
      start: () => new Uint8Array(),
      apply: () => {
        throw new Error('unused');
      },
      editRanges: () => {
        throw new Error('Range edits are not used here.');
      },
      replaceText: () => {
        throw new Error('unused');
      },
      keepWrittenCharacter: () => {
        throw new Error('unused');
      },
      observe: () => new Uint8Array(),
      stateVector: () => new Uint8Array(),
      delta: () => new Uint8Array(),
      readText: () => '',
      covers: () => {
        throw new Error('unused');
      },
    },
    transact: (actor, scope, run, options) => {
      assert.equal(scope, workspaceId);
      readOnly.push(options?.readOnly === true);
      return run(transaction(actor));
    },
  };
}

await test('a person who can only read keeps their own favourites', async () => {
  const store = fakeStore();
  store.roles.set(bob, 'viewer');
  const viewer = actorFor(bob, ['read']);
  assert.deepEqual(
    await changeFavorites(store, viewer, workspaceId, [
      { type: 'add', item: note },
      { type: 'add', item: folder },
      { type: 'move', item: folder, before: note },
    ]),
    { ok: true, value: [folder, note] },
  );
  assert.deepEqual(await readFavorites(store, viewer, workspaceId), {
    ok: true,
    value: [folder, note],
  });
  assert.deepEqual(
    await readFavorites(store, actorFor(alice, ['read']), workspaceId),
    { ok: true, value: [] },
  );
  assert.deepEqual(store.readOnly, [false, true, true]);
});

await test('a change that changes nothing writes nothing', async () => {
  const store = fakeStore();
  const answer = await changeFavorites(
    store,
    actorFor(alice, ['read']),
    workspaceId,
    [{ type: 'remove', item: note }],
  );
  assert.deepEqual(answer, { ok: true, value: [] });
  assert.equal(store.stored.size, 0);
});

await test('a folder in another spelling refuses the whole request', async () => {
  for (const path of ['', '/Work', 'Work/', 'Work//Plans', '../Work']) {
    const store = fakeStore();
    const wrong: Favorite = { kind: 'folder', path };
    for (const change of [
      { type: 'add', item: wrong },
      { type: 'replace', item: note, with: wrong },
    ] as const) {
      const answer = await changeFavorites(
        store,
        actorFor(alice, ['read']),
        workspaceId,
        [{ type: 'add', item: note }, change],
      );
      assert.ok(!answer.ok, path);
      assert.equal(answer.error.code, 'invalid_path');
      assert.equal(store.stored.size, 0);
    }
  }
});

await test('a person with no role gets and changes no favourites', async () => {
  const store = fakeStore();
  const stranger = actorFor(bob, ['read']);
  for (const answer of [
    await readFavorites(store, stranger, workspaceId),
    await changeFavorites(store, stranger, workspaceId, [
      { type: 'add', item: note },
    ]),
  ]) {
    assert.ok(!answer.ok);
    assert.equal(answer.error.code, 'forbidden');
  }
  assert.equal(store.stored.size, 0);
});
