import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { searchFiles, type Actor, type SearchHit } from '@tidynotebook/core';
import type pg from 'pg';
import { actorOf, addMember, signUp } from '../testing/accounts.ts';
import { changeNote, valueOf, writeNote } from '../testing/content.ts';
import { openTestDatabase, type TestDatabase } from '../testing/database.ts';
import { createDocumentService } from './document-service.ts';
import { searchNotes } from './note-search.ts';
import { openPool } from './pool.ts';
import { postgresFailure } from './workspace-store/errors.ts';
import { workspaceTransactions } from './workspace-store/index.ts';

let database: TestDatabase;
let pool: pg.Pool;
let store: ReturnType<typeof workspaceTransactions>;
let names = 0;

before(async () => {
  database = await openTestDatabase();
  pool = openPool({ connectionString: database.appUrl, max: 2 });
  store = workspaceTransactions(pool, createDocumentService());
});
after(async () => {
  await pool.end();
  await database[Symbol.asyncDispose]();
});

async function openWorkspace(texts: Readonly<Record<string, string>>) {
  names += 1;
  const account = await signUp(database, `person${String(names)}`);
  const { workspaceId } = account;
  const actor = actorOf(account, workspaceId, 'owner');
  for (const [path, text] of Object.entries(texts))
    await writeNote(store, actor, workspaceId, path, text);
  const found = async (query: string, by = actor): Promise<string[]> =>
    valueOf(await searchFiles(store, by, workspaceId, query)).map(({ path }) =>
      path.replace(/^.*\/|\.md$/g, ''),
    );
  return { account, actor, workspaceId, found };
}

type Statement = string | { readonly text: string };

/** One search of the words, with a step in place of one statement. */
async function searchWith(
  actor: Actor,
  workspaceId: string,
  query: string,
  change: (text: string) => string = (text) => text,
): Promise<readonly SearchHit[] | null> {
  const client = await pool.connect();
  try {
    await client.query('begin');
    await client.query("select set_config('notesapp.account_id', $1, true)", [
      actor.accountId,
    ]);
    const send: (text: Statement, values?: unknown[]) => Promise<unknown> =
      client.query.bind(client);
    const watched = Object.assign(client, {
      query: (statement: Statement, values?: unknown[]) => {
        if (typeof statement !== 'string') return send(statement);
        const text = change(statement);
        return text === statement ? send(text, values) : send(text);
      },
    });
    const hits = await searchNotes(watched, workspaceId, query, 20);
    // The transaction is still open after each answer.
    await client.query('select 1');
    return hits;
  } finally {
    // The connection keeps the step, so no other search gets it again.
    client.release(true);
  }
}

void test('words, starts, insides and typing errors find the notes of a device', async () => {
  const { found } = await openWorkspace({
    'Budget.md': 'The plan of the year.',
    'Budgeting apps compared.md': 'Some apps.',
    'Trip.md': '# Budget\n\nThe café and the harbour.',
    'Letters.md': 'We talk about a budget, one time, in a longer text.',
    'Tokyo.md': '東京の会議室を予約する',
    'Code.md': 'Read `foo_bar` and `c++` first.',
    'Other code.md': 'A foo, a bar, a c.',
  });
  assert.deepEqual(await found('budget'), [
    'Budget',
    'Budgeting apps compared',
    'Trip',
    'Letters',
  ]);
  assert.deepEqual(await found('CAFÉ'), ['Trip']);
  assert.deepEqual(await found('cafe harb'), ['Trip']);
  assert.deepEqual(await found('arbour'), ['Trip']);
  assert.deepEqual(await found('harbuor'), ['Trip']);
  assert.deepEqual(await found('会議室'), ['Tokyo']);
  assert.deepEqual(await found('foo_bar'), ['Code']);
  assert.deepEqual(await found('c++'), ['Code']);
  assert.deepEqual(await found('budget zebra'), []);
  assert.deepEqual(await found('zebra'), []);
});

void test('a phrase must be in the note, with or without its accents', async () => {
  const { found } = await openWorkspace({
    'a.md': 'We meet at the Café du Nord → then home.',
    'b.md': 'The nord wind and a cafe.',
    'c.md': 'Run `rm -rf build`.',
    'Señal azul.md': 'Plain (words) here.',
  });
  assert.deepEqual(await found('"cafe du nord"'), ['a']);
  assert.deepEqual(await found('"nord wind"'), ['b']);
  assert.deepEqual(await found('"wind nord"'), []);
  assert.deepEqual(await found('"senal azul"'), ['Señal azul']);
  assert.deepEqual(await found('here -"plain (words)"'), []);
  assert.deepEqual(await found('here -"lain (words)"'), ['Señal azul']);
  assert.deepEqual(await found('→'), ['a']);
  assert.deepEqual(await found('rm -rf'), ['c']);
  // A phrase can end in the middle of a word, but a word starts it.
  assert.deepEqual(await found('"afe du n"'), ['a']);
});

