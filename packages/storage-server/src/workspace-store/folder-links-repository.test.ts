/** A folder link follows its folder, and it never opens more than before. */
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import {
  commitChangeset,
  createFileChangeset,
  maxPublishedLinksPerWorkspace,
  purgeFiles,
  updateFileChangeset,
  workspaceText,
  type Actor,
  type ContentRef,
} from '@tidynotebook/core';
import {
  actorOf,
  addMember,
  signUp,
  type TestAccount,
} from '../../testing/accounts.ts';
import {
  newNote,
  submission,
  valueOf,
  type Note,
} from '../../testing/content.ts';
import { openTestDatabase, type TestDatabase } from '../../testing/database.ts';
import { createDocumentService } from '../document-service.ts';
import { openWorkspaceStore, type WorkspaceStoreHandle } from './index.ts';

let database: TestDatabase;
let store: WorkspaceStoreHandle;
let names = 0;

before(async () => {
  database = await openTestDatabase();
  store = openWorkspaceStore(database.appUrl, createDocumentService());
});
after(async () => {
  await store.close();
  await database[Symbol.asyncDispose]();
});

type Device = { readonly actor: Actor; readonly deviceId: string };

/** A new path of each note, or `null` for Trash. */
type Moves = Readonly<Record<string, string | null>>;

/** A workspace whose notes have the name of their first path. */
class Workspace {
  readonly id: string;
  readonly own: Device;
  readonly #notes = new Map<string, Note>();
  readonly #attachments = new Map<string, ContentRef>();

  constructor(owner: TestAccount) {
    this.id = owner.workspaceId;
    this.own = { actor: actorOf(owner, this.id, 'owner'), deviceId: 'laptop' };
  }

  async write(...paths: readonly string[]): Promise<void> {
    for (const path of paths) {
      const input = newNote(this.id, path, path);
      const { revisions } = valueOf(
        await commitChangeset(store, this.own.actor, input, input.mutationId),
      );
      for (const { fileId, revisionId } of revisions)
        this.#notes.set(path, { fileId, path, head: revisionId });
    }
  }

  /** Adds attachments. The name of one can end with `.md` too. */
  async attach(...paths: readonly string[]): Promise<void> {
    for (const path of paths) {
      const objectId = randomUUID();
      const digest = createHash('sha256').update(path).digest('hex');
      await database.admin.query(
        `insert into attachment_objects
           (workspace_id, id, digest, size, media_type, state, finalized_at)
         values ($1, $2, $3, 1, 'text/plain', 'finalized', now())`,
        [this.id, objectId, digest],
      );
      const content = { kind: 'attachment', digest, objectId } as const;
      const input = createFileChangeset({
        workspaceId: this.id,
        fileId: randomUUID(),
        revisionId: randomUUID(),
        path,
        content,
        message: null,
        ids: submission(),
      });
      const { revisions } = valueOf(
        await commitChangeset(store, this.own.actor, input, input.mutationId),
      );
      this.#attachments.set(path, content);
      for (const { fileId, revisionId } of revisions)
        this.#notes.set(path, { fileId, path, head: revisionId });
    }
  }

  /** Sends the steps of a device in one changeset. */
  async move(steps: Moves | readonly Moves[], by = this.own): Promise<void> {
    const ids = { ...submission(), deviceId: by.deviceId };
    const tips = new Map<string, Note>();
    const heads = new Map<string, string>();
    const revisions = [steps].flat().flatMap((moves) =>
      Object.entries(moves).flatMap(([name, to]) => {
        const note = tips.get(name) ?? this.note(name);
        if (!heads.has(note.fileId)) heads.set(note.fileId, note.head);
        const path = to ?? note.path;
        const input = updateFileChangeset({
          workspaceId: this.id,
          fileId: note.fileId,
          revisionId: randomUUID(),
          expectedHead: note.head,
          path,
          content:
            this.#attachments.get(name) ??
            workspaceText(to === null ? '' : name, 1),
          deleted: to === null,
          message: null,
          ids,
        });
        for (const { id } of input.revisions)
          tips.set(name, { ...note, path, head: id });
        return input.revisions;
      }),
    );
    const input = {
      workspaceId: this.id,
      mutationId: ids.mutationId,
      deviceId: ids.deviceId,
      expectedHeads: Object.fromEntries(heads),
      revisions,
    };
    valueOf(await commitChangeset(store, by.actor, input, ids.mutationId));
    for (const [name, note] of tips) this.#notes.set(name, note);
  }

