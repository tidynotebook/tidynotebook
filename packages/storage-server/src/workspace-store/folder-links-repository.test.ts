/** A folder link follows its folder, and it never opens more than before. */
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import {
  commitChangeset,
  createFileChangeset,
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

/** Runs an update without the triggers that keep the history as it is. */
async function rewriteHistory(
  statement: string,
  values: readonly unknown[],
): Promise<void> {
  await database.admin.query('set session_replication_role = replica');
  await database.admin.query(statement, [...values]);
  await database.admin.query('set session_replication_role = origin');
}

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

  /** Writes each note on a device of its own. */
  async write(...paths: readonly string[]): Promise<void> {
    for (const path of paths) await this.writeOn(randomUUID(), path);
  }

  async writeOn(deviceId: string, ...paths: readonly string[]): Promise<void> {
    for (const path of paths) {
      const input = { ...newNote(this.id, path, path), deviceId };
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
    for (const [table, columns] of [
      ['revisions', ['server_time']],
      ['changesets', ['server_time']],
      ['publications', ['created_at', 'folder_since', 'folder_left_at']],
    ] as const)
      await rewriteHistory(
        `update ${table} set ${columns
          .map((name) => `${name} = ${name} - make_interval(mins => $2)`)
          .join(', ')} where workspace_id = $1`,
        [this.id, minutes],
      );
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

void test('a link stays behind when the parts of a rename are more than 15 minutes apart', async () => {
  const space = await workspace('Trip/a.md', 'Trip/b.md');
  const link = await space.publish('Trip');
  await space.move({ 'Trip/a.md': 'Tour/a.md' });
  await space.wait(16);
  await space.move({ 'Trip/b.md': 'Tour/b.md' });
  assert.deepEqual(await link.opens(), []);
  await space.write('Trip/private.md');
  assert.equal(await link.opens(), 'closed');
});

void test('a link stays at a folder that the person still uses when its first notes leave', async () => {
  const space = await workspace('Blog/a.md', 'Blog/b.md');
  const link = await space.publish('Blog');
  await space.move({ 'Blog/a.md': 'Archive/a.md' });
  await space.wait(10);
  await space.writeOn('laptop', 'Blog/c.md');
  assert.deepEqual(await link.opens(), ['Blog/b.md', 'Blog/c.md']);
  await space.move({ 'Blog/b.md': 'Archive/b.md' });
  await space.write('Archive/secret.md', 'Blog/d.md');
  assert.deepEqual(await link.opens(), ['Blog/c.md', 'Blog/d.md']);
});

void test('a link never follows when a note comes into its folder before the last one leaves', async () => {
  const arrive = { 'Drafts/c.md': 'Blog/c.md' };
  const first = { 'Blog/a.md': 'Archive/a.md' };
  const last = { 'Blog/b.md': 'Archive/b.md' };
  type Case = readonly [
    changes: readonly (Moves | 'phone' | 'editor')[],
    isOpen: boolean,
  ];
  const cases: readonly Case[] = [
    [[{ ...arrive, ...first, ...last }], false],
    [[{ ...first, ...arrive, ...last }], false],
    [[first, { ...arrive, ...last }], false],
    [[arrive, { 'Drafts/c.md': null }, { ...arrive, ...first, ...last }], true],
    [[first, 'phone', last], true],
    [[first, 'editor', last], true],
  ];
  for (const [changes, isOpen] of cases) {
    const space = await workspace('Blog/a.md', 'Blog/b.md', 'Drafts/c.md');
    const link = await space.publish('Blog');
    for (const change of changes)
      if (change === 'phone')
        await space.move(arrive, { ...space.own, deviceId: 'phone' });
      else if (change === 'editor')
        await space.move(arrive, await space.join('editor'));
      else await space.move(change);
    await space.write('Archive/secret.md', 'Blog/d.md');
    assert.deepEqual(
      await link.opens(),
      isOpen ? ['Blog/c.md', 'Blog/d.md'] : 'closed',
      JSON.stringify(changes),
    );
  }
});

void test('a link does not follow notes that make room for a new one in the same change', async () => {
  const space = await workspace('Blog/a.md', 'Blog/b.md');
  const link = await space.publish('Blog');
  const created = newNote(space.id, 'Blog/c.md', 'c');
  const moved = ['a', 'b'].map((name) => {
    const note = space.note(`Blog/${name}.md`);
    return updateFileChangeset({
      workspaceId: space.id,
      fileId: note.fileId,
      revisionId: randomUUID(),
      expectedHead: note.head,
      path: `Archive/${name}.md`,
      content: workspaceText(note.path, 1),
      deleted: false,
      message: null,
      ids: submission(),
    });
  });
  const input = {
    ...created,
    deviceId: space.own.deviceId,
    expectedHeads: Object.fromEntries(
      [created, ...moved].flatMap(({ expectedHeads }) =>
        Object.entries(expectedHeads),
      ),
    ),
    revisions: [created, ...moved].flatMap(({ revisions }) => revisions),
  };
  valueOf(
    await commitChangeset(store, space.own.actor, input, input.mutationId),
  );
  await space.write('Archive/secret.md', 'Blog/d.md');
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
    assert.deepEqual(await link.opens(), []);
  }
});

void test('a link does not follow a note that left before the link opened the folder', async () => {
  const space = await workspace('Trip/a.md', 'Trip/private.md');
  await space.move({ 'Trip/private.md': 'Tour/private.md' });
  const link = await space.publish('Trip');
  await space.move({ 'Trip/a.md': 'Tour/a.md' });
  assert.deepEqual(await link.opens(), []);

  const other = await workspace('Trip/a.md', 'Tour/private.md');
  const moved = await other.publish('Trip');
  await other.move({ 'Tour/private.md': 'Archive/private.md' });
  await other.move({ 'Trip/a.md': 'Tour/a.md' });
  assert.deepEqual(await moved.opens(), ['Tour/a.md']);
  await other.move({ 'Trip/a.md': 'Archive/a.md' });
  assert.deepEqual(await moved.opens(), []);
});

void test('a link shows nothing when the notes go to more than one folder, or to no folder', async () => {
  for (const to of [
    { 'Trip/a.md': 'One/a.md', 'Trip/b.md': 'Two/b.md' },
    { 'Trip/a.md': 'a.md', 'Trip/b.md': 'b.md' },
    { 'Trip/a.md': 'Tour/other name.md', 'Trip/b.md': 'Tour/b.md' },
  ]) {
    const space = await workspace('Trip/a.md', 'Trip/b.md');
    const link = await space.publish('Trip');
    await space.move(to);
    assert.deepEqual(await link.opens(), []);
  }
});

void test('a link does not go to the folder above, or to a folder with a note in Trash', async () => {
  const above = await workspace('Work/Trip/a.md');
  const first = await above.publish('Work/Trip');
  await above.move({ 'Work/Trip/a.md': 'Work/a.md' });
  assert.deepEqual(await first.opens(), []);
  await above.write('Work/private.md');
  assert.deepEqual(await first.opens(), []);

  const trash = await workspace('Trip/a.md', 'Tour/private.md');
  await trash.move({ 'Tour/private.md': null });
  const second = await trash.publish('Trip');
  await trash.move({ 'Trip/a.md': 'Tour/a.md' });
  await trash.move({ 'Tour/private.md': 'Tour/private.md' });
  assert.deepEqual(await second.opens(), []);
});

void test('a new note in the old name holds the link when a rename in parts goes on', async () => {
  const space = await workspace('Trip/a.md', 'Trip/b.md');
  const link = await space.publish('Trip');
  await space.move({ 'Trip/a.md': 'Tour/a.md' });
  await space.write('Trip/private.md');
  await space.move({ 'Trip/b.md': 'Tour/b.md' });
  assert.deepEqual(await link.opens(), ['Trip/private.md']);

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
  for (const isOneChange of [true, false]) {
    const space = await workspace('A/a.md', 'B/b.md');
    const first = await space.publish('A');
    const second = await space.publish('B');
    const steps = [
      { 'B/b.md': 'C/b.md' },
      { 'A/a.md': 'B/a.md' },
      { 'B/b.md': 'A/b.md' },
    ];
    if (isOneChange) await space.move(steps);
    else for (const step of steps) await space.move(step);
    assert.deepEqual(await first.opens(), ['B/a.md']);
    assert.deepEqual(await second.opens(), ['A/b.md']);
  }
});

void test('a direct swap in one change moves the first link and closes the second', async () => {
  const space = await workspace('A/a.md', 'B/b.md');
  const first = await space.publish('A');
  const second = await space.publish('B');
  await space.move({ 'A/a.md': 'B/a.md', 'B/b.md': 'A/b.md' });
  assert.deepEqual(await first.opens(), ['B/a.md']);
  assert.equal(await second.opens(), 'closed');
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
  assert.deepEqual(await link.opens(), []);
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
  assert.deepEqual(await other.opens(), []);

  const edited = await workspace('Trip/a.md', 'Trip/b.md');
  const third = await edited.publish('Trip');
  await edited.move({ 'Trip/a.md': 'Trip/a.md' });
  await edited.move(
    { 'Trip/a.md': 'Tour/a.md' },
    { ...edited.own, deviceId: 'phone' },
  );
  await edited.move({ 'Trip/b.md': 'Tour/b.md' });
  assert.deepEqual(await third.opens(), []);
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
  assert.deepEqual(await link.opens(), []);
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
        .follow(
          { publicationId, path: 'Trip' },
          { to: null, arrived: [], deviceId: '' },
        ),
    ),
  );
  assert.deepEqual(await link.opens(), ['Trip/a.md']);
});

