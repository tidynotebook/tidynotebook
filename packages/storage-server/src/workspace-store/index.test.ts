import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import {
  commitChangeset,
  getChanges,
  getSnapshotPage,
  listFiles,
  listHistory,
  purgeFiles,
  readFile,
  readPublishedNote,
  readRevision,
  searchFiles,
  startSnapshot,
  taskListSorts,
  type Actor,
  type TaskListKind,
} from '@tidynotebook/core';
import {
  actorOf,
  addMember,
  connectApp,
  signUp,
  type TestAccount,
} from '../../testing/accounts.ts';
import {
  changeNote,
  newNote,
  refusalOf,
  valueOf,
  writeNote,
  writeTask,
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

async function owner(): Promise<TestAccount & { readonly actor: Actor }> {
  names += 1;
  const account = await signUp(database, `person${String(names)}`);
  return { ...account, actor: actorOf(account, account.workspaceId, 'owner') };
}

void test('a retry of a save answers the first save, and writes nothing', async () => {
  const { actor, workspaceId } = await owner();
  const input = newNote(workspaceId, 'plan.md', 'First line');
  const first = valueOf(await commitChangeset(store, actor, input, 'one'));
  const again = valueOf(await commitChangeset(store, actor, input, 'one'));
  assert.deepEqual(again, first);
  assert.equal(
    refusalOf(await commitChangeset(store, actor, input, 'two')),
    'mutation_reused',
  );
  const page = valueOf(
    await listFiles(store, actor, workspaceId, {
      sort: 'path',
      cursor: null,
      limit: 10,
    }),
  );
  assert.deepEqual(
    page.files.map(({ path }) => path),
    ['plan.md'],
  );
});

void test('history marks the save of an app only for its owner, with a name until its access ends', async () => {
  const person = await owner();
  const { actor, workspaceId } = person;
  const member = await signUp(database, 'reader');
  await addMember(database, workspaceId, member, 'editor');
  const appGrantId = await connectApp(database, person, 'Paper Boat');
  const app = { ...actor, appGrantId };
  const note = await writeNote(store, app, workspaceId, 'app.md', 'One');
  const marks = async (reader: Actor) =>
    valueOf(
      await listHistory(store, reader, workspaceId, note.fileId),
    ).revisions.map(({ text, app: writer }) => [text, writer]);
  assert.deepEqual(await marks(actor), [['One', { name: 'Paper Boat' }]]);
  assert.deepEqual(await marks(actorOf(member, workspaceId, 'editor')), [
    ['One', undefined],
  ]);

  await database.admin.query('delete from auth_oauth_consent where id = $1', [
    appGrantId,
  ]);
  const { rows } = await database.admin.query(
    'select count(*)::integer as count from app_sources',
  );
  assert.deepEqual(rows, [{ count: 0 }]);
  const later = valueOf(
    await changeNote(store, app, workspaceId, note, { text: 'Two' }),
  );
  const head = later.revisions[0]?.revisionId ?? '';
  valueOf(
    await changeNote(
      store,
      actor,
      workspaceId,
      { ...note, head },
      { text: 'Three' },
    ),
  );
  assert.deepEqual(await marks(actor), [
    ['Three', undefined],
    ['Two', { name: null }],
    ['One', { name: null }],
  ]);
});

void test('a note opens with its latest version and the document of that version', async () => {
  const { actor, workspaceId } = await owner();
  const first = await writeNote(store, actor, workspaceId, 'plan.md', 'One');
  valueOf(await changeNote(store, actor, workspaceId, first, { text: 'Two' }));

  const { head } = valueOf(
    await readFile(store, actor, workspaceId, first.fileId),
  );
  assert.ok(head);
  assert.equal(head.text, 'Two');
  assert.deepEqual(head.parents, [first.head]);
  assert.ok(head.document);
  const version = (id: string) =>
    readRevision(store, actor, workspaceId, id).then(valueOf);
  assert.deepEqual(await version(head.revisionId), head);
  assert.equal((await version(first.head)).document, null);
});

void test('a save keeps one live note on each path', async () => {
  const { actor, workspaceId } = await owner();
  const one = await writeNote(store, actor, workspaceId, 'one.md', 'One');
  const taken = newNote(workspaceId, 'one.md', 'Two');
  assert.equal(
    refusalOf(await commitChangeset(store, actor, taken, 'taken')),
    'path_conflict',
  );
  valueOf(await changeNote(store, actor, workspaceId, one, 'delete'));
  valueOf(
    await commitChangeset(
      store,
      actor,
      { ...taken, mutationId: randomUUID() },
      'free',
    ),
  );
});

void test('a rename also changes the links of other notes', async () => {
  const { actor, workspaceId } = await owner();
  const target = await writeNote(store, actor, workspaceId, 'old.md', 'Target');
  const source = await writeNote(
    store,
    actor,
    workspaceId,
    'source.md',
    'See [the note](old.md).',
  );
  valueOf(
    await changeNote(store, actor, workspaceId, target, {
      text: 'Target',
      path: 'new.md',
    }),
  );
  const read = valueOf(
    await readFile(store, actor, workspaceId, source.fileId),
  );
  assert.equal(read.head?.text, 'See [the note](new.md).');
  const backlinks = await store.transact(actor, workspaceId, (tx) =>
    tx.backlinks('new.md', 10),
  );
  assert.deepEqual(
    backlinks.map(({ path }) => path),
    ['source.md'],
  );
});

void test('a note with more links than one statement takes keeps all of them', async () => {
  const { actor, workspaceId } = await owner();
  const count = 14_000;
  const text = Array.from(
    { length: count },
    (_, index) => `- [${String(index)}](n${String(index)}.md)`,
  ).join('\n');
  const note = await writeNote(store, actor, workspaceId, 'index.md', text);
  const stored = await database.admin.query(
    'select count(*)::int as links from note_links where source_file_id = $1',
    [note.fileId],
  );
  assert.deepEqual(stored.rows, [{ links: count }]);
  for (const target of ['n0.md', `n${String(count - 1)}.md`])
    assert.deepEqual(
      (
        await store.transact(actor, workspaceId, (tx) =>
          tx.backlinks(target, 10),
        )
      ).map(({ path }) => path),
      ['index.md'],
    );
});

void test('the tags follow each save and the trash', async () => {
  const { actor, workspaceId } = await owner();
  const tags = () => store.transact(actor, workspaceId, (tx) => tx.tags(10));
  const notesOf = async (key: string) =>
    (
      await store.transact(actor, workspaceId, (tx) => tx.taggedNotes(key, 10))
    ).map(({ path }) => path);
  const one = await writeNote(store, actor, workspaceId, 'b.md', '#Area/One');
  const two = await writeNote(store, actor, workspaceId, 'a.md', '#area #Area');
  await writeNote(store, actor, workspaceId, 'c.md', '#Area');
  assert.deepEqual(await tags(), [
    { key: 'area', name: 'Area', notes: 3 },
    { key: 'area/one', name: 'Area/One', notes: 1 },
  ]);
  assert.deepEqual(await notesOf('area'), ['a.md', 'b.md', 'c.md']);
  assert.deepEqual(
    (
      await store.transact(actor, workspaceId, (tx) =>
        tx.taggedNotes('area', 10, { path: 'a.md', fileId: two.fileId }),
      )
    ).map(({ path }) => path),
    ['b.md', 'c.md'],
  );

  valueOf(
    await changeNote(store, actor, workspaceId, two, {
      text: 'No tag',
      path: 'd.md',
    }),
  );
  valueOf(await changeNote(store, actor, workspaceId, one, 'delete'));
  assert.deepEqual(await notesOf('area'), ['c.md']);
  assert.deepEqual(await notesOf('area/one'), []);
  assert.deepEqual(await notesOf(''), []);
});

void test('a tag has the spelling of the page Tags on each level', async () => {
  // The same notes and names as in `packages/sync/src/tag-list.test.ts`.
  const { actor, workspaceId } = await owner();
  const notes = [
    '#Area/Topic #Area/Topic #Area/Other',
    '#area/topic',
    '#area/new',
    '#Zeta/Low',
    '#zeta/low',
    '#Émile',
    '#émile',
  ];
  for (const [index, text] of notes.entries())
    await writeNote(store, actor, workspaceId, `${String(index)}.md`, text);
  const tags = await store.transact(actor, workspaceId, (tx) => tx.tags(20));
  assert.deepEqual(
    tags.map(({ name, notes }) => `${name} ${String(notes)}`),
    [
      'area 3',
      'area/new 1',
      'area/Other 1',
      'area/Topic 2',
      'Zeta 2',
      'Zeta/Low 2',
      'Émile 2',
    ],
  );
  const later = await store.transact(actor, workspaceId, (tx) =>
    tx.tags(1, 'area/other'),
  );
  assert.deepEqual(
    later.map(({ name }) => name),
    ['area/Topic'],
  );
});

void test('the tags of a save that an older server made do not count', async () => {
  const { actor, workspaceId } = await owner();
  const note = await writeNote(store, actor, workspaceId, 'a.md', '#old');
  await database.admin.query(
    'update note_tags set revision_id = gen_random_uuid() where file_id = $1',
    [note.fileId],
  );
  assert.deepEqual(
    await store.transact(actor, workspaceId, (tx) => tx.tags(10)),
    [],
  );
});

void test('a save above the storage limit writes nothing', async () => {
  const { accountId, actor, workspaceId } = await owner();
  await database.admin.query(
    'update accounts set limit_bytes = 1 where id = $1',
    [accountId],
  );
  const input = newNote(workspaceId, 'large.md', 'Too much');
  assert.equal(
    refusalOf(await commitChangeset(store, actor, input, 'large')),
    'quota',
  );
  assert.equal(
    refusalOf(
      await readFile(
        store,
        actor,
        workspaceId,
        input.revisions[0]?.fileId ?? '',
      ),
    ),
    'not_found',
  );
});

void test('a device catches up from its cursor and starts from a snapshot', async () => {
  const { actor, workspaceId } = await owner();
  const note = await writeNote(store, actor, workspaceId, 'a.md', 'A');
  await writeNote(store, actor, workspaceId, 'b.md', 'B');
  const taskId = randomUUID();
  valueOf(
    await writeTask(store, actor, workspaceId, taskId, {
      kind: 'create',
      task: {
        id: taskId,
        occurrenceId: randomUUID(),
        title: 'T',
        position: 'a',
      },
    }),
  );
  const areas = { notes: true, tasks: true };
  const snapshot = valueOf(
    await startSnapshot(store, actor, workspaceId, { syncVersion: 2, areas }),
  );
  const page = valueOf(
    await getSnapshotPage(store, actor, workspaceId, {
      token: snapshot.token,
      areas,
    }),
  );
  assert.equal(page.totalItems, 3);

  valueOf(await changeNote(store, actor, workspaceId, note, 'delete'));
  valueOf(
    await purgeFiles(
      store,
      actor,
      workspaceId,
      [note.fileId],
      randomUUID(),
      'purge',
    ),
  );
  valueOf(
    await writeTask(store, actor, workspaceId, taskId, {
      kind: 'trash',
      trashToken: randomUUID(),
    }),
  );
  const after = valueOf(
    await getChanges(store, actor, workspaceId, {
      version: 2,
      areas,
      cursor: snapshot.cursor,
    }),
  );
  assert.deepEqual(
    after.changes.map(({ kind }) => kind),
    ['purge', 'purge', 'task'],
  );
  assert.deepEqual(
    valueOf(
      await getChanges(store, actor, workspaceId, {
        version: 2,
        areas,
        cursor: after.nextCursor,
      }),
    ).changes,
    [],
  );
  assert.equal(
    refusalOf(
      await getSnapshotPage(store, actor, workspaceId, {
        token: snapshot.token,
        areas,
      }),
    ),
    'snapshot_required',
  );

  const later = new Date(Date.now() + 400 * 24 * 60 * 60 * 1000);
  const removed = await store.cleanupSync(later);
  assert.ok(removed.oldChanges > 0 && removed.expiredSnapshots > 0);
  assert.equal(
    refusalOf(
      await getChanges(store, actor, workspaceId, { version: 2, cursor: '0' }),
    ),
    'snapshot_required',
  );
});

void test('a cursor mark stays equal until the history of the cursor is lost', async () => {
  const { actor, workspaceId } = await owner();
  const areas = { notes: true, tasks: true };
  const changes = (cursor: string, cursorMark?: string, by = store) =>
    getChanges(by, actor, workspaceId, {
      version: 2,
      areas,
      cursor,
      cursorMark,
    });
  await writeNote(store, actor, workspaceId, 'a.md', 'A');
  const start = valueOf(
    await startSnapshot(store, actor, workspaceId, { syncVersion: 2, areas }),
  );
  await writeNote(store, actor, workspaceId, 'b.md', 'B');
  await writeNote(store, actor, workspaceId, 'c.md', 'C');
  const { cursor, cursorMark } = start;
  assert.ok(cursorMark);
  assert.equal(valueOf(await changes(cursor)).nextCursorMark, null);
  const first = valueOf(await changes(cursor, cursorMark));
  const { nextCursor, nextCursorMark } = first;
  assert.ok(nextCursorMark);
  assert.notEqual(nextCursorMark, cursorMark);

  // The empty read, the snapshot, and another process give the same mark.
  const restarted = openWorkspaceStore(
    database.appUrl,
    createDocumentService(),
  );
  const same = valueOf(await changes(nextCursor, nextCursorMark, restarted));
  await restarted.close();
  const again = valueOf(
    await startSnapshot(store, actor, workspaceId, { syncVersion: 2, areas }),
  );
  assert.deepEqual(
    [same.changes, same.nextCursorMark, again.cursor, again.cursorMark],
    [[], nextCursorMark, nextCursor, nextCursorMark],
  );
  for (const mark of ['none', '2-other', 'x'.repeat(64)])
    assert.equal(
      valueOf(await changes(nextCursor, mark)).nextCursorMark,
      nextCursorMark,
    );

  // A dump writes each time as text, and a restore reads that text.
  await database.admin.query(`set time zone 'Asia/Kolkata'`);
  await database.admin.query(
    `create temp table dumped as
       select cursor, entity_id, committed_at::text as time from sync_changes
         where workspace_id = $1`,
    [workspaceId],
  );
  await database.admin.query(`set time zone 'America/New_York'`);
  await database.admin.query(
    `update sync_changes c set committed_at = d.time::timestamptz
       from dumped d
       where c.workspace_id = $1 and c.cursor = d.cursor
         and c.entity_id = d.entity_id`,
    [workspaceId],
  );
  assert.equal(
    valueOf(await changes(nextCursor, nextCursorMark)).nextCursorMark,
    nextCursorMark,
  );

  // After a backup, later commits take the cursors of the lost ones.
  await database.admin.query(
    `update sync_changes set committed_at = committed_at + interval '1 microsecond'
       where workspace_id = $1 and cursor > $2`,
    [workspaceId, cursor],
  );
  assert.equal(
    refusalOf(await changes(nextCursor, nextCursorMark)),
    'history_replaced',
  );
  const past = String(BigInt(nextCursor) + 1n);
  assert.equal(refusalOf(await changes(past, 'none')), 'history_replaced');
  assert.equal(valueOf(await changes(past)).nextCursor, past);
  const last = valueOf(await changes(cursor, cursorMark));
  assert.equal(last.changes.length, 2);
  assert.ok(last.nextCursorMark);

  const later = new Date(Date.now() + 400 * 24 * 60 * 60 * 1000);
  await store.cleanupSync(later);
  assert.deepEqual(valueOf(await changes(last.nextCursor, '1-other')), {
    changes: [],
    nextCursor: last.nextCursor,
    nextCursorMark: null,
  });
});

void test('a search finds words, starts of words and letters with no accent', async () => {
  const { actor, workspaceId } = await owner();
  const other = await owner();
  await writeNote(store, actor, workspaceId, 'trip.md', 'Dinner at the café');
  const gone = await writeNote(store, actor, workspaceId, 'x.md', 'Dinner two');
  valueOf(await changeNote(store, actor, workspaceId, gone, 'delete'));
  const paths = async (query: string, by = { actor, workspaceId }) =>
    valueOf(await searchFiles(store, by.actor, by.workspaceId, query)).map(
      ({ path }) => path,
    );
  assert.deepEqual(await paths('dinner'), ['trip.md']);
  assert.deepEqual(await paths('din'), ['trip.md']);
  assert.deepEqual(await paths('cafe'), ['trip.md']);
  assert.deepEqual(await paths('trip'), ['trip.md']);
  assert.deepEqual(await paths('breakfast'), []);
  assert.deepEqual(await paths('dinner', other), []);
});

void test('each list and each sort shows the tasks that belong to it', async () => {
  const { actor, workspaceId } = await owner();
  const member = await owner();
  await addMember(database, workspaceId, member, 'editor');
  const day = (offset: number): string =>
    new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
  const add = async (
    title: string,
    fields: {
      readonly due?: { readonly date: string; readonly time?: string };
      readonly priority?: 1 | 2 | 3 | 4;
      readonly assigneeId?: string | null;
    } = {},
  ): Promise<string> => {
    // Equal keys sort by identifier, so each identifier starts as its title.
    const id = `${title.slice(0, 1)}${randomUUID().slice(1)}`;
    valueOf(
      await writeTask(store, actor, workspaceId, id, {
        kind: 'create',
        task: {
          id,
          occurrenceId: randomUUID(),
          title,
          position: title,
          ...fields,
        },
      }),
    );
    return id;
  };
  await add('a none');
  await add('b late', { due: { date: day(-2) }, priority: 1 });
  await add('c next', { due: { date: day(5), time: '09:00' }, priority: 2 });
  await add('d other', { assigneeId: member.accountId });
  const trashed = await add('e gone');
  valueOf(
    await writeTask(store, actor, workspaceId, trashed, {
      kind: 'trash',
      trashToken: randomUUID(),
    }),
  );

  const list = async (
    query: Partial<Parameters<typeof readTasks>[0]>,
  ): Promise<readonly string[]> =>
    (await readTasks({ list: 'open', ...query })).tasks.map(({ title }) =>
      title.slice(0, 1),
    );
  const readTasks = async (query: {
    readonly list: TaskListKind;
    readonly sort?: (typeof taskListSorts)[number];
    readonly overdue?: boolean;
    readonly query?: string;
    readonly limit?: number;
    readonly cursor?: string | null;
  }) =>
    valueOf(
      await store.transact(actor, workspaceId, (tx) =>
        tx.tasks().list({
          list: query.list,
          all: false,
          limit: query.limit ?? 10,
          cursor: query.cursor ?? null,
          sort: query.sort ?? 'default',
          filter: {
            query: query.query ?? null,
            dueFrom: null,
            dueThrough: null,
            overdue: query.overdue ?? null,
            priority: null,
            assigneeId: null,
            sourceKey: null,
          },
        }),
      ),
    );

  assert.deepEqual(await list({ list: 'inbox' }), ['a', 'd']);
  assert.deepEqual(await list({ list: 'today' }), ['b']);
  assert.deepEqual(await list({ list: 'upcoming' }), ['c']);
  assert.deepEqual(await list({ list: 'assignedToMe' }), ['b', 'c', 'a']);
  assert.deepEqual(await list({ list: 'assignedToOthers' }), ['d']);
  assert.deepEqual(await list({ list: 'trash' }), ['e']);
  assert.deepEqual(await list({ overdue: true }), ['b']);
  assert.deepEqual(await list({ query: 'NEXT c' }), ['c']);
  assert.deepEqual(
    Object.fromEntries(
      await Promise.all(
        taskListSorts.map(async (sort) => [
          sort,
          (await list({ sort })).join(''),
        ]),
      ),
    ),
    {
      default: 'bcad',
      'deadline-asc': 'bcad',
      'deadline-desc': 'cbda',
      'priority-asc': 'bcad',
      'priority-desc': 'cbda',
      'added-asc': 'abcd',
      'added-desc': 'dcba',
      'title-asc': 'abcd',
      'title-desc': 'dcba',
    },
  );
  const first = await readTasks({ list: 'open', sort: 'title-asc', limit: 3 });
  assert.deepEqual(
    await list({ sort: 'title-asc', limit: 3, cursor: first.nextCursor }),
    ['d'],
  );
  assert.equal(
    valueOf(
      await store.transact(actor, workspaceId, (tx) => tx.tasks().count(true)),
    ),
    1,
  );
});

void test('a repeating task moves to its next day, and a reopen moves it back', async () => {
  const { accountId, actor, workspaceId } = await owner();
  const id = randomUUID();
  const occurrenceId = randomUUID();
  const date = '2030-01-01';
  valueOf(
    await writeTask(store, actor, workspaceId, id, {
      kind: 'create',
      task: {
        id,
        occurrenceId,
        title: 'Water the plants',
        position: 'a',
        due: { date, time: '08:00' },
        repeat: { pattern: { frequency: 'daily' }, anchor: date, interval: 1 },
        reminders: [{ id: randomUUID(), kind: 'relative', minutes: 10 }],
      },
    }),
  );
  const completionId = randomUUID();
  const completed = valueOf(
    await writeTask(store, actor, workspaceId, id, {
      kind: 'complete',
      occurrenceId,
      completionId,
    }),
  );
  assert.ok(completed.kind === 'completed');
  assert.deepEqual(completed.task.due, { date: '2030-01-02', time: '08:00' });
  const history = valueOf(
    await store.transact(actor, workspaceId, (tx) =>
      tx
        .tasks()
        .completions({ list: 'open', all: false, limit: 5, cursor: null }),
    ),
  );
  assert.deepEqual(
    history.items.map(({ completion }) => [
      completion.id,
      completion.completedBy,
    ]),
    [[completionId, accountId]],
  );
  const reopened = valueOf(
    await writeTask(store, actor, workspaceId, id, {
      kind: 'reopen',
      completionId,
    }),
  );
  assert.ok(reopened.kind === 'reopened');
  const stored = valueOf(
    await store.transact(actor, workspaceId, (tx) => tx.tasks().get(id)),
  );
  assert.deepEqual(stored.due, { date, time: '08:00' });
});

void test('a published link opens its note after its password until the owner stops it', async () => {
  const { actor, workspaceId } = await owner();
  const note = await writeNote(store, actor, workspaceId, 'p.md', 'Public');
  const other = await writeNote(store, actor, workspaceId, 'q.md', 'Private');
  const tokenDigest = createHash('sha256').update(randomUUID()).digest('hex');
  const link = valueOf(
    await store.publishedLinks.create(actor, workspaceId, {
      tokenDigest,
      scope: { kind: 'note', fileId: note.fileId },
      passwordDigest: 'digest',
      expiresAt: null,
    }),
  );
  const ticketDigest = createHash('sha256').update(randomUUID()).digest('hex');
  const open = (fileId: string) =>
    readPublishedNote(
      {
        store: store.publications,
        clock: () => Date.now(),
        refusals: { record: () => undefined },
      },
      { tokenDigest, ticketDigest },
      fileId,
    );
  assert.ok(refusalOf(await open(note.fileId)));
  const unlocked = await store.unlockPublication({
    tokenDigest,
    ticketDigest,
    now: new Date(),
    verify: (digest) => Promise.resolve(digest === 'digest'),
  });
  assert.ok(unlocked.ok);
  assert.equal(valueOf(await open(note.fileId)).note.text, 'Public');
  assert.ok(refusalOf(await open(other.fileId)));
  valueOf(
    await store.publishedLinks.revoke(
      actor,
      workspaceId,
      link.publicationId,
      new Date(),
    ),
  );
  assert.ok(refusalOf(await open(note.fileId)));
  assert.equal(await store.probePublicationWrite(), '25006');
});