  note(name: string): Note {
    const note = this.#notes.get(name);
    if (note === undefined) throw new Error(`There is no note ${name}.`);
    return note;
  }

  async publish(folder: string, expiresAt: string | null = null) {
    const tokenDigest = createHash('sha256').update(randomUUID()).digest('hex');
    const { publicationId } = valueOf(
      await store.publishedLinks.create(this.own.actor, this.id, {
        tokenDigest,
        scope: { kind: 'folder', path: folder },
        passwordDigest: 'digest',
        expiresAt,
      }),
    );
    return {
      publicationId,
      /** The paths that a reader gets, or `closed`. */
      opens: () =>
        store.publications.read(async (reader) => {
          const link = await reader.linkByTokenDigest(tokenDigest);
          if (link === null) return 'closed';
          return (await reader.notesOfLink(link, 100)).map(({ path }) => path);
        }),
    };
  }

  /** Makes all that this workspace did until now older. */
  async wait(minutes: number): Promise<void> {
    await database.admin.query('set session_replication_role = replica');
    for (const [table, columns] of [
      ['revisions', ['server_time']],
      ['changesets', ['server_time']],
      ['publications', ['created_at', 'folder_since', 'folder_left_at']],
      ['purge_markers', ['purged_at']],
    ] as const)
      await database.admin.query(
        `update ${table} set ${columns
          .map((name) => `${name} = ${name} - make_interval(mins => $2)`)
          .join(', ')} where workspace_id = $1`,
        [this.id, minutes],
      );
    await database.admin.query('set session_replication_role = origin');
  }

  async join(role: 'editor' | 'viewer' | 'admin', deviceId = 'phone') {
    names += 1;
    const account = await signUp(database, `member${String(names)}`);
    await addMember(database, this.id, account, role);
    return {
      accountId: account.accountId,
      actor: actorOf(account, this.id, role),
      deviceId,
    };
  }
}

async function workspace(...paths: readonly string[]): Promise<Workspace> {
  names += 1;
  const made = new Workspace(await signUp(database, `own${String(names)}`));
  await made.write(...paths);
  return made;
}

void test('a folder link follows a rename, with the folders below it', async () => {
  const space = await workspace('Trip/a.md', 'Trip/day/b.md', 'Trips/c.md');
  const link = await space.publish('Trip');
  const below = await space.publish('Trip/day');
  await space.move({
    'Trip/a.md': 'Work/Tour/a.md',
    'Trip/day/b.md': 'Work/Tour/day/b.md',
  });
  assert.deepEqual(await link.opens(), [
    'Work/Tour/a.md',
    'Work/Tour/day/b.md',
  ]);
  assert.deepEqual(await below.opens(), ['Work/Tour/day/b.md']);

  await space.write('Trip/new.md', 'Work/Tour/new.md');
  assert.deepEqual(await link.opens(), [
    'Work/Tour/a.md',
    'Work/Tour/day/b.md',
    'Work/Tour/new.md',
  ]);
});

void test('a link follows a rename of only the capital letters, and its undo', async () => {
  const space = await workspace('Trip/a.md', 'Trip/b.md');
  const link = await space.publish('Trip');
  await space.move({ 'Trip/a.md': 'trip/a.md', 'Trip/b.md': 'trip/b.md' });
  assert.deepEqual(await link.opens(), ['trip/a.md', 'trip/b.md']);
  await space.move({ 'Trip/a.md': 'Trip/a.md', 'Trip/b.md': 'Trip/b.md' });
  assert.deepEqual(await link.opens(), ['Trip/a.md', 'Trip/b.md']);
});

void test('a rename in parts keeps the link at the old folder until its last part', async () => {
  const space = await workspace('Trip/a.md', 'Trip/b.md', 'Trip/c.md');
  const link = await space.publish('Trip');
  await space.move({ 'Trip/a.md': 'Tour/a.md' });
  assert.deepEqual(await link.opens(), ['Trip/b.md', 'Trip/c.md']);
  await space.wait(14);
  await space.move({ 'Trip/b.md': 'Tour/b.md', 'Trip/c.md': 'Tour/c.md' });
  assert.deepEqual(await link.opens(), ['Tour/a.md', 'Tour/b.md', 'Tour/c.md']);
});

