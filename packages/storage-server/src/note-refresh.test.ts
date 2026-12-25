import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { setTimeout as pause } from 'node:timers/promises';
import {
  actionsForRole,
  addReadOnlyFolder,
  listHistory,
  verifyActor,
  type Actor,
} from '@tidynotebook/core';
import type pg from 'pg';
import { actorOf, addMember, connectApp, signUp } from '../testing/accounts.ts';
import {
  changeNote,
  valueOf,
  writeNote,
  type Note,
} from '../testing/content.ts';
import { openTestDatabase, type TestDatabase } from '../testing/database.ts';
import { createDocumentService } from './document-service.ts';
import { createNoteRefresh, type NoteRefreshLimits } from './note-refresh.ts';
import { openPool } from './pool.ts';
import { searchTextRule } from './search-text.ts';
import {
  openWorkspaceStore,
  workspaceTransactions,
} from './workspace-store/index.ts';
import { createWorkspaceTurns } from './workspace-turns.ts';

const documents = createDocumentService();
let database: TestDatabase;
let pool: pg.Pool;
let store: ReturnType<typeof workspaceTransactions>;
let names = 0;

before(async () => {
  database = await openTestDatabase();
  pool = openPool({ connectionString: database.appUrl, max: 4 });
  // A store of a server starts the refresh by itself, and this one does not.
  store = workspaceTransactions(pool, documents);
});
after(async () => {
  await pool.end();
  await database[Symbol.asyncDispose]();
});

type Query = (
  statement: string | { readonly text: string },
  values?: unknown[],
) => Promise<{ rows: unknown[] }>;

/** Connections of the pool, with each statement through `through`. */
function connectThrough(through: (query: Query, text: string) => Query) {
  return async () => {
    const client = await pool.connect();
    const query: Query = client.query.bind(client);
    const release = client.release.bind(client);
    return Object.assign(client, {
      query: (...[statement, values]: Parameters<Query>) =>
        through(
          query,
          typeof statement === 'string' ? statement : statement.text,
        )(statement, values),
      // The connection keeps this step, so no other work gets it again.
      release: () => release(true),
    });
  };
}

/** One server, with a step before each statement that has `mark` in its text. */
function openServer(
  limits: Partial<NoteRefreshLimits> = {},
  mark = '',
  step: () => Promise<unknown> = () => Promise.resolve(),
) {
  const statements: string[] = [];
  const watched = connectThrough((query, text) => {
    statements.push(text);
    if (mark === '' || !text.includes(mark)) return query;
    return async (...call) => {
      await step();
      return query(...call);
    };
  });
  const turns = createWorkspaceTurns(0);
  let faults = 0;
  const refresh = createNoteRefresh(
    watched,
    (client) => workspaceTransactions(client, documents),
    turns,
    () => {
      faults += 1;
    },
    { againMs: 0, ...limits },
  );
  return {
    ...refresh,
    faults: () => faults,
    stop: turns.stop,
    writes: () =>
      statements.filter((text) => text.includes('fill_search_rows')).length,
  };
}

async function openWorkspace(texts: readonly string[]) {
  names += 1;
  const account = await signUp(database, `person${String(names)}`);
  const { workspaceId } = account;
  const actor = actorOf(account, workspaceId, 'owner');
  const notes: Note[] = [];
  for (const [index, text] of texts.entries())
    notes.push(
      await writeNote(store, actor, workspaceId, `${String(index)}.md`, text),
    );
  return { account, workspaceId, actor, notes };
}

const setRule = (workspaceId: string, rule: number, body?: string) =>
  database.admin.query(
    `update search_index set text_rule = $2, body = coalesce($3, body)
     where workspace_id = $1`,
    [workspaceId, rule, body ?? null],
  );

async function rowsOf(workspaceId: string): Promise<string[]> {
  const { rows } = await database.admin.query<{ row: string }>(
    `select concat_ws(' ', path, text_rule, body) as row from search_index
     where workspace_id = $1 order by path`,
    [workspaceId],
  );
  return rows.map(({ row }) => row);
}

/** The notes with the words of their present version, and what they hold. */
async function wordsOf(workspaceId: string): Promise<string[]> {
  const { rows } = await database.admin.query<{ row: string }>(
    `select concat_ws(' ', f.path, tsvector_to_array(t.terms)) as row
     from files f
     join note_terms t on t.workspace_id = f.workspace_id and t.file_id = f.id
      and t.revision_id = f.head_revision_id
     where f.workspace_id = $1 order by f.path`,
    [workspaceId],
  );
  return rows.map(({ row }) => row);
}

