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