void test('a link shows nothing while its notes are in Trash, and shows them after a restore', async () => {
  const space = await workspace('Trip/a.md', 'Trip/b.md');
  const link = await space.publish('Trip');
  await space.move({ 'Trip/a.md': null, 'Trip/b.md': null });
  assert.deepEqual(await link.opens(), []);
  await space.wait(60);
  await space.move({ 'Trip/b.md': 'Trip/b.md' });
  assert.deepEqual(await link.opens(), ['Trip/b.md']);
  await space.move({ 'Trip/a.md': 'Trip/a.md' });
  assert.deepEqual(await link.opens(), ['Trip/a.md', 'Trip/b.md']);
});

void test('a link shows the notes again when a move to more folders is undone', async () => {
  const space = await workspace('Trip/a.md', 'Trip/b.md');
  const link = await space.publish('Trip');
  await space.move({ 'Trip/a.md': 'One/a.md', 'Trip/b.md': 'Two/b.md' });
  await space.move({ 'Trip/a.md': 'Trip/a.md', 'Trip/b.md': 'Trip/b.md' });
  assert.deepEqual(await link.opens(), ['Trip/a.md', 'Trip/b.md']);
});

void test('the first other note in an empty folder closes its link for good', async () => {
  const space = await workspace('Trip/a.md', 'Trip/old.md');
  await space.move({ 'Trip/old.md': 'Tour/old.md' });
  const link = await space.publish('Trip');
  await space.move({ 'Trip/a.md': null });
  await space.write('Trip/new.md');
  assert.equal(await link.opens(), 'closed');
  await space.move({ 'Trip/new.md': null });
  await space.move({ 'Trip/a.md': 'Trip/a.md' });
  assert.equal(await link.opens(), 'closed');

  const other = await workspace('Trip/a.md', 'Trip/old.md');
  await other.move({ 'Trip/old.md': 'Tour/old.md' });
  const second = await other.publish('Trip');
  await other.move({ 'Trip/a.md': null });
  await other.move({
    'Trip/a.md': 'Trip/a.md',
    'Trip/old.md': 'Trip/old.md',
  });
  assert.equal(await second.opens(), 'closed');
});

