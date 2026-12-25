import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import type { Actor } from '@tidynotebook/core';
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
