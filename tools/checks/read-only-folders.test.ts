/**
 * The folders that apps can only read, against every operation of the contract.
 *
 * `reach` names each operation that can write. A new operation fails here until
 * its author says how it treats a marked folder: it refuses an app, which the
 * test below then proves on a real store, or it cannot reach a file, with the
 * reason.
 */
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import {
  operations,
  type OperationId,
} from '../../packages/api-contract/src/index.ts';
import {
  addReadOnlyFolder,
  appendText,
  createWorkspace,
  defaultDailyNoteSettings,
  deleteWorkspace,
  permitNewPaths,
  purgeFiles,
  restoreFile,
  startTagRename,
  stepTagRename,
  updateDailyNoteSettings,
  verifyActor,
  type Actor,
} from '../../packages/core/src/index.ts';
import {
  createDocumentService,
  openIdentityStore,
  openWorkspaceStore,
  renameTagInText,
  type IdentityStoreHandle,
  type WorkspaceStoreHandle,
} from '../../packages/storage-server/src/index.ts';
import {
  actorOf,
  connectApp,
  signUp,
} from '../../packages/storage-server/testing/accounts.ts';
import {
  changeNote,
  changeNotes,
  movedNote,
  refusalOf,
  restoreNote,
  valueOf,
  writeNote,
  type Note,
} from '../../packages/storage-server/testing/content.ts';
import {
  openTestDatabase,
  type TestDatabase,
} from '../../packages/storage-server/testing/database.ts';

/** A workspace with a marked folder `Work`, and one app that asks. */
type Place = {
  readonly store: WorkspaceStoreHandle;
  readonly identities: IdentityStoreHandle;
  readonly workspaceId: string;
  readonly app: Actor;
  /** `Work/a.md`. */
  readonly inside: Note;
  /** `b.md`. */
  readonly beside: Note;
  /** `Work/gone.md`, in Trash. */
  readonly gone: Note;
  /** A complete rename of a tag in `Work/tagged.md` from `old` to `new`. */
  readonly renameId: string;
  /** The version of `Work/gone.md` before Trash. */
  readonly goneText: string;
};

/** One way to use an operation on a marked folder, with its refusal. */
type Attempt = (place: Place) => Promise<string | undefined>;

const refused = 'read_only_folder';

const publish =
  (
    scope: (
      place: Place,
    ) =>
      | { readonly kind: 'note'; readonly fileId: string }
      | { readonly kind: 'folder'; readonly path: string },
  ): Attempt =>
  async (place) =>
    refusalOf(
      await place.store.publishedLinks.create(place.app, place.workspaceId, {
        tokenDigest: createHash('sha256').update(randomUUID()).digest('hex'),
        scope: scope(place),
        passwordDigest: 'digest',
        expiresAt: null,
      }),
    );

const change =
  (
    note: 'inside' | 'beside' | 'gone',
    to: Parameters<typeof changeNote>[4],
  ): Attempt =>
  async (place) =>
    refusalOf(
      await changeNote(
        place.store,
        place.app,
        place.workspaceId,
        place[note],
        to,
      ),
    );

const create: Attempt = async ({ store, app, workspaceId }) => {
  try {
    await writeNote(store, app, workspaceId, 'Work/new.md', 'New');
    return undefined;
  } catch (error) {
    return error instanceof Error && error.message.includes(refused)
      ? refused
      : String(error);
  }
};

const append =
  (
    target: (place: Place) => Parameters<typeof appendText>[2]['target'],
  ): Attempt =>
  async (place) =>
    refusalOf(
      await appendText(
        place.store,
        place.app,
        {
          workspaceId: place.workspaceId,
          target: target(place),
          text: 'More',
          revisionId: randomUUID(),
          ids: {
            mutationId: randomUUID(),
            deviceId: randomUUID(),
            clientTime: new Date().toISOString(),
          },
        },
        'append',
      ),
    );

