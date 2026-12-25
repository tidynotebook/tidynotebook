import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { OperationalError, type Actor } from '@tidynotebook/core';
import { actorOf, signUp } from '../testing/accounts.ts';
import {
  changeNote,
  movedNote,
  valueOf,
  writeNote,
  type Note,
} from '../testing/content.ts';
import { openTestDatabase, type TestDatabase } from '../testing/database.ts';
import { createDocumentService } from './document-service.ts';
import { openPool } from './pool.ts';
import { settleSearchWords } from './search-words.ts';
import {
  openWorkspaceStore,
  type WorkspaceStoreHandle,
} from './workspace-store/index.ts';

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

async function owner(): Promise<{ actor: Actor; workspaceId: string }> {
  names += 1;
  const account = await signUp(database, `words${String(names)}`);
  const { workspaceId } = account;
  await database.admin.query('delete from search_word_changes');
  return { workspaceId, actor: actorOf(account, workspaceId, 'owner') };
}

async function wordsOf(workspaceId: string): Promise<readonly string[]> {
  await store.settleSearchWords();
  const { rows } = await database.admin.query<{ word: string }>(
    'select word from search_words where workspace_id = $1 order by word',
    [workspaceId],
  );
  return rows.map(({ word }) => word);
}

const edit = async (
  actor: Actor,
  workspaceId: string,
  note: Note,
  change: { readonly text: string } | 'delete',
): Promise<Note> =>
  movedNote(
    valueOf(await changeNote(store, actor, workspaceId, note, change))
      .revisions,
    note,
  );

const termsOf = async ({ fileId }: Note) =>
  (
    await database.admin.query<{ revision_id: string; terms: string }>(
      'select revision_id, terms::text from note_terms where file_id = $1',
      [fileId],
    )
  ).rows[0];

void test('a save writes the words of the note, and the list follows', async () => {
  const { actor, workspaceId } = await owner();
  const note = await writeNote(
    store,
    actor,
    workspaceId,
    'Plan.md',
    'blue soil',
  );
  assert.deepEqual(await termsOf(note), {
    revision_id: note.head,
    terms: "'blue':1 'plan':16383A 'soil':1",
  });
  assert.deepEqual(await wordsOf(workspaceId), ['blue', 'plan', 'soil']);
  await edit(actor, workspaceId, note, { text: 'blue sand' });
  assert.deepEqual(await wordsOf(workspaceId), ['blue', 'plan', 'sand']);
});

void test('a word stays while another note of the workspace holds it', async () => {
  const [one, two] = [await owner(), await owner()];
  const first = await writeNote(
    store,
    one.actor,
    one.workspaceId,
    'a.md',
    'soil sand',
  );
  await writeNote(store, one.actor, one.workspaceId, 'b.md', 'soil');
  await writeNote(store, two.actor, two.workspaceId, 'c.md', 'sand');
  assert.deepEqual(await wordsOf(one.workspaceId), ['a', 'b', 'sand', 'soil']);
  await edit(one.actor, one.workspaceId, first, 'delete');
  assert.deepEqual(await wordsOf(one.workspaceId), ['b', 'soil']);
  assert.deepEqual(await wordsOf(two.workspaceId), ['c', 'sand']);
});

void test('the list counts the notes of each word', async () => {
  const { actor, workspaceId } = await owner();
  const counts = async () => {
    await store.settleSearchWords();
    const { rows } = await database.admin.query<{
      word: string;
      notes: number;
    }>(
      'select word, notes from search_words where workspace_id = $1 order by word',
      [workspaceId],
    );
    return Object.fromEntries(rows.map(({ word, notes }) => [word, notes]));
  };
  const note = await writeNote(store, actor, workspaceId, 'a.md', 'soil soil');
  await writeNote(store, actor, workspaceId, 'b.md', 'soil sand');
  assert.deepEqual(await counts(), { a: 1, b: 1, sand: 1, soil: 2 });
  await edit(actor, workspaceId, note, { text: 'sand' });
  assert.deepEqual(await counts(), { a: 1, b: 1, sand: 2, soil: 1 });
});

void test('a word that comes back before the upkeep stays', async () => {
  const { actor, workspaceId } = await owner();
  const note = await writeNote(store, actor, workspaceId, 'a.md', 'soil');
  await wordsOf(workspaceId);
  const without = await edit(actor, workspaceId, note, { text: 'sand' });
  await edit(actor, workspaceId, without, { text: 'soil' });
  assert.deepEqual(await wordsOf(workspaceId), ['a', 'soil']);
});

void test('a note with many different words is one save and some runs', async () => {
  const { actor, workspaceId } = await owner();
  const text = Array.from({ length: 2500 }, (_, at) => `w${String(at)}`);
  await writeNote(store, actor, workspaceId, 'a.md', text.join(' '));
  const { rows } = await database.admin.query(
    'select cardinality(added) as words from search_word_changes order by position',
  );
  assert.deepEqual(rows, [{ words: 1000 }, { words: 1000 }, { words: 501 }]);
  assert.equal((await wordsOf(workspaceId)).length, 2501);
});

