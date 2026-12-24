import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import {
  listTaggedNotes,
  listTags,
  type Actor,
  type WorkspaceStore,
} from '@tidynotebook/core';
import pg from 'pg';
import { actorOf, addMember, signUp } from '../testing/accounts.ts';
import {
  changeNote,
  valueOf,
  writeNote,
  type Note,
} from '../testing/content.ts';
import { openTestDatabase, type TestDatabase } from '../testing/database.ts';
import { createDocumentService } from './document-service.ts';
import { createTagFill, type TagFillLimits } from './tag-fill.ts';
import {
  openWorkspaceStore,
  type WorkspaceStoreHandle,
} from './workspace-store/index.ts';

let database: TestDatabase;
let store: WorkspaceStoreHandle;
let pool: pg.Pool;
let names = 0;

before(async () => {
  database = await openTestDatabase();
  store = openWorkspaceStore(database.appUrl, createDocumentService());
  pool = new pg.Pool({ connectionString: database.appUrl, max: 2 });
});
after(async () => {
  await pool.end();
  await store.close();
  await database[Symbol.asyncDispose]();
});

/** A workspace whose notes an older server saved: they have text and no tag. */
async function openOld(texts: readonly string[]) {
  names += 1;
  const account = await signUp(database, `old${String(names)}`);
  const { workspaceId } = account;
  const actor = actorOf(account, workspaceId, 'owner');
  const notes: Note[] = [];
  for (const [index, text] of texts.entries())
    notes.push(
      await writeNote(store, actor, workspaceId, `${String(index)}.md`, text),
    );
  await database.admin.query('delete from note_tags where workspace_id = $1', [
    workspaceId,
  ]);
  return {
    workspaceId,
    actor,
    notes,
    unread: () => unread(actor, workspaceId),
  };
}

const unread = (actor: Actor, workspaceId: string) =>
  store.transact(actor, workspaceId, (tx) => tx.notesToRead(), {
    readOnly: true,
  });

/** A fill over the runtime role, with one step after each read of notes. */
function fillWith(
  limits: Partial<TagFillLimits>,
  afterRead: () => Promise<unknown> = () => Promise.resolve(),
) {
  const transact: WorkspaceStore['transact'] = async (...call) => {
    const value = await store.transact(...call);
    await afterRead();
    return value;
  };
  return createTagFill(
    { transact },
    async (run) => {
      const client = await pool.connect();
      try {
        return await run(client);
      } finally {
        client.release();
      }
    },
    { answerMs: 60_000, restMs: 0, ...limits },
  );
}

/** The store with a fill that a read waits for, also on a slow computer. */
const patientStore = () => ({
  transact: store.transact,
  fillTags: fillWith({}).fillTags,
});

const tagsOf = async (actor: Actor, workspaceId: string) =>
  valueOf(await listTags(patientStore(), actor, workspaceId)).tags.map(
    ({ name, notes }) => `${name} ${String(notes)}`,
  );

void test('the first read of the tags reads the notes that have none', async () => {
  const {
    workspaceId,
    actor,
    unread: left,
  } = await openOld(['#Area/One', 'No tag', '#area and #two']);
  assert.equal(await left(), 3);
  assert.deepEqual(await tagsOf(actor, workspaceId), [
    'Area 2',
    'Area/One 1',
    'two 1',
  ]);
  assert.equal(await left(), 0);
});

void test('a member who can only read fills the tags, and a stranger does not', async () => {
  const { workspaceId, unread: left } = await openOld(['#one']);
  const stranger = await signUp(database, 'stranger');
  await fillWith({}).fillTags(
    actorOf(stranger, workspaceId, 'viewer'),
    workspaceId,
  );
  assert.equal(await left(), 1);
  const viewer = await signUp(database, 'viewer');
  await addMember(database, workspaceId, viewer, 'viewer');
  const page = valueOf(
    await listTaggedNotes(
      patientStore(),
      actorOf(viewer, workspaceId, 'viewer'),
      workspaceId,
      'one',
    ),
  );
  assert.deepEqual(
    [page.notes.map(({ path }) => path), page.notesToRead],
    [['0.md'], 0],
  );
});

void test('a save during the fill keeps its own tags', async () => {
  const { workspaceId, actor, notes, unread: left } = await openOld(['#first']);
  let saved = false;
  await fillWith({}, async () => {
    if (saved || notes[0] === undefined) return;
    saved = true;
    valueOf(
      await changeNote(store, actor, workspaceId, notes[0], {
        text: '#second',
      }),
    );
  }).fillTags(actor, workspaceId);
  assert.equal(await left(), 0);
  assert.deepEqual(await tagsOf(actor, workspaceId), ['second 1']);
});

void test('a fill that stops goes on at the next read', async () => {
  const {
    workspaceId,
    actor,
    unread: left,
  } = await openOld(
    Array.from({ length: 5 }, (_, index) => `#n${String(index)}`),
  );
  let reads = 0;
  const fill = fillWith({ batchNotes: 2 }, () => {
    reads += 1;
    if (reads === 2) void fill.stop();
    return Promise.resolve();
  });
  await fill.fillTags(actor, workspaceId);
  assert.equal(await left(), 1);
  await fill.fillTags(actor, workspaceId);
  assert.equal(await left(), 1);
  await fillWith({ batchNotes: 2 }).fillTags(actor, workspaceId);
  assert.equal(await left(), 0);
});

void test('a fill stops when the person loses the access', async () => {
  const { workspaceId, unread: left } = await openOld(['#a', '#b', '#c']);
  const guest = await signUp(database, 'guest');
  await addMember(database, workspaceId, guest, 'viewer');
  let reads = 0;
  await fillWith({ batchNotes: 1 }, async () => {
    reads += 1;
    if (reads === 2)
      await database.admin.query(
        'delete from memberships where workspace_id = $1 and account_id = $2',
        [workspaceId, guest.accountId],
      );
  }).fillTags(actorOf(guest, workspaceId, 'viewer'), workspaceId);
  assert.equal(await left(), 2);
});

void test('one fill works at a time, and a full queue takes no other', async () => {
  const [one, two, three] = [
    await openOld(['#a', '#b']),
    await openOld(['#c']),
    await openOld(['#d']),
  ];
  const seen: number[][] = [];
  const fill = fillWith({ batchNotes: 1, waiting: 2 }, async () => {
    seen.push([await one.unread(), await two.unread()]);
  });
  await Promise.all(
    [one, two, three, one].map(({ actor, workspaceId }) =>
      fill.fillTags(actor, workspaceId),
    ),
  );
  assert.deepEqual(seen, [
    [2, 1],
    [1, 1],
    [0, 1],
    [0, 1],
    [0, 0],
  ]);
  assert.equal(await three.unread(), 1);
});

void test('a read does not wait for a long fill', async () => {
  const { workspaceId, actor, unread: left } = await openOld(['#a']);
  const gate = Promise.withResolvers<void>();
  const fill = fillWith({ answerMs: 5 }, () => gate.promise);
  await fill.fillTags(actor, workspaceId);
  assert.equal(await left(), 1);
  gate.resolve();
  await fill.stop();
  assert.equal(await left(), 0);
});
