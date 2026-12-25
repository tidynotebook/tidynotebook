import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { glob, readFile } from 'node:fs/promises';
import { after, before, test } from 'node:test';
import {
  getChanges,
  getSnapshotPage,
  listFiles,
  startSnapshot,
  type Actor,
} from '@tidynotebook/core';
import type pg from 'pg';
import { actorOf, addMember, signUp } from '../testing/accounts.ts';
import { valueOf, writeNote, writeTask } from '../testing/content.ts';
import { openTestDatabase, type TestDatabase } from '../testing/database.ts';
import { createDocumentService } from './document-service.ts';
import { openPool } from './pool.ts';
import { openTaskArchive } from './task-archive.ts';
import {
  openWorkspaceStore,
  type WorkspaceStoreHandle,
} from './workspace-store/index.ts';
import { runTransaction } from './workspace-store/transaction.ts';

let database: TestDatabase;
let store: WorkspaceStoreHandle;
let pool: pg.Pool;
let actor: Actor;
let workspaceId: string;
let sharedId: string;

before(async () => {
  database = await openTestDatabase();
  store = openWorkspaceStore(database.appUrl, createDocumentService());
  pool = openPool({ connectionString: database.appUrl, max: 1 });
  const account = await signUp(database, 'reader');
  const other = await signUp(database, 'other');
  ({ workspaceId } = account);
  sharedId = other.workspaceId;
  actor = actorOf(account, workspaceId, 'owner');
  await addMember(database, sharedId, account, 'editor');
  for (const [writer, workspace] of [
    [actor, workspaceId],
    [actorOf(other, sharedId, 'owner'), sharedId],
  ] as const) {
    await writeNote(store, writer, workspace, 'note.md', 'A note.');
    const id = randomUUID();
    valueOf(
      await writeTask(store, writer, workspace, id, {
        kind: 'create',
        task: {
          id,
          occurrenceId: randomUUID(),
          title: 'A to-do',
          position: 'a',
        },
      }),
    );
  }
});
after(async () => {
  await pool.end();
  await store.close();
  await database[Symbol.asyncDispose]();
});

void test('the account and the workspace end with their transaction', async () => {
  const settings = `select nullif(current_setting('notesapp.account_id', true), '') as account,
            nullif(current_setting('notesapp.workspace_id', true), '') as workspace`;
  type Settings = { account: string | null; workspace: string | null };
  const transact = (statement: string) =>
    runTransaction<pg.PoolClient, void>(
      pool,
      actor,
      workspaceId,
      async (client) => {
        const { rows } = await client.query<Settings>(settings);
        assert.deepEqual(rows, [
          { account: actor.accountId, workspace: workspaceId },
        ]);
        await client.query(statement);
      },
      {},
      (client) => client,
    );
  const refuse = (code: string) =>
    `do $$ begin raise exception using errcode = '${code}'; end $$`;
  for (const [name, statement, fails] of [
    ['a commit', 'select 1', false],
    ['a rollback', 'rollback', false],
    ['an error', refuse('23505'), true],
    ['a cancelled request', refuse('57014'), true],
  ] as const) {
    const done = transact(statement);
    await (fails ? assert.rejects(done, name) : done);
    const { rows } = await pool.query<Settings>(settings);
    assert.deepEqual(rows, [{ account: null, workspace: null }], name);
  }
});

async function reads(): Promise<unknown> {
  const start = valueOf(
    await startSnapshot(store, actor, workspaceId, { syncVersion: 1 }),
  );
  const snapshot = valueOf(
    await getSnapshotPage(store, actor, workspaceId, {
      token: start.token,
      position: 0,
    }),
  );
  const archive = await openTaskArchive(pool, pool, actor, workspaceId);
  const exported: Buffer[] = [];
  try {
    for await (const part of archive.read()) exported.push(part);
  } finally {
    await archive.close();
  }
  return {
    snapshot: snapshot.items,
    feed: valueOf(
      await getChanges(store, actor, workspaceId, { cursor: '1', limit: 100 }),
    ),
    files: valueOf(
      await listFiles(store, actor, workspaceId, {
        cursor: null,
        limit: 100,
        sort: 'path',
      }),
    ),
    tasks: await store.transact(
      actor,
      workspaceId,
      (tx) =>
        tx.tasks().list({ list: 'open', all: true, limit: 100, cursor: null }),
      { readOnly: true },
    ),
    exported: Buffer.concat(exported).toString(),
  };
}

void test('a wrong name of the workspace hides no row from a read', async () => {
  const expected = await reads();
  assert.match(JSON.stringify(expected), /note\.md.*A to-do/);
  const functions = await database.admin.query<{ definition: string }>(
    `select pg_get_functiondef(oid) as definition from pg_proc
      where proname like 'notesapp\\_named\\_workspace\\_%'`,
  );
  assert.equal(functions.rows.length, 2);
  for (const name of [sharedId, randomUUID(), '', 'no workspace']) {
    for (const { definition } of functions.rows) {
      const named = definition.replace(
        "current_setting('notesapp.workspace_id', true)",
        `'${name}'`,
      );
      assert.notEqual(named, definition);
      await database.admin.query(named);
    }
    assert.deepEqual(await reads(), expected, `named ${name}`);
  }
});

/**
 * Each file that sets the account of a transaction. A new place names the
 * workspace too, or it states here why it cannot.
 */
const places: Readonly<Record<string, string>> = {
  'attachments/revisions.ts': 'names the workspace of the link',
  'attachments/workspace-client.ts': 'names the workspace',
  'task-archive.ts': 'names the workspace',
  'transaction-identity.ts': 'holds the statement',
  'workspace-store/publication-transaction.ts':
    'names the workspace of the link',
  'workspace-store/publication-unlock.ts': 'names the workspace of the link',
  'workspace-store/transaction.ts': 'names the workspace',
  'identity-store/transactions.ts':
    'no name, because the transaction belongs to an account',
  'note-refresh.ts':
    'no name, because the statement only calls a function that checks the member',
  'tag-fill.ts':
    'no name, because the statement only calls a function that checks the member',
};

void test('each place that sets the account names the workspace or states why not', async () => {
  const found: string[] = [];
  const folder = new URL('./', import.meta.url);
  for await (const file of glob('**/*.ts', { cwd: folder })) {
    if (file.endsWith('.test.ts') || file.startsWith('generated/')) continue;
    const text = await readFile(new URL(file, folder), 'utf8');
    const direct = text.includes("set_config('notesapp.account_id'");
    if (!direct && !/\b(nameTransaction|transactionName)\b/.test(text))
      continue;
    found.push(file);
    if (file !== 'transaction-identity.ts')
      assert.equal(direct, places[file]?.startsWith('no name') ?? false, file);
  }
  assert.deepEqual(found.sort(), Object.keys(places).sort());
});
