/**
 * The rules of the favourites of a member, over an in-memory transaction. No test
 * runs them against PostgreSQL and its row policy.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { verifyActor, type Actor, type Role } from '../identity/actor.ts';
import type { WorkspaceStore, WorkspaceTransaction } from '../files/ports.ts';
import {
  maxFavorites,
  type Favorite,
  type FavoriteChange,
  type StoredFavorites,
} from './model.ts';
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
  readonly stored: Map<string, StoredFavorites>;
  readonly roles: Map<string, Role>;
  readonly readOnly: boolean[];
} {
  const stored = new Map<string, StoredFavorites>();
  const roles = new Map<string, Role>([[alice, 'owner']]);
  const readOnly: boolean[] = [];
  const transaction = (actor: Actor): WorkspaceTransaction => ({
    readOnlyFolders: () => Promise.resolve([]),
    addReadOnlyFolders: () => Promise.resolve(),
    removeReadOnlyFolders: () => Promise.resolve(),
    filesBelow: () => Promise.resolve(new Map()),
    folderLinks: () => ({
      list: () => Promise.resolve([]),
      holdsOtherNotes: () => Promise.resolve(false),
      follow: () => Promise.resolve(),
      openAgain: () => Promise.resolve(),
      checkFilled: () => Promise.resolve(),
    }),
    tasks: () => {
      throw new Error('Unexpected task access.');
    },
    role: () => Promise.resolve(roles.get(actor.accountId) ?? null),
    templateSettings: unused,
    saveTemplateSettings: unused,
    favorites: () =>
      Promise.resolve(
        stored.get(actor.accountId) ?? { items: [], batches: [] },
      ),
    saveFavorites: (next) => {
      stored.set(actor.accountId, next);
      return Promise.resolve();
    },
    foldersWithoutNote: (paths) =>
      Promise.resolve(paths.filter((path) => path.startsWith('Gone'))),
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
    purgedFiles: (fileIds) =>
      Promise.resolve(fileIds.filter((fileId) => fileId.startsWith('gone'))),
    listFiles: unused,
    listDeletedFiles: unused,
    takenPaths: unused,
    snapshotRevisions: () => Promise.resolve(null),
    revision: unused,
    search: unused,
    backlinks: unused,
    tags: unused,
    taggedNotes: unused,
    tagRenames: () => {
      throw new Error('No rename of a tag is expected.');
    },
    notesToRead: unused,
    unreadNotes: unused,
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

const ownerOf = (accountId: string) => ({ workspaceId, accountId });
let batches = 0;
const batchOf = (...changes: readonly FavoriteChange[]) => ({
  batchId: `batch-${String((batches += 1))}`,
  changes,
});
const add = (item: Favorite): FavoriteChange => ({ type: 'add', item });

await test('a person who can only read keeps their own favourites', async () => {
  const store = fakeStore();
  store.roles.set(bob, 'viewer');
  const viewer = actorFor(bob, ['read']);
  assert.deepEqual(
    await changeFavorites(
      store,
      viewer,
      ownerOf(bob),
      batchOf(add(note), add(folder), {
        type: 'move',
        item: folder,
        before: note,
      }),
    ),
    { ok: true, value: [folder, note] },
  );
  assert.deepEqual(await readFavorites(store, viewer, ownerOf(bob)), {
    ok: true,
    value: [folder, note],
  });
  assert.deepEqual(
    await readFavorites(store, actorFor(alice, ['read']), ownerOf(alice)),
    { ok: true, value: [] },
  );
  assert.deepEqual(store.readOnly, [false, true, true]);
});

await test('a session of another account reads and changes nothing', async () => {
  const store = fakeStore();
  store.roles.set(bob, 'editor');
  const session = actorFor(bob, ['read']);
  await changeFavorites(store, session, ownerOf(bob), batchOf(add(note)));
  for (const answer of [
    await readFavorites(store, session, ownerOf(alice)),
    await changeFavorites(store, session, ownerOf(alice), batchOf(add(folder))),
  ]) {
    assert.ok(!answer.ok);
    assert.equal(answer.error.code, 'forbidden');
  }
  assert.deepEqual(store.stored.get(bob)?.items, [note]);
  assert.equal(store.stored.has(alice), false);
});

await test('a batch that comes again changes nothing', async () => {
  const store = fakeStore();
  const actor = actorFor(alice, ['read']);
  const plan: Favorite = { kind: 'folder', path: 'Plan' };
  const next: Favorite = { kind: 'folder', path: 'New' };
  const old: Favorite = { kind: 'folder', path: 'Old plan' };
  await changeFavorites(
    store,
    actor,
    ownerOf(alice),
    batchOf(add(plan), add(next)),
  );
  const renames = batchOf(
    { type: 'replace', item: plan, with: old },
    { type: 'replace', item: next, with: plan },
  );
  for (let turn = 0; turn < 2; turn += 1)
    assert.deepEqual(
      await changeFavorites(store, actor, ownerOf(alice), renames),
      { ok: true, value: [old, plan] },
    );
});

await test('the server keeps the last 50 batches', async () => {
  const store = fakeStore();
  const actor = actorFor(alice, ['read']);
  for (let turn = 0; turn < 60; turn += 1)
    await changeFavorites(store, actor, ownerOf(alice), batchOf(add(note)));
  const kept = store.stored.get(alice)?.batches ?? [];
  assert.equal(kept.length, 50);
  assert.equal(kept.at(-1), `batch-${String(batches)}`);
});

await test('a note that was deleted for good goes out of the favourites', async () => {
  const store = fakeStore();
  const actor = actorFor(alice, ['read']);
  const gone: Favorite = { kind: 'note', fileId: 'gone' };
  const empty: Favorite = { kind: 'folder', path: 'Gone' };
  store.stored.set(alice, { items: [gone, empty, note], batches: [] });
  assert.deepEqual(await readFavorites(store, actor, ownerOf(alice)), {
    ok: true,
    value: [empty, note],
  });
  await changeFavorites(store, actor, ownerOf(alice), batchOf(add(folder)));
  assert.deepEqual(store.stored.get(alice)?.items, [empty, note, folder]);
});

await test('a full list gives the place of an empty folder to a new favourite', async () => {
  const store = fakeStore();
  const actor = actorFor(alice, ['read']);
  const items = Array.from({ length: maxFavorites }, (_, at): Favorite => ({
    kind: 'folder',
    path: at === 0 ? 'Gone' : `Work ${String(at)}`,
  }));
  store.stored.set(alice, { items, batches: [] });
  const read = await readFavorites(store, actor, ownerOf(alice));
  assert.ok(read.ok);
  assert.equal(read.value.length, maxFavorites - 1);
  const answer = await changeFavorites(
    store,
    actor,
    ownerOf(alice),
    batchOf(add(note)),
  );
  assert.ok(answer.ok);
  assert.deepEqual(answer.value, [...items.slice(1), note]);
});

await test('a renamed folder stays in a full list, also with no note', async () => {
  const store = fakeStore();
  const actor = actorFor(alice, ['read']);
  const notes = Array.from({ length: maxFavorites - 1 }, (_, at): Favorite => ({
    kind: 'note',
    fileId: String(at),
  }));
  const old: Favorite = { kind: 'folder', path: 'Gone' };
  const renamed: Favorite = { kind: 'folder', path: 'Gone too' };
  store.stored.set(alice, { items: [...notes, old], batches: [] });
  const answer = await changeFavorites(
    store,
    actor,
    ownerOf(alice),
    batchOf({ type: 'replace', item: old, with: renamed }),
  );
  assert.deepEqual(answer, { ok: true, value: [...notes, renamed] });
});

await test('only an item that is not in the list needs a place', async () => {
  const store = fakeStore();
  const actor = actorFor(alice, ['read']);
  const items = Array.from({ length: 181 }, (_, at): Favorite => ({
    kind: 'folder',
    path: `${at < 31 ? 'Gone' : 'Work'} ${String(at)}`,
  }));
  store.stored.set(alice, { items, batches: [] });
  const renames = items.slice(0, 31).map((item, at): FavoriteChange => ({
    type: 'replace',
    item,
    with: { kind: 'folder', path: `Gone to ${String(at)}` },
  }));
  const answer = await changeFavorites(
    store,
    actor,
    ownerOf(alice),
    batchOf(...renames, ...items.slice(31).map(add), add(note), add(note)),
  );
  assert.ok(answer.ok);
  assert.equal(answer.value.length, items.length + 1);
});

await test('a full list keeps an empty folder that a change of the batch names', async () => {
  const store = fakeStore();
  const actor = actorFor(alice, ['read']);
  const items = Array.from({ length: maxFavorites }, (_, at): Favorite => ({
    kind: 'folder',
    path: `${at < 2 ? 'Gone' : 'Work'} ${String(at)}`,
  }));
  const [first, second, ...others] = items;
  assert.ok(first !== undefined && second !== undefined);
  store.stored.set(alice, { items, batches: [] });
  const answer = await changeFavorites(
    store,
    actor,
    ownerOf(alice),
    batchOf(add(note), { type: 'move', item: first, before: null }),
  );
  assert.deepEqual(answer, { ok: true, value: [...others, note, first] });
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
        ownerOf(alice),
        batchOf(add(note), change),
      );
      assert.ok(!answer.ok, path);
      assert.equal(answer.error.code, 'invalid_path');
      assert.equal(store.stored.size, 0);
    }
  }
});

await test('a search is one plain line of text, and another one refuses the request', async () => {
  const search = (query: string, name = 'Ideas'): Favorite => ({
    kind: 'search',
    query,
    name,
  });
  const store = fakeStore();
  const change = (...changes: readonly FavoriteChange[]) =>
    changeFavorites(
      store,
      actorFor(alice, ['read']),
      ownerOf(alice),
      batchOf(...changes),
    );
  for (const wrong of [
    search(' idea'),
    search(' '),
    search('a\u0000b'),
    search('a\nb'),
    search('\ud800'),
    search('idea', ''),
    search('idea', 'Ideas\t'),
  ]) {
    const answer = await change(add(note), add(wrong));
    assert.ok(!answer.ok);
    assert.equal(answer.error.code, 'invalid_content');
    assert.equal(store.stored.size, 0);
  }
  const good = search('tag:idée -"to do"', 'Idées 💡');
  const answer = await change(add(good));
  assert.ok(answer.ok);
  assert.deepEqual(answer.value, [good]);
});

await test('a person with no role gets and changes no favourites', async () => {
  const store = fakeStore();
  const stranger = actorFor(bob, ['read']);
  for (const answer of [
    await readFavorites(store, stranger, ownerOf(bob)),
    await changeFavorites(store, stranger, ownerOf(bob), batchOf(add(note))),
  ]) {
    assert.ok(!answer.ok);
    assert.equal(answer.error.code, 'forbidden');
  }
  assert.equal(store.stored.size, 0);
});
