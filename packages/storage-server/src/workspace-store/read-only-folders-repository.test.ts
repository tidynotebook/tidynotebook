import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import {
  addReadOnlyFolder,
  commitChangeset,
  createWorkspace,
  deleteWorkspace,
  listReadOnlyFolders,
  removeReadOnlyFolder,
  updateFileChangeset,
  type Actor,
} from '@tidynotebook/core';
import {
  actorOf,
  addMember,
  connectApp,
  signUp,
} from '../../testing/accounts.ts';
import {
  changeNote,
  changeNotes,
  movedNote,
  newNote,
  refusalOf,
  restoreNote,
  rowsOf,
  submission,
  textsOf,
  valueOf,
  writeNote,
  type Note,
} from '../../testing/content.ts';
import { openTestDatabase, type TestDatabase } from '../../testing/database.ts';
import { createDocumentService } from '../document-service.ts';
import {
  openIdentityStore,
  type IdentityStoreHandle,
} from '../identity-store.ts';
import { openWorkspaceStore, type WorkspaceStoreHandle } from './index.ts';

let database: TestDatabase;
let store: WorkspaceStoreHandle;
let identities: IdentityStoreHandle;
let names = 0;

before(async () => {
  database = await openTestDatabase();
  store = openWorkspaceStore(database.appUrl, createDocumentService());
  identities = openIdentityStore(database.appUrl, { poolSize: 1 });
});
after(async () => {
  await identities.close();
  await store.close();
  await database[Symbol.asyncDispose]();
});

async function owner() {
  names += 1;
  const account = await signUp(database, `reader${String(names)}`);
  const actor = actorOf(account, account.workspaceId, 'owner');
  const appGrantId = await connectApp(database, account, 'Paper Boat');
  const app: Actor = { ...actor, appGrantId };
  return { ...account, actor, app };
}

const mark = async (actor: Actor, workspaceId: string, path: string) =>
  valueOf(await addReadOnlyFolder(store, actor, workspaceId, path));

const marksOf = async (actor: Actor, workspaceId: string) =>
  valueOf(await listReadOnlyFolders(store, actor, workspaceId)).map(
    ({ path }) => path,
  );

function writeNoteAs(writer: Actor, workspaceId: string, path: string) {
  const input = newNote(workspaceId, path, 'Text');
  return commitChangeset(store, writer, input, input.mutationId);
}

void test('a person who can write sets and removes a mark, and each member reads it', async () => {
  const { actor, app, workspaceId } = await owner();
  const editor = await signUp(database, `editor${String(names)}`);
  const viewer = await signUp(database, `viewer${String(names)}`);
  await addMember(database, workspaceId, editor, 'editor');
  await addMember(database, workspaceId, viewer, 'viewer');
  const writer = actorOf(editor, workspaceId, 'editor');
  const reader = actorOf(viewer, workspaceId, 'viewer');

  await mark(writer, workspaceId, 'Work');
  await mark(actor, workspaceId, 'Work');
  assert.deepEqual(await marksOf(reader, workspaceId), ['Work']);
  assert.deepEqual(await marksOf(app, workspaceId), ['Work']);
  for (const one of [reader, app]) {
    assert.equal(
      refusalOf(await addReadOnlyFolder(store, one, workspaceId, 'Home')),
      'forbidden',
    );
    assert.equal(
      refusalOf(await removeReadOnlyFolder(store, one, workspaceId, 'Work')),
      'forbidden',
    );
  }
  valueOf(await removeReadOnlyFolder(store, writer, workspaceId, 'Work'));
  assert.deepEqual(await marksOf(actor, workspaceId), []);
});

void test('a mark has the stored spelling of a folder, and a workspace has a limit', async () => {
  const { actor, workspaceId } = await owner();
  for (const path of ['', 'Work/', '/Work', 'Cafe\u0301', 'a//b'])
    assert.equal(
      refusalOf(await addReadOnlyFolder(store, actor, workspaceId, path)),
      'invalid_path',
      path,
    );
  await mark(actor, workspaceId, 'Caf\u00e9');
  await database.admin.query(
    `insert into read_only_folders (workspace_id, path)
     select $1, 'n' || n from generate_series(2, 100) n`,
    [workspaceId],
  );
  assert.equal(
    refusalOf(await addReadOnlyFolder(store, actor, workspaceId, 'More')),
    'read_only_folder_limit',
  );
});