/** Changes that wait, each with 1,000 words of a set of 2,000. */
const addFullChanges = (workspaceId: string, count: number) =>
  database.admin.query(
    `insert into search_word_changes (workspace_id, added, removed)
     select $1, (select array_agg('w' || (change * 37 + at) % 2000)
                   from generate_series(1, 1000) as at), '{}'
       from generate_series(1, $2::integer) as change`,
    [workspaceId, count],
  );

async function waiting(): Promise<number> {
  const { rows } = await database.admin.query<{ changes: number }>(
    'select count(*)::integer as changes from search_word_changes',
  );
  return rows[0]?.changes ?? 0;
}

void test('one run takes a limited number of words, and at least one change', async () => {
  const { workspaceId } = await owner();
  await addFullChanges(workspaceId, 310);
  const settle = async (words: number | null) => {
    await database.admin.query('select notesapp_settle_search_words($1)', [
      words,
    ]);
    return waiting();
  };
  assert.equal(await settle(3_500), 307);
  assert.equal(await settle(1), 306);
  assert.equal(await settle(-1), 305);
  assert.equal(await settle(null), 304);
  // The database permits 20,000 words in one run.
  assert.equal(await settle(1_000_000), 284);
  await store.settleSearchWords();
  assert.equal(await waiting(), 0);
  const { rows } = await database.admin.query(
    `select count(*)::integer as words, sum(notes)::integer as notes
     from search_words where workspace_id = $1`,
    [workspaceId],
  );
  assert.deepEqual(rows, [{ words: 2000, notes: 310_000 }]);
});

void test('a run that takes too long comes again with fewer words', async () => {
  const { workspaceId } = await owner();
  await addFullChanges(workspaceId, 6);
  const pool = openPool({ connectionString: database.appUrl, max: 1 });
  const asked: number[] = [];
  let most = 400;
  const settle = () =>
    settleSearchWords(async (run) => {
      const client = await pool.connect();
      const query: (text: unknown, values?: number[]) => Promise<unknown> =
        client.query.bind(client);
      const watched = Object.assign(client, {
        query: (text: unknown, values?: number[]) => {
          const words = String(text).includes('settle') ? values?.[0] : 0;
          if (words === undefined || words === 0) return query(text, values);
          asked.push(words);
          return words > most
            ? query(
                "do $$ begin raise exception using errcode = '57014'; end $$",
              )
            : query(text, values);
        },
      });
      try {
        return await run(watched);
      } finally {
        client.release(true);
      }
    });
  await settle();
  assert.deepEqual(asked.slice(0, 4), [20_000, 2_500, 312, 624]);
  assert.equal(await waiting(), 0);
  // A run of one change that takes too long is a failure of the upkeep.
  await addFullChanges(workspaceId, 1);
  most = 0;
  await assert.rejects(settle(), { code: '57014' });
  assert.equal(asked.at(-1), 1);
  assert.equal(await waiting(), 1);
  await pool.end();
});

void test('the upkeep removes the words that an earlier server left in Trash', async () => {
  const { actor, workspaceId } = await owner();
  await writeNote(store, actor, workspaceId, 'a.md', 'soil');
  const note = await writeNote(store, actor, workspaceId, 'b.md', 'sand');
  assert.deepEqual(await wordsOf(workspaceId), ['a', 'b', 'sand', 'soil']);
  await database.admin.query('update files set deleted = true where id = $1', [
    note.fileId,
  ]);
  assert.deepEqual(await wordsOf(workspaceId), ['a', 'soil']);
  assert.equal(await termsOf(note), undefined);
});

void test('a slow removal of words in Trash does not stop the list', async () => {
  const { workspaceId } = await owner();
  await addFullChanges(workspaceId, 2);
  const pool = openPool({ connectionString: database.appUrl, max: 1 });
  const settled = settleSearchWords(async (run) => {
    const client = await pool.connect();
    const query: (text: unknown, values?: number[]) => Promise<unknown> =
      client.query.bind(client);
    const watched = Object.assign(client, {
      query: (text: unknown, values?: number[]) =>
        String(text).includes('drop_deleted')
          ? query("do $$ begin raise exception using errcode = '57014'; end $$")
          : query(text, values),
    });
    try {
      return await run(watched);
    } finally {
      client.release(true);
    }
  });
  await assert.rejects(settled, { code: '57014' });
  assert.equal(await waiting(), 0);
  await pool.end();
});

void test('a database with no answer in time gets fewer words, and a stop ends the work', async () => {
  const asked: number[] = [];
  let stopped = false;
  const client = {
    query: (text: unknown, values?: readonly number[]) => {
      if (String(text).includes('drop_deleted'))
        return Promise.resolve({ rows: [{ more: false }] });
      if (!String(text).includes('settle'))
        return Promise.resolve({ rows: [{}] });
      asked.push(values?.[0] ?? 0);
      if (asked.length === 1)
        return Promise.reject(
          new OperationalError('unavailable', 'The database gave no answer.'),
        );
      stopped = asked.length === 3;
      return Promise.resolve({ rows: [{ more: true }] });
    },
  };
  await settleSearchWords(
    (run) => Reflect.apply(run, null, [client]),
    () => stopped,
  );
  assert.deepEqual(asked, [20_000, 2_500, 5_000]);
});