/** The rows as an earlier release leaves them: no words, and its own rule. */
async function asEarlierRelease(workspaceId: string, rule: number) {
  await database.admin.query('delete from note_terms where workspace_id = $1', [
    workspaceId,
  ]);
  await database.admin.query(
    `update search_index set text_rule = $2, old_links = false
     where workspace_id = $1`,
    [workspaceId, rule],
  );
}

async function versionsOf(workspaceId: string, note: Note) {
  const { rows } = await database.admin.query<{
    markdown: string;
    link_update: boolean;
    changeset_id: string;
  }>(
    `select c.markdown, r.link_update, r.changeset_id
     from revisions r
     join contents c on c.workspace_id = r.workspace_id
      and c.digest = r.content_digest
     where r.workspace_id = $1 and r.file_id = $2 order by r.server_time`,
    [workspaceId, note.fileId],
  );
  return rows;
}

const current = `${String(searchTextRule)}`;

void test('a finished read is not done again', async () => {
  const { workspaceId, actor } = await openWorkspace(['One', 'Two']);
  await setRule(workspaceId, 4);
  const first = openServer();
  await first.refreshNotes(actor, workspaceId);
  assert.deepEqual(await rowsOf(workspaceId), [
    `0.md ${current} One`,
    `1.md ${current} Two`,
  ]);
  const next = openServer();
  await next.refreshNotes(actor, workspaceId);
  assert.deepEqual([first.writes(), next.writes()], [1, 0]);
});

void test('a stale note that a search found is read soon', async () => {
  const { workspaceId, actor } = await openWorkspace(['One']);
  const server = openServer({ againMs: 60_000, retryMs: 0 });
  await server.refreshNotes(actor, workspaceId);
  await setRule(workspaceId, 4);
  assert.equal(server.refreshNotes(actor, workspaceId), undefined);
  await server.refreshNotes(actor, workspaceId, true);
  assert.deepEqual(await rowsOf(workspaceId), [`0.md ${current} One`]);
  const next = openServer({ againMs: 60_000, retryMs: 60_000 });
  await next.refreshNotes(actor, workspaceId);
  assert.equal(next.refreshNotes(actor, workspaceId, true), undefined);
});

void test('a new rule makes each body again', async () => {
  const { workspaceId, actor } = await openWorkspace(['A ==marked== word']);
  await setRule(workspaceId, 3, 'old');
  await openServer().refreshNotes(actor, workspaceId);
  assert.deepEqual(await rowsOf(workspaceId), [
    `0.md ${current} A marked word`,
  ]);
});

void test('a stopped read goes on where it stopped', async () => {
  const { workspaceId, actor } = await openWorkspace(['a', 'b', 'c']);
  await setRule(workspaceId, 3, 'old');
  const first = openServer({ batchNotes: 1 }, 'fill_search_rows', () => {
    void first.stop();
    return Promise.resolve();
  });
  await first.refreshNotes(actor, workspaceId);
  const left = async () =>
    (await rowsOf(workspaceId)).filter((row) => row.endsWith('old')).length;
  assert.equal(await left(), 2);
  const next = openServer({ batchNotes: 1 });
  await next.refreshNotes(actor, workspaceId);
  assert.deepEqual([await left(), next.writes()], [0, 2]);
});

void test('two servers read a note one time and change its links one time', async () => {
  const { workspaceId, actor, notes } = await openWorkspace(['Target']);
  const target = notes[0];
  assert.ok(target);
  const source = await writeNote(
    store,
    actor,
    workspaceId,
    'folder/source.md',
    `[target](/notes/${target.fileId})`,
  );
  await Promise.all([
    openServer().refreshNotes(actor, workspaceId),
    openServer().refreshNotes(actor, workspaceId),
  ]);
  assert.deepEqual(
    (await versionsOf(workspaceId, source)).map(({ markdown }) => markdown),
    [`[target](/notes/${target.fileId})`, '[target](../0.md)'],
  );
});

void test('the server changes the old links in a folder that apps can only read', async () => {
  const { account, workspaceId, actor, notes } = await openWorkspace([
    'Target',
  ]);
  const target = notes[0];
  assert.ok(target);
  const source = await writeNote(
    store,
    actor,
    workspaceId,
    'folder/source.md',
    `[target](/notes/${target.fileId})`,
  );
  valueOf(await addReadOnlyFolder(store, actor, workspaceId, 'folder'));
  const appGrantId = await connectApp(database, account, 'Assistant');
  const app: Actor = { ...actor, appGrantId };
  await openServer().refreshNotes(app, workspaceId);
  assert.deepEqual(
    (await versionsOf(workspaceId, source)).map(({ markdown }) => markdown),
    [`[target](/notes/${target.fileId})`, '[target](../0.md)'],
  );
});