void test('a note that takes the place of the last one in the same change closes the link', async () => {
  const space = await workspace('Trip/a.md', 'All/b.md', 'Private/x.md');
  const link = await space.publish('Trip');
  await space.move({ 'Trip/a.md': 'All/a.md', 'Private/x.md': 'Trip/x.md' });
  assert.equal(await link.opens(), 'closed');
  await space.move({ 'Private/x.md': 'Tour/x.md' });
  await space.move({ 'Private/x.md': 'Trip/x.md' });
  assert.equal(await link.opens(), 'closed');
  await space.move({ 'Trip/a.md': 'Trip/a.md' });
  assert.equal(await link.opens(), 'closed');
});

void test('a note that was there before the first one left holds the link', async () => {
  const space = await workspace('Blog/a.md', 'Blog/b.md');
  const link = await space.publish('Blog');
  await space.move({ 'Blog/a.md': null });
  await space.write('Blog/c.md');
  await space.move({ 'Blog/b.md': 'Archive/b.md' });
  assert.deepEqual(await link.opens(), ['Blog/c.md']);
  await space.write('Archive/secret.md');
  assert.deepEqual(await link.opens(), ['Blog/c.md']);

  const same = await workspace('Blog/a.md', 'Blog/b.md', 'Blog/c.md');
  const edited = await same.publish('Blog');
  await same.move({ 'Blog/a.md': 'Archive/a.md', 'Blog/b.md': 'Blog/b.md' });
  // The changeset and its revisions can have the same time.
  await rewriteHistory(
    `update revisions r set server_time = c.server_time from changesets c
      where c.workspace_id = r.workspace_id and c.id = r.changeset_id
        and r.workspace_id = $1`,
    [same.id],
  );
  await same.move({ 'Blog/c.md': 'Archive/c.md' });
  assert.deepEqual(await edited.opens(), ['Blog/b.md']);

  const third = await workspace('Blog/a.md', 'Blog/b.md');
  const other = await third.publish('Blog');
  await third.move({ 'Blog/a.md': 'Drafts/a.md' });
  await third.write('Blog/c.md');
  await third.move({ 'Blog/b.md': 'Archive/b.md' });
  assert.deepEqual(await other.opens(), ['Blog/c.md']);

  const twice = await workspace('Blog/a.md', 'Blog/b.md');
  const last = await twice.publish('Blog');
  await twice.move({ 'Blog/b.md': 'Archive/b.md' });
  await twice.move({ 'Blog/b.md': 'Blog/b.md' });
  await twice.write('Blog/c.md');
  await twice.move({ 'Blog/a.md': null, 'Blog/b.md': 'Archive/b.md' });
  assert.deepEqual(await last.opens(), ['Blog/c.md']);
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
  assert.deepEqual(await from.opens(), []);
  assert.deepEqual(await there.opens(), ['Tour/a.md', 'Tour/b.md']);
});

