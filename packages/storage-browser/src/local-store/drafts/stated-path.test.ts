import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { contentDigest } from '@tidynotebook/core';
import type { Draft, LocalStore } from '@tidynotebook/sync';
import { openLocalStore } from '../index.ts';

/** A note at `Work/Plan.md` that an editor holds. */
async function editedNote(t: TestContext) {
  const store = await openLocalStore('https://notes.example.test', {
    indexedDB: new IDBFactory(),
    IDBKeyRange,
  });
  t.after(() => store.close());
  let sequence = 0;
  const draft = (
    path: string,
    knownPath?: string,
    workingCopyId = 'copy',
  ): Draft => {
    sequence += 1;
    return {
      accountId: 'me',
      workspaceId: 'area',
      workingCopyId,
      fileId: 'note',
      baseRevisionId: null,
      text: `Text ${String(sequence)}`,
      path,
      ...(knownPath === undefined ? {} : { knownPath }),
      deleted: false,
      sequence,
    };
  };
  await store.checkpoint(draft('Work/Plan.md'), null, 'text');
  return {
    store,
    draft,
    move: (toPath: string) =>
      store.moveFiles('me', 'area', [{ fileId: 'note', toPath }]),
    /** The path of the store, and the path of the last queued save. */
    paths: async () => {
      const saved = await store.readFileSaveSnapshot('me', 'area', 'note');
      const queued = await store.pending('me', 'area');
      return [saved.path, queued.at(-1)?.input.revisions[0]?.path];
    },
  };
}

/** Stores a note that another device moved to `Deep/Plan.md`. */
const cacheMovedNote = async (store: LocalStore): Promise<void> =>
  store.cacheServerNote('me', 'area', {
    fileId: 'served',
    path: 'Deep/Plan.md',
    kind: 'note',
    revisionId: 'moved',
    digest: await contentDigest('Text'),
    text: 'Text',
    document: null,
    epoch: null,
  });

await test('a save of an editor that did not see the move keeps the move', async (t) => {
  for (const toPath of ['Deep/Plan.md', 'Work/New.md', 'New.md']) {
    const { store, draft, move, paths } = await editedNote(t);
    await move(toPath);
    await store.saveDraft(draft('Work/Plan.md', 'Work/Plan.md'));
    assert.deepEqual(await paths(), [toPath, toPath]);
    const late = draft('Work/Plan.md', 'Work/Plan.md');
    await store.checkpoint(late, null, 'text');
    assert.deepEqual(await paths(), [toPath, toPath]);
    // The same text again makes no version and writes only the draft.
    await store.checkpoint({ ...late, sequence: 99 }, null, 'text');
    assert.deepEqual(await paths(), [toPath, toPath]);
  }
});

await test('a new name of the editor and a move at the same moment both stay', async (t) => {
  const { store, draft, move, paths } = await editedNote(t);
  await move('Deep/Plan.md');
  await store.checkpoint(draft('Work/Fresh.md', 'Work/Plan.md'), null, 'text');
  assert.deepEqual(await paths(), ['Deep/Fresh.md', 'Deep/Fresh.md']);
});

await test('a new name of the editor replaces the name of the store', async (t) => {
  const { store, draft, paths } = await editedNote(t);
  await store.saveDraft(draft('Work/Fresh.md', 'Work/Plan.md'));
  assert.equal((await paths())[0], 'Work/Fresh.md');
  await store.saveDraft(draft('Work/Fresh.md', 'Work/Fresh.md'));
  assert.equal((await paths())[0], 'Work/Fresh.md');
  await store.checkpoint(draft('Work/Plan.md', 'Work/Fresh.md'), null, 'text');
  assert.equal((await paths())[0], 'Work/Plan.md');
});

await test('a save of one tab keeps the name that another tab gave', async (t) => {
  const { store, draft, paths } = await editedNote(t);
  await store.saveDraft(draft('Work/Plan.md', 'Work/Plan.md'));
  await new Promise((resolve) => setTimeout(resolve, 2));
  await store.checkpoint(
    draft('Work/Fresh.md', 'Work/Plan.md', 'other copy'),
    null,
    'text',
  );
  await store.checkpoint(draft('Work/Plan.md', 'Work/Plan.md'), null, 'text');
  assert.deepEqual(await paths(), ['Work/Fresh.md', 'Work/Fresh.md']);
});

await test('a writer that means its path states no known path', async (t) => {
  const { store, draft, move, paths } = await editedNote(t);
  await move('Deep/Plan.md');
  await store.checkpoint(draft('Work/Plan.md'), null, 'text');
  assert.deepEqual(await paths(), ['Work/Plan.md', 'Work/Plan.md']);
});

await test('a new note takes the first path that its editor states', async (t) => {
  const { store, draft } = await editedNote(t);
  const first = draft('Work/Fresh.md', 'Work/Untitled.md', 'new tab');
  await store.saveDraft({ ...first, fileId: 'new' });
  const saved = await store.readFileSaveSnapshot('me', 'area', 'new');
  assert.equal(saved.path, 'Work/Fresh.md');
});

await test('a draft on an older head does not hide the path of the server', async (t) => {
  const { store, draft } = await editedNote(t);
  await cacheMovedNote(store);
  // A tab of an older release did not see the move and states its whole path.
  await store.saveDraft({
    ...draft('Work/Plan.md', undefined, 'old tab'),
    fileId: 'served',
    baseRevisionId: 'head',
  });
  await store.saveDraft({
    ...draft('Deep/Plan.md', 'Deep/Plan.md', 'new tab'),
    fileId: 'served',
    baseRevisionId: 'moved',
  });
  const saved = await store.readFileSaveSnapshot('me', 'area', 'served');
  assert.equal(saved.path, 'Deep/Plan.md');
});

await test('work on an older head keeps the path that its editor knew', async (t) => {
  const { store, draft } = await editedNote(t);
  await cacheMovedNote(store);
  await store.saveDraft({
    ...draft('Work/Plan.md', 'Work/Plan.md', 'new tab'),
    fileId: 'served',
    baseRevisionId: 'head',
  });
  const work = await store.readDraft('me', 'area', 'new tab');
  assert.equal(work?.path, 'Work/Plan.md');
  const saved = await store.readFileSaveSnapshot('me', 'area', 'served');
  assert.equal(saved.path, 'Deep/Plan.md');
  // A new name still goes to the folder that the server holds.
  await store.saveDraft({
    ...draft('Work/Fresh.md', 'Work/Plan.md', 'new tab'),
    fileId: 'served',
    baseRevisionId: 'head',
  });
  const renamed = await store.readDraft('me', 'area', 'new tab');
  assert.equal(renamed?.path, 'Deep/Fresh.md');
});