void test('a server leaves a workspace that another server reads, and looks again soon', async () => {
  const { workspaceId, actor } = await openWorkspace(['One']);
  await setRule(workspaceId, 3, 'old');
  // The test database has one session, which can take its own lock two times.
  let taken = false;
  const held = connectThrough((query, text) =>
    text.includes('pg_try_advisory_lock') && !taken
      ? () => Promise.resolve({ rows: [{ taken: false }] })
      : query,
  );
  const { refreshNotes } = createNoteRefresh(
    held,
    (client) => workspaceTransactions(client, documents),
    createWorkspaceTurns(0),
    () => assert.fail('A lock of another server is no fault.'),
    { retryMs: 50 },
  );
  await refreshNotes(actor, workspaceId);
  assert.deepEqual(await rowsOf(workspaceId), ['0.md 3 old']);
  taken = true;
  await pause(60);
  await refreshNotes(actor, workspaceId);
  assert.deepEqual(await rowsOf(workspaceId), [`0.md ${current} One`]);
  await pause(60);
  assert.equal(refreshNotes(actor, workspaceId), undefined);
});

void test('a short error of the database is reported, and the read goes on soon', async () => {
  const { workspaceId, actor } = await openWorkspace(['One']);
  await setRule(workspaceId, 3, 'old');
  let lost = true;
  const server = openServer(
    { againMs: 60_000, retryMs: 50 },
    'fill_search_rows',
    () =>
      lost
        ? Promise.reject(Object.assign(new Error('lost'), { code: '57P01' }))
        : Promise.resolve(),
  );
  await server.refreshNotes(actor, workspaceId);
  assert.equal(server.faults(), 1);
  assert.equal(server.refreshNotes(actor, workspaceId), undefined);
  assert.equal(server.refreshNotes(actor, workspaceId, true), undefined);
  lost = false;
  await pause(60);
  await server.refreshNotes(actor, workspaceId);
  assert.deepEqual(await rowsOf(workspaceId), [`0.md ${current} One`]);
  assert.equal(server.faults(), 1);
});

void test('a list of words that cannot follow does not hold up the notes', async () => {
  const { workspaceId, actor } = await openWorkspace(['One', 'Two', 'Three']);
  await setRule(workspaceId, 3, 'old');
  const codes = ['57014', 'XX000', '57014'];
  const server = openServer({ batchNotes: 1 }, 'settle_search_words', () =>
    Promise.reject(Object.assign(new Error('no'), { code: codes.shift() })),
  );
  await server.refreshNotes(actor, workspaceId);
  assert.deepEqual(codes, []);
  assert.equal(server.faults(), 1);
  assert.deepEqual(await rowsOf(workspaceId), [
    `0.md ${current} One`,
    `1.md ${current} Two`,
    `2.md ${current} Three`,
  ]);
});

void test('a damaged note holds up no other note and loses no row', async () => {
  const { workspaceId, actor, notes } = await openWorkspace(['a', 'b', 'c']);
  const target = notes[0];
  assert.ok(target);
  const link = `[target](/notes/${target.fileId})`;
  const damaged = await writeNote(store, actor, workspaceId, '3.md', link);
  await writeNote(store, actor, workspaceId, '4.md', 'e');
  await writeNote(store, actor, workspaceId, '5.md', 'f');
  await setRule(workspaceId, 3, 'old');
  const { rowCount } = await database.admin.query(
    `update note_documents set bytes = '\\xffffffff'
     where workspace_id = $1 and file_id = $2`,
    [workspaceId, damaged.fileId],
  );
  assert.equal(rowCount, 1);
  const server = openServer({ batchNotes: 2 });
  await server.refreshNotes(actor, workspaceId);
  assert.deepEqual(await rowsOf(workspaceId), [
    `0.md ${current} a`,
    `1.md ${current} b`,
    `2.md ${current} c`,
    '3.md 3 old',
    `4.md ${current} e`,
    `5.md ${current} f`,
  ]);
  assert.equal(server.faults(), 1);
});

