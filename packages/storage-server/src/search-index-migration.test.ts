import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import type { Actor } from '@tidynotebook/core';
import { actorOf, signUp } from '../testing/accounts.ts';
import {
  changeNote,
  valueOf,
  writeNote,
  type Note,
} from '../testing/content.ts';
import { openTestDatabase, type TestDatabase } from '../testing/database.ts';
import { createDocumentService } from './document-service.ts';
import { migrateSearchIndex } from './search-index-migration.ts';
import { searchTextRule } from './search-text.ts';
import {
  openWorkspaceStore,
  type WorkspaceStoreHandle,
} from './workspace-store/index.ts';

let database: TestDatabase;
let store: WorkspaceStoreHandle;
let workspaceId: string;
let actor: Actor;

before(async () => {
  database = await openTestDatabase();
  store = openWorkspaceStore(database.appUrl, createDocumentService());
  const account = await signUp(database, 'reader');
  workspaceId = account.workspaceId;
  actor = actorOf(account, workspaceId, 'owner');
});
after(async () => {
  await store.close();
  await database[Symbol.asyncDispose]();
});

const refusedText = '==a== '.repeat(200);

/** Runs the migration, with one step after it read the text of a note. */
async function migrate(
  afterRead: () => Promise<unknown> = () => Promise.resolve(),
  readsRefusedText = false,
): Promise<number> {
  const client = await database.admin.connect();
  const query = client.query.bind(client);
  let hasRead = false;
  Object.assign(client, {
    query: async (text: string, values: unknown[] = []) => {
      const result = await query(text, values);
      if (hasRead || !text.startsWith('select c.markdown')) return result;
      hasRead = true;
      await afterRead();
      return readsRefusedText
        ? { ...result, rows: [{ markdown: refusedText }] }
        : result;
    },
  });
  try {
    return (await migrateSearchIndex(client)).writtenRows;
  } finally {
    client.release(true);
  }
}

async function staleNote(path: string, text: string): Promise<Note> {
  const note = await writeNote(store, actor, workspaceId, path, text);
  await database.admin.query(
    "update search_index set text_rule = 3, body = 'old' where file_id = $1",
    [note.fileId],
  );
  return note;
}

async function rowOf(note: Note) {
  const { rows } = await database.admin.query<{
    body: string;
    text_rule: number;
  }>('select body, text_rule from search_index where file_id = $1', [
    note.fileId,
  ]);
  return rows[0];
}

void test('the migration writes an old row again and then rests', async () => {
  const note = await staleNote('Plain.md', 'A ==marked== word');
  assert.equal(await migrate(), 1);
  assert.deepEqual(await rowOf(note), {
    body: 'A marked word',
    text_rule: searchTextRule,
  });
  assert.equal(await migrate(), 0);
});

for (const readsRefusedText of [false, true]) {
  const kind = readsRefusedText ? 'refused' : 'readable';
  void test(`a save after the read of a ${kind} text keeps its row`, async () => {
    const note = await staleNote(`Saved ${kind}.md`, 'first');
    await migrate(async () => {
      valueOf(
        await changeNote(store, actor, workspaceId, note, { text: 'second' }),
      );
    }, readsRefusedText);
    assert.deepEqual(await rowOf(note), {
      body: 'second',
      text_rule: searchTextRule,
    });
  });
}

void test('a note in the trash after the read gets no row', async () => {
  const note = await staleNote('Removed.md', 'first');
  await migrate(async () => {
    valueOf(await changeNote(store, actor, workspaceId, note, 'delete'));
  });
  assert.equal(await rowOf(note), undefined);
});

void test('a text that the grammar refuses loses its old row', async () => {
  const note = await staleNote('Refused.md', 'first');
  assert.equal(await migrate(undefined, true), 0);
  assert.equal(await rowOf(note), undefined);
});

async function tagsOf(note: Note) {
  const { rows } = await database.admin.query<{ tags: string[] }>(
    `select array(select t.name from note_tags t
        where t.file_id = f.id and t.revision_id = f.head_revision_id
        order by 1) as tags
     from files f where f.id = $1`,
    [note.fileId],
  );
  return rows[0]?.tags;
}

/** Gives a note the rows that a save of an earlier release leaves. */
async function savedByOlderServer(note: Note, tags: readonly string[]) {
  await database.admin.query(
    'update search_index set tags_revision_id = null where file_id = $1',
    [note.fileId],
  );
  await database.admin.query('delete from note_tags where file_id = $1', [
    note.fileId,
  ]);
  await database.admin.query(
    `insert into note_tags (workspace_id, file_id, revision_id, key, name)
     select $1, $2, gen_random_uuid(), lower(name), name
     from unnest($3::text[]) as name`,
    [workspaceId, note.fileId, tags],
  );
}

void test('the migration reads the tags of a note that an older server saved', async () => {
  const note = await writeNote(
    store,
    actor,
    workspaceId,
    'Tagged.md',
    'A #Area/New word',
  );
  await migrate();
  await savedByOlderServer(note, ['area', 'Gone']);
  await database.admin.query(
    "update search_index set body = 'kept' where file_id = $1",
    [note.fileId],
  );
  assert.equal(await migrate(), 1);
  assert.deepEqual(await tagsOf(note), ['Area', 'Area/New']);
  const { rows } = await database.admin.query(
    'select count(*)::int as held from note_tags where file_id = $1',
    [note.fileId],
  );
  assert.deepEqual(rows, [{ held: 2 }]);
  assert.equal((await rowOf(note))?.body, 'kept');
  assert.equal(await migrate(), 0);
});

void test('a save after the read of the tags keeps its tags', async () => {
  const note = await writeNote(
    store,
    actor,
    workspaceId,
    'Retagged.md',
    '#first',
  );
  await savedByOlderServer(note, []);
  await migrate(async () => {
    valueOf(
      await changeNote(store, actor, workspaceId, note, { text: '#second' }),
    );
  });
  assert.deepEqual(await tagsOf(note), ['second']);
  assert.equal(await migrate(), 0);
});