void test('a link closes when the parts of a rename are more than 15 minutes apart', async () => {
  const space = await workspace('Trip/a.md', 'Trip/b.md');
  const link = await space.publish('Trip');
  await space.move({ 'Trip/a.md': 'Tour/a.md' });
  await space.wait(16);
  await space.move({ 'Trip/b.md': 'Tour/b.md' });
  assert.equal(await link.opens(), 'closed');
  await space.write('Trip/private.md');
  assert.equal(await link.opens(), 'closed');
});

void test('a link does not follow into a folder with a note that was not on it', async () => {
  for (const [there, before] of [
    ['Tour/other.md', true],
    ['Tour/other.md', false],
  ] as const) {
    const space = await workspace('Trip/a.md', 'Trip/b.md');
    if (before) await space.write(there);
    const link = await space.publish('Trip');
    await space.move({ 'Trip/a.md': 'Tour/a.md' });
    if (!before) await space.write(there);
    await space.move({ 'Trip/b.md': 'Tour/b.md' });
    assert.equal(await link.opens(), 'closed');
  }
});

void test('a link does not follow a note that left before the link opened the folder', async () => {
  const space = await workspace('Trip/a.md', 'Trip/private.md');
  await space.move({ 'Trip/private.md': 'Tour/private.md' });
  const link = await space.publish('Trip');
  await space.move({ 'Trip/a.md': 'Tour/a.md' });
  assert.equal(await link.opens(), 'closed');

  const other = await workspace('Trip/a.md', 'Tour/private.md');
  const moved = await other.publish('Trip');
  await other.move({ 'Tour/private.md': 'Archive/private.md' });
  await other.move({ 'Trip/a.md': 'Tour/a.md' });
  assert.deepEqual(await moved.opens(), ['Tour/a.md']);
  await other.move({ 'Trip/a.md': 'Archive/a.md' });
  assert.equal(await moved.opens(), 'closed');
});

void test('a link closes when the notes go to more than one folder, or to no folder', async () => {
  for (const to of [
    { 'Trip/a.md': 'One/a.md', 'Trip/b.md': 'Two/b.md' },
    { 'Trip/a.md': 'a.md', 'Trip/b.md': 'b.md' },
    { 'Trip/a.md': 'Tour/other name.md', 'Trip/b.md': 'Tour/b.md' },
  ]) {
    const space = await workspace('Trip/a.md', 'Trip/b.md');
    const link = await space.publish('Trip');
    await space.move(to);
    assert.equal(await link.opens(), 'closed');
  }
});

void test('a link does not go to the folder above, or to a folder with a note in Trash', async () => {
  const above = await workspace('Work/Trip/a.md');
  const first = await above.publish('Work/Trip');
  await above.move({ 'Work/Trip/a.md': 'Work/a.md' });
  assert.equal(await first.opens(), 'closed');
  await above.write('Work/private.md');
  assert.equal(await first.opens(), 'closed');

  const trash = await workspace('Trip/a.md', 'Tour/private.md');
  await trash.move({ 'Tour/private.md': null });
  const second = await trash.publish('Trip');
  await trash.move({ 'Trip/a.md': 'Tour/a.md' });
  await trash.move({ 'Tour/private.md': 'Tour/private.md' });
  assert.equal(await second.opens(), 'closed');
});

void test('a new note in the old name does not hold the link when the rename ends', async () => {
  const space = await workspace('Trip/a.md', 'Trip/b.md');
  const link = await space.publish('Trip');
  await space.move({ 'Trip/a.md': 'Tour/a.md' });
  await space.write('Trip/private.md');
  await space.move({ 'Trip/b.md': 'Tour/b.md' });
  assert.deepEqual(await link.opens(), ['Tour/a.md', 'Tour/b.md']);

  const stays = await workspace('Trip/a.md', 'Trip/b.md', 'Trip/c.md');
  const held = await stays.publish('Trip');
  await stays.move({ 'Trip/a.md': 'Tour/a.md' });
  await stays.move({ 'Trip/b.md': 'Tour/b.md' });
  assert.deepEqual(await held.opens(), ['Trip/c.md']);
});

void test('one move out of a folder leaves its link as it was', async () => {
  const space = await workspace('Trip/a.md', 'Trip/b.md');
  const link = await space.publish('Trip');
  await space.move({ 'Trip/a.md': 'Tour/a.md' });
  assert.deepEqual(await link.opens(), ['Trip/b.md']);
  await space.move({ 'Trip/b.md': 'Trip/day/b.md' });
  assert.deepEqual(await link.opens(), ['Trip/day/b.md']);
});