void test('the limit counts only the marks of people, and each mark can go', async () => {
  const { actor, workspaceId } = await owner();
  await mark(actor, workspaceId, 'Work');
  await database.admin.query(
    `insert into read_only_folders (workspace_id, path, moved_from)
     select $1, 'n' || n, 'Work' from generate_series(1, 1200) n`,
    [workspaceId],
  );
  await mark(actor, workspaceId, 'More');
  assert.equal((await marksOf(actor, workspaceId)).length, 1202);
  const left = valueOf(
    await removeReadOnlyFolder(store, actor, workspaceId, 'n1'),
  );
  assert.equal(left.length, 1201);
  const free = valueOf(
    await removeReadOnlyFolder(store, actor, workspaceId, 'Work'),
  );
  assert.equal(free.length, 1200);
  assert.ok(free.every(({ movedFrom }) => movedFrom === null));
  assert.equal(
    refusalOf(await addReadOnlyFolder(store, actor, workspaceId, 'Work')),
    'read_only_folder_limit',
  );
});

void test('a mark stays when a person removes the mark that it followed', async () => {
  const { actor, workspaceId } = await owner();
  const one = await writeNote(store, actor, workspaceId, 'Work/a.md', 'One');
  await mark(actor, workspaceId, 'Work');
  valueOf(
    await changeNote(store, actor, workspaceId, one, {
      text: 'One',
      path: 'Job/a.md',
    }),
  );
  assert.deepEqual(
    valueOf(await listReadOnlyFolders(store, actor, workspaceId)),
    [
      { path: 'Job', movedFrom: 'Work' },
      { path: 'Work', movedFrom: null },
    ],
  );
  assert.deepEqual(
    valueOf(await removeReadOnlyFolder(store, actor, workspaceId, 'Work')),
    [{ path: 'Job', movedFrom: null }],
  );
});

void test('the mark of an empty folder goes to its new name', async () => {
  const { actor, app, workspaceId } = await owner();
  const rename = async (from: string, to: string, writer = actor) =>
    addReadOnlyFolder(store, writer, workspaceId, to, from);
  await mark(actor, workspaceId, 'Work');
  await mark(actor, workspaceId, 'Old');
  assert.equal(refusalOf(await rename('Work', 'Job', app)), 'forbidden');
  valueOf(await rename('Work', 'Job'));
  valueOf(await rename('Free', 'Other'));
  assert.deepEqual(await marksOf(actor, workspaceId), ['Job', 'Old']);

  const note = await writeNote(store, actor, workspaceId, 'Old/a.md', 'One');
  valueOf(await changeNote(store, actor, workspaceId, note, 'delete'));
  valueOf(await rename('Old', 'New'));
  assert.deepEqual(await marksOf(actor, workspaceId), ['Job', 'New', 'Old']);
});

void test('a new name that the limit refuses leaves each mark as it was', async () => {
  const { actor, workspaceId } = await owner();
  const list = async () =>
    valueOf(await listReadOnlyFolders(store, actor, workspaceId));
  await database.admin.query(
    `insert into read_only_folders (workspace_id, path, moved_from)
     select $1, 'n' || n, null from generate_series(1, 100) n
     union all values ($1::uuid, 'Copy', 'n1'), ($1::uuid, 'Copy 2', 'n1')`,
    [workspaceId],
  );
  const before = await list();
  assert.equal(
    refusalOf(
      await addReadOnlyFolder(store, actor, workspaceId, 'New', 'Copy'),
    ),
    'read_only_folder_limit',
  );
  assert.deepEqual(await list(), before);

  const after = valueOf(
    await addReadOnlyFolder(store, actor, workspaceId, 'New', 'n1'),
  );
  assert.equal(after.length, before.length);
  assert.deepEqual(
    after.filter(({ path }) => !path.startsWith('n')),
    [
      { path: 'Copy', movedFrom: 'New' },
      { path: 'Copy 2', movedFrom: 'New' },
      { path: 'New', movedFrom: null },
    ],
  );
});

void test('an app keeps its access beside a marked folder, and a person inside it', async () => {
  const { actor, app, workspaceId } = await owner();
  const inside = await writeNote(store, actor, workspaceId, 'Work/a.md', 'One');
  const beside = await writeNote(store, app, workspaceId, 'Workshop/a.md', '1');
  await mark(actor, workspaceId, 'Work');
  valueOf(await changeNote(store, app, workspaceId, beside, { text: '2' }));
  await writeNote(store, app, workspaceId, 'work/b.md', 'Other case');
  assert.equal(
    refusalOf(
      await changeNote(store, app, workspaceId, inside, { text: 'Two' }),
    ),
    'read_only_folder',
  );
  valueOf(await changeNote(store, actor, workspaceId, inside, { text: 'Two' }));
  assert.deepEqual(await textsOf(database, workspaceId), {
    'Work/a.md': 'Two',
    'Workshop/a.md': '2',
    'work/b.md': 'Other case',
  });
});