void test('a restored old backup gets its rows and its links', async () => {
  const { account, workspaceId, actor, notes } = await openWorkspace([
    'Target',
  ]);
  const target = notes[0];
  assert.ok(target);
  const gone = '5f0c1f0e-7a0f-4c55-9f0e-0b7c1d2e3f40';
  const source = await writeNote(
    store,
    actor,
    workspaceId,
    'source.md',
    `[target](/notes/${target.fileId}#part) [gone](/notes/${gone})`,
  );
  await database.admin.query(
    'delete from search_index where workspace_id = $1',
    [workspaceId],
  );
  const grantId = await connectApp(database, account, 'Assistant');
  const app = valueOf(
    verifyActor(
      actor.accountId,
      [{ workspaceId, actions: ['read', 'write'] }],
      { appGrantId: grantId },
    ),
  );
  await openServer().refreshNotes(app, workspaceId);
  // The link that is left has no target, so the second read ends the work.
  await openServer().refreshNotes(app, workspaceId);
  await openServer().refreshNotes(app, workspaceId);
  const versions = await versionsOf(workspaceId, source);
  assert.deepEqual(
    versions.map(({ markdown, link_update }) => [markdown, link_update]),
    [
      [`[target](/notes/${target.fileId}#part) [gone](/notes/${gone})`, false],
      [`[target](0.md#part) [gone](/notes/${gone})`, true],
    ],
  );
  assert.deepEqual(await rowsOf(workspaceId), [
    `0.md ${current} Target`,
    `source.md ${current} target gone`,
  ]);
  const page = valueOf(
    await listHistory(store, actor, workspaceId, source.fileId, {}),
  );
  assert.deepEqual(
    page.revisions.map(({ message, contributors, app: writer }) => [
      message,
      contributors?.length,
      writer,
    ]),
    [
      ['Links updated.', 0, undefined],
      [null, 1, undefined],
    ],
  );
});

void test('a member who can only read fills the rows and changes no text', async () => {
  const { workspaceId, actor, notes } = await openWorkspace(['Target']);
  const target = notes[0];
  assert.ok(target);
  const text = `[target](/notes/${target.fileId})`;
  const source = await writeNote(store, actor, workspaceId, 's.md', text);
  await setRule(workspaceId, 3, 'old');
  const viewer = await signUp(database, 'viewer');
  await addMember(database, workspaceId, viewer, 'viewer');
  const server = openServer();
  await server.refreshNotes(
    actorOf(viewer, workspaceId, 'viewer'),
    workspaceId,
  );
  assert.deepEqual(await rowsOf(workspaceId), [
    `0.md ${current} Target`,
    `s.md ${current} target`,
  ]);
  assert.equal((await versionsOf(workspaceId, source)).length, 1);
  await server.refreshNotes(actor, workspaceId);
  assert.deepEqual(
    (await versionsOf(workspaceId, source)).map(({ markdown }) => markdown),
    [text, '[target](0.md)'],
  );
});

void test('each row of an earlier release gets its words', async () => {
  const long = 'x'.repeat(3000);
  for (const rule of [0, 4, 5]) {
    const { workspaceId, actor } = await openWorkspace([
      'Tomatoes grow',
      '',
      long,
    ]);
    await writeNote(store, actor, workspaceId, 'l.md', '[a](/notes/none) b');
    const before = await wordsOf(workspaceId);
    assert.equal(before.length, 4);
    await asEarlierRelease(workspaceId, rule);
    assert.deepEqual(await wordsOf(workspaceId), []);
    await openServer().refreshNotes(actor, workspaceId);
    assert.deepEqual(await wordsOf(workspaceId), before);
    const server = openServer();
    await server.refreshNotes(actor, workspaceId);
    assert.equal(server.writes(), 0);
  }
});

void test('a note with an old link has its words before an editor comes', async () => {
  const { workspaceId, actor, notes } = await openWorkspace(['Target']);
  const text = `[target](/notes/${notes[0]?.fileId ?? ''})`;
  const source = await writeNote(store, actor, workspaceId, 's.md', text);
  const words = await wordsOf(workspaceId);
  await asEarlierRelease(workspaceId, 5);
  const viewer = await signUp(database, 'viewer-of-links');
  await addMember(database, workspaceId, viewer, 'viewer');
  const reader = actorOf(viewer, workspaceId, 'viewer');
  const server = openServer();
  await server.refreshNotes(reader, workspaceId);
  assert.deepEqual(await wordsOf(workspaceId), words);
  await server.refreshNotes(reader, workspaceId);
  assert.equal(server.writes(), 1);
  assert.equal((await versionsOf(workspaceId, source)).length, 1);
  await server.refreshNotes(actor, workspaceId);
  assert.equal((await versionsOf(workspaceId, source)).length, 2);
  assert.deepEqual(await wordsOf(workspaceId), words);
});