void test('filters choose the notes, and the last changed note comes first', async () => {
  const { account, workspaceId, found } = await openWorkspace({
    'Home/Kitchen.md': '- [ ] Buy an oven #house/kitchen\n',
    'Home/Garden.md': 'The oven of the garden. #house\n\n- [x] Paint\n',
    'Work/Launch.md': 'Draft of [the plan](https://a.example). #idea\n',
    'Work/Notes.md': '![A chart](chart.png) and the drafts of an oven\n',
  });
  const changed = (path: string, at: string) =>
    database.admin.query(
      'update files set updated_at = $3 where workspace_id = $1 and path = $2',
      [workspaceId, path, at],
    );
  await changed('Home/Garden.md', '2026-03-10T21:30:00Z');
  await changed('Work/Launch.md', '2026-03-09T12:00:00Z');
  await changed('Work/Notes.md', '2026-03-08T12:00:00Z');
  assert.deepEqual(await found('in:home'), ['Kitchen', 'Garden']);
  assert.deepEqual(await found('-in:home'), ['Launch', 'Notes']);
  assert.deepEqual(await found('tag:house'), ['Kitchen', 'Garden']);
  assert.deepEqual(await found('-tag:house has:link'), ['Launch']);
  assert.deepEqual(await found('is:todo'), ['Kitchen']);
  assert.deepEqual(await found('is:done'), ['Garden']);
  assert.deepEqual(await found('oven in:work'), ['Notes']);
  assert.deepEqual(await found('oven -"garden"'), ['Kitchen', 'Notes']);
  assert.deepEqual(await found('oven -"of the"'), ['Kitchen', 'Notes']);
  assert.deepEqual(await found('zebra in:work'), []);
  // The end of the day is in the time zone of the account.
  const early = ['Garden', 'Launch', 'Notes'];
  assert.deepEqual(await found('before:2026-03-11'), early);
  await database.admin.query(
    `insert into account_preferences (account_id, time_zone)
     values ($1, 'Asia/Kolkata')
     on conflict (account_id) do update set time_zone = excluded.time_zone`,
    [account.accountId],
  );
  assert.deepEqual(await found('before:2026-03-11'), early.slice(1));
});

void test('an excerpt marks the words of the query', async () => {
  const { actor, workspaceId } = await openWorkspace({
    'a.md': `${'word '.repeat(30_000)} The harbour of Oslo.`,
  });
  const [hit] = valueOf(
    await searchFiles(store, actor, workspaceId, 'harb oslo'),
  );
  assert.match(
    (hit?.excerpt ?? []).map(({ text }) => text).join(''),
    /harbour of Oslo/,
  );
  assert.deepEqual(
    hit?.excerpt.filter(({ marked }) => marked).map(({ text }) => text),
    ['harb', 'Oslo'],
  );
});

void test('a search reads only the live notes of a workspace of the person', async () => {
  const { account, actor, workspaceId, found } = await openWorkspace({
    'a.md': 'The harbour.',
  });
  const other = await openWorkspace({ 'b.md': 'The lighthouse.' });
  const gone = await writeNote(store, actor, workspaceId, 'x.md', 'Windmill');
  valueOf(await changeNote(store, actor, workspaceId, gone, 'delete'));
  // An earlier server deletes a note and leaves its words.
  await database.admin.query(
    `insert into note_terms (workspace_id, file_id, revision_id, length, holds, terms)
     select workspace_id, id, head_revision_id, 1, '{}', '''windmill'':1'
     from files where workspace_id = $1 and id = $2`,
    [workspaceId, gone.fileId],
  );
  assert.deepEqual(await found('windmill'), []);
  assert.deepEqual(await other.found('harbour'), []);
  assert.deepEqual(await other.found('harbuor'), []);
  assert.deepEqual(await searchWith(other.actor, workspaceId, 'harbour'), []);
  await addMember(database, workspaceId, other.account, 'viewer');
  const viewer = actorOf(other.account, workspaceId, 'viewer');
  assert.deepEqual(await found('harbour', viewer), ['a']);
  assert.notEqual(account.accountId, other.account.accountId);
});

void test('the text index answers after the time limit', async () => {
  const { actor, workspaceId, found } = await openWorkspace({
    'a.md': 'The harbour.',
    'b.md': 'The harbour too.',
  });
  const stopped = await searchWith(actor, workspaceId, 'harbour', (text) =>
    text.includes('notesapp_search_candidates')
      ? "do $$ begin raise exception using errcode = '57014'; end $$"
      : text,
  );
  assert.equal(stopped, null);
  assert.deepEqual((await found('harbour')).toSorted(), ['a', 'b']);
  // The workspace rests, so the database does not get the search again.
  const statements: string[] = [];
  const next = await searchWith(actor, workspaceId, 'harbour', (text) => {
    statements.push(text);
    return text;
  });
  assert.equal(next, null);
  assert.deepEqual(statements, ['select 1']);
});

void test('the text index answers while a note has no words', async () => {
  const { actor, workspaceId, found } = await openWorkspace({
    'a.md': 'The harbour.',
    'b.md': 'The harbour too.',
  });
  assert.equal((await searchWith(actor, workspaceId, 'harbour'))?.length, 2);
  await database.admin.query(
    `delete from note_terms t using files f
     where t.workspace_id = $1 and f.id = t.file_id and f.path = 'b.md'`,
    [workspaceId],
  );
  assert.equal(await searchWith(actor, workspaceId, 'harbour'), null);
  assert.deepEqual((await found('harbour')).toSorted(), ['a', 'b']);
});

void test('a failure of the search names no word', async () => {
  const { actor, workspaceId } = await openWorkspace({ 'a.md': 'Harbour.' });
  await assert.rejects(
    searchWith(actor, workspaceId, 'harbour', (text) =>
      text.includes('notesapp_search_candidates')
        ? `select * from notesapp_search_candidates('${workspaceId}',
             '''harbour'' &', null, '{harbour}', '{harbour}', 7, 'harbour',
             '{harbour}', '{1}', 1, '{harbour}', '{}', '{}', '{}', '{}', null,
             null, null, null, null, null, null, 20)`
        : text,
    ),
    (error) => {
      const failure = postgresFailure(error);
      assert.equal(failure?.code, '42601');
      assert.doesNotMatch(
        JSON.stringify(Object.entries(Object(error))) + String(error),
        /harbour/,
      );
      return true;
    },
  );
});