void test('a note that a person brings back below a mark has the mark at once', async () => {
  const { actor, app, workspaceId } = await owner();
  const note = await writeNote(store, actor, workspaceId, 'Work/a.md', 'One');
  const gone = movedNote(
    valueOf(await changeNote(store, actor, workspaceId, note, 'delete'))
      .revisions,
    note,
  );
  await mark(actor, workspaceId, 'Work');
  const back = await restoreNote(store, actor, workspaceId, gone, note.head);
  assert.equal(
    refusalOf(await changeNote(store, app, workspaceId, back, { text: '2' })),
    'read_only_folder',
  );
});

/** Changes one note some times in one request, as a device without a connection does. */
function changeInSteps(
  writer: Actor,
  workspaceId: string,
  note: Note,
  steps: readonly { readonly path: string; readonly deleted?: true }[],
) {
  const input = updateFileChangeset({
    workspaceId,
    fileId: note.fileId,
    revisionId: randomUUID(),
    expectedHead: note.head,
    path: note.path,
    content: {
      kind: 'markdown',
      document: { epoch: 1, observed: null, work: { kind: 'none' } },
    },
    deleted: false,
    message: null,
    ids: submission(),
  });
  const [base] = input.revisions;
  if (base === undefined) throw new Error('The change has no revision.');
  let parent = note.head;
  const revisions = steps.map(({ path, deleted = false }, index) => {
    const id = index === 0 ? base.id : randomUUID();
    const restoredFrom = index === 0 ? note.head : null;
    const one = { ...base, id, path, deleted, parents: [parent], restoredFrom };
    parent = id;
    return one;
  });
  const chain = { ...input, revisions };
  return commitChangeset(store, writer, chain, chain.mutationId);
}

void test('an app cannot bring a note back from Trash through a marked folder', async () => {
  const { actor, app, workspaceId } = await owner();
  const trash = async (path: string): Promise<Note> => {
    const note = await writeNote(store, actor, workspaceId, path, 'Text');
    const { revisions } = valueOf(
      await changeNote(store, actor, workspaceId, note, 'delete'),
    );
    return movedNote(revisions, note);
  };
  const inside = await trash('Work/a.md');
  const outside = await trash('b.md');
  await mark(actor, workspaceId, 'Work');
  const refused = async (
    note: Note,
    ...steps: Parameters<typeof changeInSteps>[3]
  ) =>
    assert.equal(
      refusalOf(await changeInSteps(app, workspaceId, note, steps)),
      'read_only_folder',
    );
  await refused(inside, { path: 'Work/a.md' });
  await refused(inside, { path: 'Work/a.md' }, { path: 'a.md', deleted: true });
  await refused(inside, { path: 'a.md' }, { path: 'a.md', deleted: true });
  await refused(outside, { path: 'Work/b.md' }, { path: 'b.md' });
  assert.deepEqual(await textsOf(database, workspaceId), {});

  valueOf(await changeInSteps(app, workspaceId, outside, [{ path: 'b.md' }]));
  const back = [{ path: 'Work/a.md' }, { path: 'Job/a.md' }];
  valueOf(await changeInSteps(actor, workspaceId, inside, back));
  assert.deepEqual(await textsOf(database, workspaceId), {
    'b.md': 'Text',
    'Job/a.md': 'Text',
  });
  assert.deepEqual(await marksOf(actor, workspaceId), ['Job', 'Work']);
});

void test('the mark follows a rename in parts, and no part is open to an app', async () => {
  const { actor, app, workspaceId } = await owner();
  const write = (path: string) =>
    writeNote(store, actor, workspaceId, path, 'Text');
  const one = await write('Work/a.md');
  const two = await write('Work/deep/b.md');
  const last = await write('Work/c.md');
  await mark(actor, workspaceId, 'Work');

  const first = valueOf(
    await changeNotes(store, actor, workspaceId, [
      { note: one, text: 'Text', path: 'Job/a.md' },
      { note: two, text: 'Text', path: 'Job/deep/b.md' },
    ]),
  );
  assert.deepEqual(await marksOf(actor, workspaceId), ['Job', 'Work']);
  for (const note of [movedNote(first.revisions, one), last])
    assert.equal(
      refusalOf(await changeNote(store, app, workspaceId, note, { text: '2' })),
      'read_only_folder',
    );
  valueOf(
    await changeNote(store, actor, workspaceId, last, {
      text: 'Text',
      path: 'Job/c.md',
    }),
  );
  assert.deepEqual(await marksOf(actor, workspaceId), ['Job', 'Work']);
  assert.equal(
    refusalOf(await writeNoteAs(app, workspaceId, 'Work/new.md')),
    'read_only_folder',
  );
});