void test('a stranger and a locked workspace change no row', async () => {
  const { account, workspaceId, actor } = await openWorkspace(['One']);
  await setRule(workspaceId, 3, 'old');
  const stranger = await signUp(database, 'stranger');
  await openServer().refreshNotes(
    actorOf(stranger, workspaceId, 'owner'),
    workspaceId,
  );
  await database.admin.query(
    "update accounts set standing = 'locked' where id = $1",
    [account.accountId],
  );
  await openServer().refreshNotes(actor, workspaceId);
  assert.deepEqual(await rowsOf(workspaceId), ['0.md 3 old']);
});

for (const change of [{ text: 'second' }, 'delete'] as const) {
  const kind = change === 'delete' ? 'deletion' : 'save';
  void test(`a ${kind} after the read of the text wins`, async () => {
    const { workspaceId, actor, notes } = await openWorkspace(['first']);
    const note = notes[0];
    assert.ok(note);
    await setRule(workspaceId, 3, 'old');
    await openServer({}, 'fill_search_rows', async () => {
      valueOf(await changeNote(store, actor, workspaceId, note, change));
    }).refreshNotes(actor, workspaceId);
    assert.deepEqual(
      await rowsOf(workspaceId),
      change === 'delete' ? [] : [`0.md ${current} second`],
    );
  });
}

void test('a save of an older server is read one time, and a newer rule stays', async () => {
  const { workspaceId, actor } = await openWorkspace(['One']);
  const server = openServer();
  // An older server writes the row of each save by its own rule.
  for (const saves of [1, 2]) {
    await setRule(workspaceId, 4);
    await server.refreshNotes(actor, workspaceId);
    await server.refreshNotes(actor, workspaceId);
    assert.equal(server.writes(), saves);
  }
  await setRule(workspaceId, searchTextRule + 1, 'newer');
  await server.refreshNotes(actor, workspaceId);
  assert.deepEqual(await rowsOf(workspaceId), [
    `0.md ${String(searchTextRule + 1)} newer`,
  ]);
});

void test('a note that the grammar refuses is found by its name and is done', async () => {
  const { workspaceId, actor } = await openWorkspace(['first']);
  await setRule(workspaceId, 3, 'old');
  // A release before a limit of the grammar can have accepted such a note.
  const refused = connectThrough((query, text) =>
    text.includes('notesapp_stale_notes')
      ? async (...call) => {
          const result = await query(...call);
          return {
            ...result,
            rows: result.rows.map((row) =>
              Object.assign({}, row, { markdown: '==a== '.repeat(200) }),
            ),
          };
        }
      : query,
  );
  await createNoteRefresh(
    refused,
    (client) => workspaceTransactions(client, documents),
    createWorkspaceTurns(0),
    () => assert.fail('A note over a limit is no fault.'),
  ).refreshNotes(actor, workspaceId);
  const server = openServer();
  await server.refreshNotes(actor, workspaceId);
  assert.deepEqual(await rowsOf(workspaceId), [`0.md ${current} `]);
  assert.deepEqual(await wordsOf(workspaceId), ['0.md {0}']);
  assert.equal(server.writes(), 0);
});

void test('any use of a workspace starts the read', async () => {
  const { workspaceId, actor } = await openWorkspace(['One']);
  await setRule(workspaceId, 3, 'old');
  const server = openWorkspaceStore(database.appUrl, documents);
  await server.transact(actor, workspaceId, (tx) => tx.role(), {
    readOnly: true,
  });
  await server.close();
  assert.deepEqual(await rowsOf(workspaceId), [`0.md ${current} One`]);
});

void test('a read token without the right to read starts nothing', () => {
  const actor: Actor = valueOf(
    verifyActor('4c7c0f0a-54a5-4c55-9f0e-0b7c1d2e3f40', [
      {
        workspaceId: '4c7c0f0a-54a5-4c55-9f0e-0b7c1d2e3f41',
        actions: actionsForRole('viewer').filter((action) => action !== 'read'),
      },
    ]),
  );
  assert.equal(
    openServer().refreshNotes(actor, '4c7c0f0a-54a5-4c55-9f0e-0b7c1d2e3f41'),
    undefined,
  );
});