/** Each operation that an app can use to change, move or open a file. */
const checked = {
  commitChangeset: {
    'changes a note': change('inside', { text: 'Two' }),
    'moves a note out': change('inside', { text: 'One', path: 'a.md' }),
    'moves a note in': change('beside', { text: 'One', path: 'Work/b.md' }),
    'moves a note to Trash': change('inside', 'delete'),
    'brings a note back': change('gone', { text: 'Gone' }),
    'brings a note back at another place': change('gone', {
      text: 'Gone',
      path: 'gone.md',
    }),
    'makes a note': create,
    'changes one of two notes': async (place) =>
      refusalOf(
        await changeNotes(place.store, place.app, place.workspaceId, [
          { note: place.beside, text: 'Two', path: 'b.md' },
          { note: place.inside, text: 'Two', path: 'Work/a.md' },
        ]),
      ),
  },
  createFile: { 'makes a note': create },
  updateFile: { 'changes a note': change('inside', { text: 'Two' }) },
  appendToNote: {
    'adds lines to a note': append(({ inside: { fileId } }) => ({ fileId })),
  },
  appendToDailyNote: {
    'makes the daily note': async (place) => {
      const { store, app, workspaceId } = place;
      const settings = { ...defaultDailyNoteSettings, folder: 'Work' };
      valueOf(await updateDailyNoteSettings(store, app, workspaceId, settings));
      return append(() => ({
        date: { year: 2030, month: 1, day: 31 },
        instant: new Date(),
        timeZone: 'UTC',
        newFileId: randomUUID(),
      }))(place);
    },
  },
  deleteFile: { 'moves a note to Trash': change('inside', 'delete') },
  restoreFile: {
    'brings a note back': async ({ store, app, workspaceId, gone }) =>
      refusalOf(
        await restoreFile(
          store,
          app,
          {
            workspaceId,
            fileId: gone.fileId,
            revisionId: randomUUID(),
            ids: {
              mutationId: randomUUID(),
              deviceId: randomUUID(),
              clientTime: new Date().toISOString(),
            },
          },
          'restore',
        ),
      ),
  },
  restoreRevision: {
    'brings an old version back': async (place) => {
      const { store, app, workspaceId, gone, goneText } = place;
      try {
        await restoreNote(store, app, workspaceId, gone, goneText);
        return undefined;
      } catch (error) {
        return error instanceof Error && error.message.includes(refused)
          ? refused
          : String(error);
      }
    },
  },
  purgeFiles: {
    'deletes a note for ever': async ({ store, app, workspaceId, gone }) =>
      refusalOf(
        await purgeFiles(
          store,
          app,
          workspaceId,
          [gone.fileId],
          randomUUID(),
          'purge',
        ),
      ),
  },
  createPublishedLink: {
    'publishes a note': publish(({ inside }) => ({
      kind: 'note',
      fileId: inside.fileId,
    })),
    'publishes the folder': publish(() => ({ kind: 'folder', path: 'Work' })),
    'publishes a folder below': publish(() => ({
      kind: 'folder',
      path: 'Work/deep',
    })),
  },
  startTagRename: {
    'renames a tag': async ({ store, app, workspaceId }) =>
      refusalOf(
        await startTagRename(
          { ...store, renameTag: renameTagInText },
          app,
          workspaceId,
          randomUUID(),
          { name: 'new', key: 'new' },
          { name: 'other', key: 'other' },
        ),
      ),
  },
  stepTagRename: {
    'undoes the rename of a tag': async ({
      store,
      app,
      workspaceId,
      renameId,
    }) =>
      refusalOf(
        await stepTagRename(
          { ...store, renameTag: renameTagInText },
          app,
          workspaceId,
          renameId,
          'undo',
        ),
      ),
  },
  // The parts of an import save with the rules of `commitChangeset`. This
  // check stops the import before its first part.
  completeWorkspaceImport: {
    'imports a note': async ({ store, app, workspaceId }) =>
      refusalOf(
        await permitNewPaths(store, app, workspaceId, ['c.md', 'Work/c.md']),
      ),
  },
  deleteWorkspace: {
    'deletes the workspace': async ({ identities, app, workspaceId }) =>
      refusalOf(await deleteWorkspace(identities, app, workspaceId)),
  },
} satisfies Partial<Record<OperationId, Readonly<Record<string, Attempt>>>>;

/** Each operation that an app can use and that changes no file. */
const harmless = {
  acceptLegalDocuments: 'a consent',
  abortWorkspaceImport: 'stops an import before it saves',
  changeFavorites: 'a list of one member',
  completeTask: 'a to-do is no file',
  createTask: 'a to-do is no file',
  createWorkspace: 'a new workspace has no mark',
  deleteTheme: 'an account',
  dismissReport: 'a report',
  emptyTaskTrash: 'a to-do is no file',
  finalizeAttachment: 'bytes that no file names yet',
  importTheme: 'an account',
  inspectWorkspaceExport: 'a read',
  mutateTasks: 'a to-do is no file',
  previewPurge: 'a read',
  purgeTask: 'a to-do is no file',
  removeAccount:
    'an administrator removes an account of the installation, not a folder',
  removeLegalDocument: 'the installation',
  removeOwnAccount: 'asks for the password, which only the person has',
  reopenTask: 'a to-do is no file',
  restoreTask: 'a to-do is no file',
  revokeApiKey: 'takes access away',
  revokeConnectedApp: 'takes access away',
  revokeInvitation: 'an account',
  revokePublishedLink: 'takes access to a note away',
  revokeSession: 'takes access away',
  sendTestMessage: 'the installation',
  sendWorkspaceImportPart: 'bytes of an import before it saves',
  serveMcp: 'its tools use the operations of this list',
  startSnapshot: 'a read',
  startWorkspaceImport: 'starts an import before it saves',
  takeDownReportedLink: 'takes access to a note away',
  trashTask: 'a to-do is no file',
  updateDailyNoteSettings: 'a setting',
  updateInstallation: 'the installation',
  updateLegalDocument: 'the installation',
  updatePreferences: 'an account',
  updateProfile: 'an account',
  updateTask: 'a to-do is no file',
  updateTemplateSettings: 'a setting',
  updateWorkspace: 'the name of the workspace',
  updateWorkspaceIcon: 'the icon of the workspace',
  uploadAttachment: 'bytes that no file names yet',
} satisfies Partial<Record<OperationId, string>>;