void test('a folder that was published while it was empty stays open for its first notes', async () => {
  const space = await workspace('Trip/before.md');
  await space.move({ 'Trip/before.md': 'before.md' });
  const link = await space.publish('Trip');
  assert.deepEqual(await link.opens(), []);
  await space.write('Trip/a.md');
  assert.deepEqual(await link.opens(), ['Trip/a.md']);
  await space.move({ 'Trip/a.md': null });
  await space.write('Trip/b.md');
  assert.equal(await link.opens(), 'closed');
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

void test('a permanent deletion of the last note leaves nothing that can come back', async () => {
  for (const first of ['Trash', 'folder', 'empty folder']) {
    const space = await workspace();
    if (first !== 'empty folder') await space.write('Trip/a.md');
    const link = await space.publish('Trip');
    if (first === 'empty folder') await space.write('Trip/a.md');
    if (first !== 'folder') await space.move({ 'Trip/a.md': null });
    await purge(space, 'Trip/a.md');
    assert.deepEqual(await link.opens(), []);
    await space.write('Trip/new.md');
    assert.equal(await link.opens(), 'closed', first);
  }
});

/** Runs changes on a server that does not have the rule. */
async function onOlderServer(run: () => Promise<void>): Promise<void> {
  const current = store;
  store = {
    ...current,
    transact: (actor, workspaceId, work, options) =>
      current.transact(
        actor,
        workspaceId,
        (tx) =>
          work({
            ...tx,
            folderLinks: () => ({
              list: () => Promise.resolve([]),
              follow: () => Promise.resolve(),
            }),
          }),
        options,
      ),
  };
  try {
    await run();
  } finally {
    store = current;
  }
}

void test('a link that an older server left behind closes with the first other note', async () => {
  const space = await workspace('Trip/a.md', 'Trip/b.md', 'Tour/c.md');
  const link = await space.publish('Trip');
  await database.admin.query(
    'update publications set folder_since = null where workspace_id = $1',
    [space.id],
  );
  await onOlderServer(() =>
    space.move({ 'Trip/a.md': 'Way/a.md', 'Trip/b.md': 'Way/b.md' }),
  );
  await space.wait(60);
  await space.move({ 'Trip/a.md': 'Trip/a.md' });
  assert.deepEqual(await link.opens(), ['Trip/a.md']);
  await space.move({ 'Trip/a.md': null });
  await space.move({ 'Tour/c.md': 'Trip/c.md' });
  assert.equal(await link.opens(), 'closed');

  const empty = await workspace();
  const first = await empty.publish('Trip');
  await onOlderServer(async () => {
    await empty.write('Trip/a.md');
    await empty.move({ 'Trip/a.md': null });
  });
  await empty.write('Trip/private.md');
  assert.equal(await first.opens(), 'closed');
});

void test('a closed link stays in the list of the owner for 30 days and takes no place', async () => {
  const space = await workspace('Trip/a.md', 'Tour/b.md');
  await space.publish('Trip');
  await space.publish('Tour');
  await space.move({ 'Trip/a.md': null });
  await space.write('Trip/new.md');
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
  await ended.write('Trip/new.md');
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
  await kept.write('Trip/new.md');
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

void test('an attachment is no note of a folder', async () => {
  const space = await workspace('Trip/a.md');
  await space.attach('Trip/scan.md', 'Files/other.md');
  const link = await space.publish('Trip');
  await space.move({ 'Trip/a.md': null, 'Trip/scan.md': null });
  await space.move({
    'Trip/scan.md': 'Trip/scan.md',
    'Files/other.md': 'Trip/other.md',
  });
  assert.deepEqual(await link.opens(), []);
  await space.move({ 'Trip/a.md': 'Trip/a.md' });
  assert.deepEqual(await link.opens(), ['Trip/a.md']);
  await space.move({ 'Trip/a.md': null });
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

type Place = { readonly path: string; readonly deleted: boolean };

/** The places of all notes after one change, and who made the change when. */
type Moment = {
  readonly minute: number;
  readonly deviceId: string;
  readonly places: Map<string, Place>;
};

type Touch = {
  readonly note: string;
  readonly place: Place;
  /** The index of its moment. */
  readonly moment: number;
};

type ModelLink = {
  path: string;
  /** The moment in which the link came to its present folder. */
  since: number;
  closed: boolean;
  isNew: boolean;
};

const isLiveIn = (folder: string, place: Place | undefined) =>
  place !== undefined && !place.deleted && place.path.startsWith(folder + '/');

/** The rule of the folder links, told over a full record of each moment. */
class Model {
  readonly moments: Moment[] = [{ minute: 0, deviceId: '', places: new Map() }];
  /** Each change of a note, in the order of the request. */
  readonly touches: Touch[] = [];
  readonly links: ModelLink[] = [];
  minute = 0;

  get now(): Map<string, Place> {
    return this.moments.at(-1)?.places ?? new Map();
  }

  was(moment: number, folder: string, note: string): boolean {
    return isLiveIn(folder, this.moments[moment]?.places.get(note));
  }

  liveIn(folder: string): string[] {
    return [...this.now].flatMap(([note, place]) =>
      isLiveIn(folder, place) ? [note] : [],
    );
  }

  publish(folder: string): void {
    this.links.push({
      path: folder,
      since: this.moments.length - 1,
      closed: false,
      isNew: this.liveIn(folder).length === 0,
    });
  }

  change(
    changes: ReadonlyMap<string, Place | null>,
    deviceId: string,
    hasRule: boolean,
  ): void {
    const places = new Map(this.now);
    for (const [note, place] of changes)
      if (place === null) places.delete(note);
      else places.set(note, place);
    const moment = this.moments.length;
    this.moments.push({ minute: this.minute, deviceId, places });
    for (const [note, place] of changes)
      if (place !== null) this.touches.push({ note, place, moment });
    if (hasRule)
      for (const link of this.links) if (!link.closed) this.#follow(link);
    for (const [note, place] of changes)
      if (place === null)
        for (const moment of this.moments) moment.places.delete(note);
  }

  #follow(link: ModelLink): void {
    const last = this.moments.length - 1;
    const here = this.liveIn(link.path);
    const before = [...(this.moments[last - 1]?.places ?? [])];
    const arrived = here.filter((note) => !this.was(last - 1, link.path, note));
    const left = before.filter(
      ([note, place]) => isLiveIn(link.path, place) && !here.includes(note),
    );
    if (arrived.length + left.length === 0) return;
    const to = this.#target(link, left);
    if (to !== null) {
      Object.assign(link, { path: to, since: last, isNew: false });
      return;
    }
    const during = this.moments.slice(link.since, last);
    const wasOn = (note: string) =>
      during.some(({ places }) => isLiveIn(link.path, places.get(note)));
    const isFirst =
      link.isNew &&
      !during.some(({ places }) =>
        [...places].some(
          ([note, place]) =>
            !arrived.includes(note) && isLiveIn(link.path, place),
        ),
      );
    if (arrived.length === here.length && !isFirst)
      link.closed = !arrived.every(wasOn);
    link.isNew = false;
  }

  /** The folder that the link follows its notes to, or `null`. */
  #target(link: ModelLink, left: readonly [string, Place][]): string | null {
    const last = this.moments.length - 1;
    const folders = new Set(
      left.flatMap(([note, { path }]) => {
        const next = this.now.get(note);
        if (next === undefined || next.deleted) return [];
        const rest = path.slice(link.path.length);
        return [
          next.path.endsWith(rest) ? next.path.slice(0, -rest.length) : '',
        ];
      }),
    );
    const [to = ''] = folders;
    if (folders.size !== 1 || to === '' || link.path.startsWith(to + '/'))
      return null;
    const below = (place: Place) => place.path.startsWith(to + '/');
    if ([...this.now.values()].some((place) => place.deleted && below(place)))
      return null;
    const leaves = this.liveIn(to).map((note) =>
      this.moments.findLastIndex(
        ({ minute, deviceId }, moment) =>
          moment > link.since &&
          this.minute - minute < 15 &&
          deviceId === this.moments[last]?.deviceId &&
          this.was(moment - 1, link.path, note) &&
          !this.was(moment, link.path, note),
      ),
    );
    if (leaves.includes(-1)) return null;
    const first = Math.min(...leaves);
    const here = this.liveIn(link.path);
    const steps = this.touches.filter(({ moment }) => moment === last);
    const cameAt = steps.findIndex(
      ({ note }) => here.includes(note) && !this.was(last - 1, link.path, note),
    );
    const leftAt = steps.findLastIndex(
      ({ note }) => !here.includes(note) && this.was(last - 1, link.path, note),
    );
    const stillUsed =
      (cameAt >= 0 && cameAt < leftAt) ||
      this.touches.some(
        ({ note, place, moment }) =>
          moment >= first &&
          moment < last &&
          here.includes(note) &&
          isLiveIn(link.path, place),
      );
    return stillUsed ||
      here.some((note) => this.was(first - 1, link.path, note))
      ? null
      : to;
  }
}

/** Numbers from 0 to 1 that are the same for each run of one seed. */
function randomNumbers(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 48_271) % 2_147_483_647;
    return state / 2_147_483_647;
  };
}

const dayFolders = ['Trip', 'Tour', 'Work/Trip', 'Work', 'All', 'Trip/Day'];
const dayDevices = ['laptop', 'laptop', 'laptop', 'phone'];

/** A day of random changes, with the expected answer of each link after each. */
class Day {
  readonly model = new Model();
  readonly links: Awaited<ReturnType<Workspace['publish']>>[] = [];
  readonly space: Workspace;
  /** What each link showed after the last change, and all that it showed. */
  readonly #shown: {
    path: string;
    isNew: boolean;
    notes: readonly string[];
    readonly ever: Set<string>;
  }[] = [];
  readonly #random: () => number;
  #hasRule = true;
  #undo: (readonly [string, Place])[] = [];
  readonly #told: string[] = [];

  constructor(space: Workspace, seed: number) {
    this.space = space;
    this.#random = randomNumbers(seed);
  }

  #pick<T>(values: readonly T[]): T {
    const value = values[Math.floor(this.#random() * values.length)];
    if (value === undefined) throw new Error('There is nothing to pick from.');
    return value;
  }

  async #run(work: () => Promise<void>): Promise<void> {
    await (this.#hasRule ? work() : onOlderServer(work));
  }

  async write(folder = this.#pick(dayFolders)): Promise<void> {
    const name = `${folder}/n${String(this.#told.length)}.md`;
    const deviceId = this.#pick(dayDevices);
    this.#told.push(`${deviceId} writes ${name}`);
    await this.#run(() => this.space.writeOn(deviceId, name));
    this.model.change(
      new Map([[name, { path: name, deleted: false }]]),
      deviceId,
      this.#hasRule,
    );
    await this.#check();
  }

  async move(wanted: readonly (readonly [string, Place])[]): Promise<void> {
    if (wanted.length === 0) return;
    // A note keeps its present path when it goes to Trash.
    const changes = wanted.map(([note, { path, deleted }]) => {
      const now = this.model.now.get(note)?.path ?? path;
      return [note, { path: deleted ? now : path, deleted }] as const;
    });
    const deviceId = this.#pick(dayDevices);
    this.#told.push(`${deviceId} moves ${JSON.stringify(changes)}`);
    this.#undo = changes.flatMap(([note]) => {
      const place = this.model.now.get(note);
      return place === undefined ? [] : [[note, place] as const];
    });
    const moves = Object.fromEntries(
      changes.map(([note, { path, deleted }]) => [note, deleted ? null : path]),
    );
    await this.#run(() =>
      this.space.move(moves, { ...this.space.own, deviceId }),
    );
    this.model.change(new Map(changes), deviceId, this.#hasRule);
    await this.#check();
  }

  async #rename(): Promise<void> {
    const from = this.#pick(dayFolders);
    const to = this.#pick(dayFolders);
    const changes = this.model.liveIn(from).flatMap((note) => {
      const path = this.model.now.get(note)?.path.replace(from, to);
      return path === undefined
        ? []
        : [[note, { path, deleted: false }] as const];
    });
    const part = this.#random() < 0.6 ? changes.length : 1;
    await this.move(changes.slice(0, part));
    if (this.#random() < 0.3) await this.step();
    await this.move(
      changes
        .slice(part)
        .filter(([note]) => this.model.now.get(note)?.deleted === false),
    );
  }

  async step(): Promise<void> {
    const all = [...this.model.now];
    const kind = this.#random();
    if (kind < 0.22) await this.write();
    else if (kind < 0.47) await this.#rename();
    else if (kind < 0.62) {
      const some = all.filter(() => this.#random() < 0.3);
      await this.move(
        some.map(([note, { path }]) => {
          const name = path.slice(path.lastIndexOf('/') + 1);
          const chance = this.#random();
          if (chance < 0.3) return [note, { path, deleted: true }];
          const next = `${this.#pick(dayFolders)}/${name}`;
          return [note, { path: chance < 0.8 ? next : path, deleted: false }];
        }),
      );
    } else if (kind < 0.72) {
      const folder = this.#pick(dayFolders);
      const deleted = this.#random() < 0.5;
      await this.move(
        all.flatMap(([note, place]) =>
          place.deleted !== deleted && place.path.startsWith(folder + '/')
            ? [[note, { path: place.path, deleted }] as const]
            : [],
        ),
      );
    } else if (kind < 0.84)
      await this.move(this.#undo.filter(([note]) => this.model.now.has(note)));
    else if (kind < 0.88) await this.#purge();
    else if (kind < 0.95) {
      const minutes = Math.ceil(this.#random() * 20);
      this.#told.push(`wait ${String(minutes)}`);
      await this.space.wait(minutes);
      this.model.minute += minutes;
    } else if (this.links.length < 4) await this.publish();
  }

  async #purge(): Promise<void> {
    const trash = [...this.model.now].filter(([, { deleted }]) => deleted);
    if (trash.length === 0 || !this.#hasRule) return;
    const [note] = this.#pick(trash);
    this.#told.push(`purge ${note}`);
    await purge(this.space, note);
    this.model.change(new Map([[note, null]]), '', true);
    await this.#check();
  }

  async publish(): Promise<void> {
    const folder = this.#pick(dayFolders);
    this.#told.push(`publish ${folder}`);
    this.links.push(await this.space.publish(folder));
    this.model.publish(folder);
    await this.#check();
  }

  /** Puts another release on the server, with the links as that one has them. */
  release(): void {
    this.#hasRule = !this.#hasRule;
    this.#told.push(this.#hasRule ? 'this release' : 'the release before');
  }

  /**
   * Each link shows what the model says. A note that it never showed can only
   * join notes that the link shows, or be a first note.
   */
  async #check(): Promise<void> {
    const story = this.#told.join('\n');
    for (const [index, link] of this.links.entries()) {
      const model = this.model.links[index];
      if (model === undefined) throw new Error('The model has no such link.');
      const { path, isNew } = model;
      const notes = model.closed ? [] : this.model.liveIn(path);
      const paths = notes.map((note) => this.model.now.get(note)?.path ?? '');
      const opened = await link.opens();
      assert.deepEqual(
        opened === 'closed' ? opened : opened.toSorted(),
        model.closed ? 'closed' : paths.toSorted(),
        story,
      );
      const last = this.#shown[index];
      if (last === undefined) {
        this.#shown.push({ path, isNew, notes, ever: new Set(notes) });
        continue;
      }
      if (this.#hasRule)
        assert.ok(
          last.isNew ||
            notes.every((note) => last.ever.has(note)) ||
            (last.path === path &&
              notes.some((note) => last.notes.includes(note))),
          story,
        );
      for (const note of notes) last.ever.add(note);
      Object.assign(last, { path, isNew, notes });
    }
  }
}

void test('on random days, a link shows only notes that were on it or that join them', async () => {
  const days = 8;
  for (let seed = 1; seed <= days; seed += 1) {
    const day = new Day(await workspace(), seed);
    for (const folder of ['Trip', 'Trip', 'Tour', 'All'])
      await day.write(folder);
    await day.publish();
    for (let step = 0; step < 30; step += 1) {
      if (step === 10 || step === 16) day.release();
      await day.step();
    }
  }
});