void test('each link follows its folder when folders swap their names', async () => {
  const space = await workspace('A/a.md', 'B/b.md');
  const first = await space.publish('A');
  const second = await space.publish('B');
  await space.move({ 'A/a.md': 'B/a.md', 'B/b.md': 'C/b.md' });
  assert.deepEqual(await first.opens(), ['B/a.md']);
  assert.deepEqual(await second.opens(), ['C/b.md']);
  await space.move({ 'A/a.md': 'C/a.md', 'B/b.md': 'B/b.md' });
  assert.deepEqual(await first.opens(), ['C/a.md']);
  assert.deepEqual(await second.opens(), ['B/b.md']);
});

void test('a link follows two renames that a device sends in one change', async () => {
  const space = await workspace('Trip/a.md', 'Trip/b.md');
  const link = await space.publish('Trip');
  await space.move([
    { 'Trip/a.md': 'Trip/a.md' },
    { 'Trip/a.md': 'Way/a.md', 'Trip/b.md': 'Way/b.md' },
    { 'Trip/a.md': 'Tour/a.md', 'Trip/b.md': 'Tour/b.md' },
  ]);
  assert.deepEqual(await link.opens(), ['Tour/a.md', 'Tour/b.md']);
});

void test('a link follows when a note gets a new name before its folder, in one change', async () => {
  const space = await workspace('Trip/a.md', 'Trip/b.md');
  const link = await space.publish('Trip');
  await space.move([
    { 'Trip/a.md': 'Trip/first.md' },
    { 'Trip/a.md': 'Tour/first.md', 'Trip/b.md': 'Tour/b.md' },
  ]);
  assert.deepEqual(await link.opens(), ['Tour/b.md', 'Tour/first.md']);
});

void test('a note that was in the folder only inside one change was never on the link', async () => {
  const space = await workspace('Trip/a.md', 'private.md');
  const link = await space.publish('Trip');
  await space.move([
    { 'private.md': 'Trip/private.md' },
    { 'private.md': 'Tour/private.md' },
  ]);
  await space.move({ 'Trip/a.md': 'Tour/a.md' });
  assert.equal(await link.opens(), 'closed');
});

void test('two devices that give a folder different names never add a note to its link', async () => {
  const space = await workspace('Trip/a.md', 'Trip/b.md');
  const link = await space.publish('Trip');
  const editor = await space.join('editor');
  await Promise.all([
    space.move({ 'Trip/a.md': 'Tour/a.md' }),
    space.move({ 'Trip/b.md': 'Travel/b.md' }, editor),
  ]);
  const left = await link.opens();
  assert.ok(left[0] === 'Travel/b.md' || left[0] === 'Tour/a.md');
  assert.equal(left.length, 1);

  const same = await workspace('Trip/a.md', 'Trip/b.md');
  const other = await same.publish('Trip');
  await same.move({ 'Trip/a.md': 'Tour/a.md' });
  await same.move(
    { 'Trip/b.md': 'Tour/b.md' },
    { ...same.own, deviceId: 'phone' },
  );
  assert.equal(await other.opens(), 'closed');
});

void test('a link follows the rename of an editor who has no right to publish', async () => {
  const space = await workspace('Trip/a.md', 'Trip/b.md');
  const link = await space.publish('Trip');
  const editor = await space.join('editor');
  await space.move(
    { 'Trip/a.md': 'Tour/a.md', 'Trip/b.md': 'Tour/b.md' },
    editor,
  );
  assert.deepEqual(await link.opens(), ['Tour/a.md', 'Tour/b.md']);

  await space.move({ 'Trip/a.md': 'Way/a.md' }, editor);
  await database.admin.query(
    'delete from memberships where workspace_id = $1 and account_id = $2',
    [space.id, editor.accountId],
  );
  assert.deepEqual(await link.opens(), ['Tour/b.md']);
  await space.move({ 'Trip/b.md': 'Way/b.md' });
  assert.equal(await link.opens(), 'closed');
});

