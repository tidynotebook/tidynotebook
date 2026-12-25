import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import type { Actor } from '@tidynotebook/core';
import { actorOf, signUp } from '../../testing/accounts.ts';
import {
  changeNote,
  changeNotes,
  movedNote,
  restoreNote,
  textsOf,
  valueOf,
  writeNote,
  type Note,
} from '../../testing/content.ts';
import { openTestDatabase } from '../../testing/database.ts';
import { createDocumentService } from '../document-service.ts';
import { openWorkspaceStore } from './index.ts';

const database = await openTestDatabase();
const store = openWorkspaceStore(database.appUrl, createDocumentService());
after(async () => {
  await store.close();
  await database[Symbol.asyncDispose]();
});

/** A workspace with short names for the steps of a test. */
async function workspaceOf(name: string) {
  const person = await signUp(database, name);
  const { workspaceId } = person;
  const actor: Actor = actorOf(person, workspaceId, 'owner');
  return {
    write: (path: string, text: string) =>
      writeNote(store, actor, workspaceId, path, text),
    change: async (note: Note, change: Parameters<typeof changeNote>[4]) =>
      movedNote(
        valueOf(await changeNote(store, actor, workspaceId, note, change))
          .revisions,
        note,
      ),
    restore: (note: Note, version: Note) =>
      restoreNote(
        store,
        actor,
        workspaceId,
        { ...note, path: version.path },
        version.head,
      ),
    restoreHere: (note: Note, version: Note) =>
      restoreNote(store, actor, workspaceId, note, version.head),
    changeAll: async (changes: Parameters<typeof changeNotes>[3]) =>
      valueOf(await changeNotes(store, actor, workspaceId, changes)),
    texts: () => textsOf(database, workspaceId),
  };
}

void test('a note that gives its path back links to the note that had the path', async () => {
  const { write, change, restore, texts } = await workspaceOf('path-swapper');
  const plan = await write('Plan.md', 'Old');
  const next = await write('New plan.md', 'Replaces [Plan](Plan.md)');
  const old = await change(plan, { text: 'Old', path: 'Old plan.md' });
  const now = await change(
    { ...next, head: await headOf(next) },
    { text: 'Replaces [Plan](Old%20plan.md)', path: 'Plan.md' },
  );
  await restore(now, next);
  await restore(old, plan);
  assert.deepEqual(await texts(), {
    'New plan.md': 'Replaces [Plan](Plan.md)',
    'Plan.md': 'Old',
  });
});

void test('a version from an old folder gets right links in the new folder', async () => {
  const { write, change, restoreHere, texts } =
    await workspaceOf('version-reader');
  await write('X.md', 'X');
  const text = '[X](X.md) and [me](Plan.md)';
  const plan = await write('Plan.md', text);
  const moved = await change(plan, { text: 'Short', path: 'Work/Plan.md' });
  await restoreHere(moved, plan);
  assert.equal(
    (await texts())['Work/Plan.md'],
    '[X](../X.md) and [me](Plan.md)',
  );
});

void test('links follow a note that comes back from Trash at another path', async () => {
  const { write, change, restore, texts } = await workspaceOf('trash-mover');
  const costs = await write('C.md', 'C');
  await write('A.md', '[C](C.md)');
  const moved = await change(costs, { text: 'C', path: 'W/B.md' });
  assert.equal((await texts())['A.md'], '[C](W/B.md)');
  const gone = await change(moved, 'delete');
  await restore(gone, costs);
  assert.deepEqual(await texts(), { 'A.md': '[C](C.md)', 'C.md': 'C' });
});

void test('links stay when another note had the path of the note in Trash', async () => {
  for (const otherGoes of [false, true]) {
    const { write, change, restore, texts } = await workspaceOf(
      `trash-keeper-${String(otherGoes)}`,
    );
    const costs = await write('C.md', 'C');
    await write('A.md', '[C](C.md)');
    const moved = await change(costs, { text: 'C', path: 'W/B.md' });
    const gone = await change(moved, 'delete');
    const other = await write('W/B.md', 'Other');
    if (otherGoes) await change(other, 'delete');
    await restore(gone, costs);
    assert.equal((await texts())['A.md'], '[C](W/B.md)');
  }
});

void test('a version from Trash follows the move of the note that has its path in Trash', async () => {
  const { write, change, changeAll, texts } = await workspaceOf('trash-twin');
  const text = 'See [B](X.md)';
  const first = await write('P.md', text);
  const gone = await change(
    await change(first, { text, path: 'X.md' }),
    'delete',
  );
  const other = await write('X.md', 'B');
  await changeAll([
    { note: gone, text, path: 'P.md', restoredFrom: first.head },
    { note: other, text: 'B', path: 'Y.md' },
  ]);
  assert.deepEqual(await texts(), { 'P.md': 'See [B](Y.md)', 'Y.md': 'B' });
});

void test('links follow the last live path, and not the path that a deletion names', async () => {
  const { write, change, restore, texts } = await workspaceOf('odd-deleter');
  const costs = await write('C.md', 'C');
  await write('A.md', '[C](C.md)');
  await write('D.md', '[Not there](P.md)');
  const gone = await change({ ...costs, path: 'P.md' }, 'delete');
  await restore(gone, { ...costs, path: 'W/C.md' });
  assert.deepEqual(await texts(), {
    'A.md': '[C](W/C.md)',
    'D.md': '[Not there](P.md)',
    'W/C.md': 'C',
  });
});

void test('new words that name a version keep their links', async () => {
  const { write, change, changeAll, texts } =
    await workspaceOf('version-namer');
  await write('W/X.md', 'X');
  const first = await write('N.md', 'First');
  const note = await change(first, { text: 'Second', path: 'W/N.md' });
  const text = 'New words and [X](X.md)';
  await changeAll([{ note, text, path: 'W/N.md', restoredFrom: first.head }]);
  assert.equal((await texts())['W/N.md'], text);
});

async function headOf({ fileId }: Note): Promise<string> {
  const { rows } = await database.admin.query<{ head: string }>(
    'select head_revision_id as head from files where id = $1',
    [fileId],
  );
  return rows[0]?.head ?? assert.fail();
}