void test('a mark that a person sets on a followed folder stays without a note', async () => {
  const { actor, app, workspaceId } = await owner();
  const one = await writeNote(store, actor, workspaceId, 'Work/a.md', 'One');
  await writeNote(store, actor, workspaceId, 'Shared/b.md', 'Two');
  await mark(actor, workspaceId, 'Work');
  const moved = valueOf(
    await changeNote(store, actor, workspaceId, one, {
      text: 'One',
      path: 'Job/a.md',
    }),
  );
  assert.deepEqual(await mark(actor, workspaceId, 'Job'), [
    { path: 'Job', movedFrom: null },
    { path: 'Work', movedFrom: null },
  ]);
  valueOf(
    await changeNote(
      store,
      actor,
      workspaceId,
      movedNote(moved.revisions, one),
      { text: 'One', path: 'Shared/a.md' },
    ),
  );
  assert.deepEqual(await marksOf(actor, workspaceId), ['Job', 'Work']);
  assert.equal(
    refusalOf(await writeNoteAs(app, workspaceId, 'Job/new.md')),
    'read_only_folder',
  );
});

void test('a refused save moves no mark', async () => {
  const { actor, workspaceId } = await owner();
  const write = (path: string) =>
    writeNote(store, actor, workspaceId, path, 'Text');
  const one = await write('Work/a.md');
  const two = await write('Work/b.md');
  await write('taken.md');
  await mark(actor, workspaceId, 'Work');
  assert.equal(
    refusalOf(
      await changeNotes(store, actor, workspaceId, [
        { note: one, text: 'Text', path: 'Job/a.md' },
        { note: two, text: 'Text', path: 'taken.md' },
      ]),
    ),
    'path_conflict',
  );
  assert.deepEqual(await marksOf(actor, workspaceId), ['Work']);
});

void test('an app cannot delete a workspace with a mark, and its deletion by a person removes the marks', async () => {
  const { actor: home, app, ...account } = await owner();
  const workspaceId = randomUUID();
  const actor = actorOf(account, workspaceId, 'owner');
  valueOf(
    await createWorkspace(identities, home, { workspaceId, name: 'Old' }),
  );
  await mark(actor, workspaceId, 'Work');
  assert.equal(
    refusalOf(
      await deleteWorkspace(
        identities,
        { ...actor, appGrantId: app.appGrantId ?? '' },
        workspaceId,
      ),
    ),
    'read_only_folder',
  );
  valueOf(await deleteWorkspace(identities, actor, workspaceId));
  await database.admin.query('select notesapp_erase_workspace($1)', [
    workspaceId,
  ]);
  assert.equal((await rowsOf(database, workspaceId))['read_only_folders'], 0);
});

void test('the steps of an erase leave no row of the workspace, only the record of the erase', async () => {
  const { actor: home, ...account } = await owner();
  const workspaceId = randomUUID();
  const actor = actorOf(account, workspaceId, 'owner');
  valueOf(
    await createWorkspace(identities, home, { workspaceId, name: 'Old' }),
  );
  await mark(actor, workspaceId, 'Work');
  await writeNote(store, actor, workspaceId, 'Work/a.md', 'First words');
  await database.admin.query('select notesapp_settle_search_words(1000)');
  await writeNote(store, actor, workspaceId, 'Work/b.md', 'Later words');
  const before = await rowsOf(database, workspaceId);
  for (const table of [
    'read_only_folders',
    'note_terms',
    'search_words',
    'search_word_changes',
  ])
    assert.notEqual(before[table], 0, table);
  valueOf(await deleteWorkspace(identities, actor, workspaceId));
  let done = false;
  for (let batch = 0; !done && batch < 200; batch += 1)
    done = await identities.eraseWorkspaceBatch(workspaceId, 1);
  assert.ok(done);
  const left = Object.entries(await rowsOf(database, workspaceId));
  assert.deepEqual(
    left.filter(([, count]) => count !== 0),
    // The record that the workspace was erased.
    [['workspace_erasures', 1]],
  );
});