/** The credentials that an app can hold. */
const appSchemes = ['personalApiKey', 'mcpAccessToken'];

void test('each operation that an app can write with says how it treats a marked folder', () => {
  const open = operations.filter(
    ({ method, security }) =>
      method !== 'get' &&
      security.some((requirement) =>
        Object.keys(requirement).some((scheme) => appSchemes.includes(scheme)),
      ),
  );
  assert.deepEqual(
    open.map(({ id }) => id).toSorted(),
    [...Object.keys(checked), ...Object.keys(harmless)].toSorted(),
    'Add the new operation to `checked` with an attempt, or to `harmless` with its reason.',
  );
});

void test('no operation writes for an account without a credential that this list knows', () => {
  const known = new Set([...appSchemes, 'sessionCookie', 'operatorToken']);
  for (const { id, security } of operations)
    for (const requirement of security)
      for (const scheme of Object.keys(requirement))
        assert.ok(
          known.has(scheme),
          `${id} takes ${scheme}. Say here whether an app can hold it.`,
        );
});

let database: TestDatabase;
let store: WorkspaceStoreHandle;
let identities: IdentityStoreHandle;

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

/** Everything that an attempt could change, as one text. */
async function stateOf(workspaceId: string): Promise<string> {
  const { rows } = await database.admin.query(
    `select
       (select json_agg(f order by f.id) from files f where f.workspace_id = $1) as files,
       (select count(*) from revisions where workspace_id = $1) as revisions,
       (select count(*) from publications where workspace_id = $1) as links,
       (select count(*) from memberships where workspace_id = $1) as members`,
    [workspaceId],
  );
  return JSON.stringify(rows);
}

void test('each of these operations refuses a connected app and an API key, and changes nothing', async () => {
  const account = await signUp(database, 'owner');
  const workspaceId = randomUUID();
  const person = actorOf(account, workspaceId, 'owner');
  valueOf(
    await createWorkspace(identities, person, { workspaceId, name: 'Notes' }),
  );
  const write = (path: string) =>
    writeNote(store, person, workspaceId, path, 'One');
  const inside = await write('Work/a.md');
  const beside = await write('b.md');
  const old = await write('Work/gone.md');
  const gone = movedNote(
    valueOf(await changeNote(store, person, workspaceId, old, 'delete'))
      .revisions,
    old,
  );
  await writeNote(store, person, workspaceId, 'Work/tagged.md', '#old');
  const renameId = randomUUID();
  const renames = { ...store, renameTag: renameTagInText };
  valueOf(
    await startTagRename(
      renames,
      person,
      workspaceId,
      renameId,
      { name: 'old', key: 'old' },
      { name: 'new', key: 'new' },
    ),
  );
  const step = () =>
    stepTagRename(renames, person, workspaceId, renameId, 'rename');
  while (valueOf(await step()).state === 'renaming');
  valueOf(await addReadOnlyFolder(store, person, workspaceId, 'Work'));
  const connected: Actor = {
    ...person,
    appGrantId: await connectApp(database, account, 'Paper Boat'),
  };
  const key = valueOf(verifyActor(person.accountId, person.grants));

  const start = await stateOf(workspaceId);
  for (const [name, app] of Object.entries({ connected, key }))
    for (const [id, attempts] of Object.entries(checked))
      for (const [what, attempt] of Object.entries(attempts)) {
        const place = {
          store,
          identities,
          workspaceId,
          app,
          inside,
          beside,
          gone,
          renameId,
          goneText: old.head,
        };
        const label = `${id} ${what} (${name})`;
        assert.equal(await attempt(place), refused, label);
        assert.equal(await stateOf(workspaceId), start, label);
      }
});