void test('the database refuses the change of a link by a member who cannot write', async () => {
  const space = await workspace('Trip/a.md');
  const link = await space.publish('Trip');
  const viewer = await space.join('viewer');
  await store.transact(viewer.actor, space.id, async (tx) => {
    assert.deepEqual(await tx.folderLinks().list(), []);
  });
  const { publicationId } = link;
  await assert.rejects(
    store.transact(viewer.actor, space.id, (tx) =>
      tx
        .folderLinks()
        .follow({ publicationId, path: 'Trip', closed: false }, null, ''),
    ),
  );
  assert.deepEqual(await link.opens(), ['Trip/a.md']);
});

void test('Trash closes a link, and a restore of the same notes opens it again', async () => {
  const space = await workspace('Trip/a.md', 'Trip/b.md');
  const link = await space.publish('Trip');
  await space.move({ 'Trip/a.md': null, 'Trip/b.md': null });
  assert.equal(await link.opens(), 'closed');
  await space.wait(60);
  await space.move({ 'Trip/b.md': 'Trip/b.md' });
  assert.deepEqual(await link.opens(), ['Trip/b.md']);
  await space.move({ 'Trip/a.md': 'Trip/a.md' });
  assert.deepEqual(await link.opens(), ['Trip/a.md', 'Trip/b.md']);
});

void test('a link stays closed when its folder has a new note', async () => {
  const space = await workspace('Trip/a.md', 'Trip/old.md');
  await space.move({ 'Trip/old.md': 'Tour/old.md' });
  const link = await space.publish('Trip');
  await space.move({ 'Trip/a.md': null });
  await space.write('Trip/new.md');
  assert.equal(await link.opens(), 'closed');
  await space.move({ 'Trip/a.md': 'Trip/a.md' });
  assert.equal(await link.opens(), 'closed');
  await space.move({ 'Trip/new.md': 'new.md' });
  assert.equal(await link.opens(), 'closed');

  await space.move({ 'Trip/a.md': null });
  await space.move({ 'Trip/old.md': 'Trip/old.md' });
  assert.equal(await link.opens(), 'closed');
});

void test('a link that stopped for another reason never opens again', async () => {
  for (const stop of [
    'revoked_at = now()',
    'expires_at = now()',
    'revoked_at = now(), taken_down_at = now()',
  ]) {
    const space = await workspace('Trip/a.md');
    const link = await space.publish('Trip');
    await space.move({ 'Trip/a.md': null });
    await database.admin.query(
      `update publications set ${stop} where workspace_id = $1`,
      [space.id],
    );
    await space.move({ 'Trip/a.md': 'Trip/a.md' });
    const { rows } = await database.admin.query(
      `select folder_left_at is null as opened from publications
        where workspace_id = $1`,
      [space.id],
    );
    assert.deepEqual(rows, [{ opened: false }], stop);
    assert.equal(await link.opens(), 'closed');
  }
});

void test('a note that comes back from Trash to the old name is not on the link', async () => {
  const space = await workspace('Trip/a.md', 'Trip/b.md');
  const link = await space.publish('Trip');
  await space.move({ 'Trip/b.md': null });
  await space.move({ 'Trip/a.md': 'Tour/a.md' });
  await space.move({ 'Trip/b.md': 'Trip/b.md' });
  assert.deepEqual(await link.opens(), ['Tour/a.md']);
});

void test('a link to a folder that has its own link keeps to the rule of its notes', async () => {
  const space = await workspace('Trip/a.md', 'Tour/b.md');
  const from = await space.publish('Trip');
  const there = await space.publish('Tour');
  await space.move({ 'Trip/a.md': 'Tour/a.md' });
  assert.equal(await from.opens(), 'closed');
  assert.deepEqual(await there.opens(), ['Tour/a.md', 'Tour/b.md']);
});

void test('a folder that was published while it was empty stays open for its first notes', async () => {
  const space = await workspace('Trip/before.md');
  await space.move({ 'Trip/before.md': 'before.md' });
  const link = await space.publish('Trip');
  assert.deepEqual(await link.opens(), []);
  await space.write('Trip/a.md');
  assert.deepEqual(await link.opens(), ['Trip/a.md']);
});

async function purge(space: Workspace, name: string): Promise<void> {
  const mutationId = randomUUID();
  valueOf(
    await purgeFiles(
      store,
      space.own.actor,
      space.id,
      [space.note(name).fileId],
      mutationId,
      mutationId,
    ),
  );
}

void test('a permanent deletion of the last note closes the link', async () => {
  const space = await workspace('Trip/a.md');
  const link = await space.publish('Trip');
  await purge(space, 'Trip/a.md');
  assert.equal(await link.opens(), 'closed');
});

/** Puts a link back to the state in which a server without the rule left it. */
async function forget(space: Workspace, publicationId: string, folder: string) {
  await database.admin.query(
    `update publications
        set folder_left_at = null, folder_since = null, scope_path = $3
      where workspace_id = $1 and id = $2`,
    [space.id, publicationId, folder],
  );
}

void test('a link that an older server left behind closes with the first new note', async () => {
  const space = await workspace('Trip/a.md', 'Trip/b.md', 'c.md');
  const link = await space.publish('Trip');
  await space.move({ 'Trip/a.md': 'Way/a.md', 'Trip/b.md': 'Way/b.md' });
  await forget(space, link.publicationId, 'Trip');
  assert.deepEqual(await link.opens(), []);
  await space.write('Trip/new.md');
  assert.equal(await link.opens(), 'closed');

  await space.move({ 'Trip/new.md': null });
  await forget(space, link.publicationId, 'Trip');
  await space.move({ 'c.md': 'Trip/c.md' });
  assert.equal(await link.opens(), 'closed');

  const purged = await workspace('Trip/a.md');
  const gone = await purged.publish('Trip');
  await purge(purged, 'Trip/a.md');
  await forget(purged, gone.publicationId, 'Trip');
  await purged.write('Trip/new.md');
  assert.equal(await gone.opens(), 'closed');

  const other = await workspace('Trip/a.md');
  const same = await other.publish('Trip');
  await other.move({ 'Trip/a.md': null });
  await forget(other, same.publicationId, 'Trip');
  await other.wait(60);
  await other.move({ 'Trip/a.md': 'Trip/a.md' });
  assert.deepEqual(await same.opens(), ['Trip/a.md']);
});

void test('a closed link stays in the list of the owner for 30 days and takes no place', async () => {
  const space = await workspace('Trip/a.md', 'Tour/b.md');
  await space.publish('Trip');
  await space.publish('Tour');
  await space.move({ 'Trip/a.md': null });
  const listed = async () => {
    await store.cleanupPublications(new Date());
    const links = await store.publishedLinks.list(space.own.actor, space.id);
    return links.map(({ scope, folderLeftAt }) =>
      scope.kind === 'folder' ? [scope.path, folderLeftAt !== null] : [],
    );
  };
  const both = [
    ['Tour', false],
    ['Trip', true],
  ];
  assert.deepEqual(await listed(), both);
  await space.wait(29 * 24 * 60);
  assert.deepEqual(await listed(), both);
  await space.wait(2 * 24 * 60);
  assert.deepEqual(await listed(), [['Tour', false]]);

  const ended = await workspace('Trip/a.md');
  await ended.publish('Trip');
  await ended.move({ 'Trip/a.md': null });
  await database.admin.query(
    'update publications set expires_at = now() where workspace_id = $1',
    [ended.id],
  );
  const stored = async (days: number) => {
    await store.cleanupPublications(new Date(Date.now() + days * 86_400_000));
    const { rowCount } = await database.admin.query(
      'select 1 from publications where workspace_id = $1',
      [ended.id],
    );
    return rowCount;
  };
  assert.equal(await stored(29), 1);
  assert.equal(await stored(31), 0);

  const kept = await workspace('Trip/a.md');
  await kept.publish('Trip');
  await kept.move({ 'Trip/a.md': null });
  await kept.wait(31 * 24 * 60);
  await database.admin.query(
    `update publications set revoked_at = now(), taken_down_at = now()
      where workspace_id = $1`,
    [kept.id],
  );
  await store.cleanupPublications(new Date(0));
  const { rowCount } = await database.admin.query(
    'select 1 from publications where workspace_id = $1',
    [kept.id],
  );
  assert.equal(rowCount, 1);
});

void test('a permanent deletion of another note does not close a link to an empty folder', async () => {
  const space = await workspace('other.md');
  const link = await space.publish('Trip');
  await purge(space, 'other.md');
  await space.write('Trip/a.md');
  assert.deepEqual(await link.opens(), ['Trip/a.md']);
});

void test('an attachment does not hold a link, and does not send it to another folder', async () => {
  const stays = await workspace('Trip/a.md');
  await stays.attach('Trip/scan.md');
  const held = await stays.publish('Trip');
  await stays.move({ 'Trip/a.md': 'Tour/a.md' });
  assert.deepEqual(await held.opens(), ['Tour/a.md']);

  const other = await workspace('Trip/a.md');
  await other.attach('Trip/scan.md');
  const sent = await other.publish('Trip');
  await other.move({ 'Trip/scan.md': 'Files/scan.md' });
  assert.deepEqual(await sent.opens(), ['Trip/a.md']);
  await other.move({ 'Trip/scan.md': 'Trip/scan.md' });
  await other.move({
    'Trip/a.md': 'Tour/a.md',
    'Trip/scan.md': 'Files/scan.md',
  });
  assert.deepEqual(await sent.opens(), ['Tour/a.md']);
});

void test('a link follows into a folder that has attachments, also in Trash', async () => {
  const space = await workspace('Trip/a.md');
  await space.attach('Tour/scan.md', 'Tour/old.md');
  await space.move({ 'Tour/old.md': null });
  const link = await space.publish('Trip');
  await space.move({ 'Trip/a.md': 'Tour/a.md' });
  assert.deepEqual(await link.opens(), ['Tour/a.md']);
});

void test('a link closes when only attachments stay in its folder', async () => {
  const space = await workspace('Trip/a.md');
  await space.attach('Trip/scan.md');
  const link = await space.publish('Trip');
  await space.move({ 'Trip/a.md': null });
  assert.equal(await link.opens(), 'closed');
  await space.write('Trip/new.md');
  assert.equal(await link.opens(), 'closed');
});

void test('an attachment that leaves a folder does not close its link', async () => {
  for (const leave of ['move', 'Trash', 'purge']) {
    const space = await workspace();
    await space.attach('Trip/scan.md');
    const link = await space.publish('Trip');
    if (leave === 'purge') await purge(space, 'Trip/scan.md');
    else
      await space.move({
        'Trip/scan.md': leave === 'move' ? 'Files/scan.md' : null,
      });
    assert.deepEqual(await link.opens(), [], leave);
    await space.write('Trip/a.md');
    assert.deepEqual(await link.opens(), ['Trip/a.md'], leave);
  }
});

void test('an attachment that leaves a folder does not start a rename', async () => {
  const space = await workspace('Trip/a.md');
  await space.attach('Trip/scan.md');
  const link = await space.publish('Trip');
  await space.move({ 'Trip/scan.md': 'Tour/scan.md' });
  await space.write('Trip/b.md');
  await space.move({ 'Trip/a.md': 'Tour/a.md' });
  assert.deepEqual(await link.opens(), ['Trip/b.md']);
});

void test('an attachment does not open a link again, and does not keep it closed', async () => {
  const space = await workspace('Trip/a.md');
  await space.attach('Trip/scan.md', 'new.md');
  const link = await space.publish('Trip');
  await space.move({ 'Trip/a.md': null, 'Trip/scan.md': null });
  await space.move({ 'Trip/scan.md': 'Trip/scan.md' });
  assert.equal(await link.opens(), 'closed');
  await space.move({ 'new.md': 'Trip/new.md' });
  assert.equal(await link.opens(), 'closed');
  await space.move({ 'Trip/a.md': 'Trip/a.md' });
  assert.deepEqual(await link.opens(), ['Trip/a.md']);
});

void test('a link opens again only while the workspace is below its limit of links', async () => {
  const space = await workspace('Trip/a.md');
  const link = await space.publish('Trip');
  await space.move({ 'Trip/a.md': null });
  await database.admin.query(
    `insert into publications
     select (jsonb_populate_record(p, jsonb_build_object(
       'id', gen_random_uuid(), 'folder_left_at', null, 'scope_path', 'Other',
       'token_digest', encode(sha256((p.id::text || n)::bytea), 'hex')))).*
     from publications p, generate_series(1, $2::integer) n
     where p.workspace_id = $1`,
    [space.id, maxPublishedLinksPerWorkspace],
  );
  await space.move({ 'Trip/a.md': 'Trip/a.md' });
  assert.equal(await link.opens(), 'closed');
  await space.move({ 'Trip/a.md': null });
  await database.admin.query(
    `update publications set revoked_at = now() where id = (
       select id from publications
       where workspace_id = $1 and scope_path = 'Other' limit 1)`,
    [space.id],
  );
  await space.move({ 'Trip/a.md': 'Trip/a.md' });
  assert.deepEqual(await link.opens(), ['Trip/a.md']);
});
