/**
 * An access policy answers one time for the workspace that a transaction
 * names, and one time for each row of another workspace. These tests compare
 * it with the plain rule, which answers for each row.
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import pg from 'pg';
import {
  accessAnswers,
  accessStatements,
  seedAccessProbes,
  type AccessProbes,
} from '../testing/access-probes.ts';
import { signUp } from '../testing/accounts.ts';
import { openTestDatabase, type TestDatabase } from '../testing/database.ts';
import { runtimeRole } from './migrate.ts';

const plainRole = 'plain_rules';
const roles = ['owner', 'admin', 'editor', 'viewer'] as const;
const shortcut =
  /\(workspace_id = \( SELECT notesapp_named_workspace_(?:member\(\)|role\((ARRAY\[[^\]]*\])\)) AS \w+\)\) OR /g;

type Policy = {
  readonly table: string;
  readonly name: string;
  readonly command: string;
  readonly using: string | null;
  readonly check: string | null;
};

let database: TestDatabase;
let client: pg.PoolClient;
let probes: AccessProbes;
let identities: readonly string[];
/** The values that a transaction can hold as the name of its workspace. */
let names: readonly string[];

const clauses = ({ using, check }: Policy, change = (rule: string) => rule) =>
  `${using === null ? '' : `using (${change(using)})`}
   ${check === null ? '' : `with check (${change(check)})`}`;

before(async () => {
  database = await openTestDatabase();
  const owners = [];
  for (const name of ['normal', 'deleting', 'locked', 'solo'])
    owners.push(await signUp(database, name));
  const stranger = await signUp(database, 'stranger');
  client = await database.admin.connect();
  for (const [index, { workspaceId }] of owners.entries())
    for (const [offset, role] of roles.entries())
      if (role !== 'owner')
        await client.query(
          `insert into memberships (workspace_id, account_id, role, color_slot)
           values ($1, $2, $3, $4)`,
          [
            workspaceId,
            owners[(index + offset) % owners.length]?.accountId,
            role,
            offset,
          ],
        );
  const [, deleting, locked, solo] = owners;
  await client.query(
    'update workspaces set deleting_at = now() where id = $1',
    [deleting?.workspaceId],
  );
  await client.query("update accounts set standing = 'locked' where id = $1", [
    locked?.accountId,
  ]);
  await client.query(
    `update accounts set plan_limits = '{}', collaboration = false where id = $1`,
    [solo?.accountId],
  );
  const { rows } = await client.query<Policy>(
    `select tablename as "table", policyname as name, cmd as command,
            qual as using, with_check as check
       from pg_policies
      where $1 = any (roles) and tablename in (
        select tablename from pg_policies
         where concat(qual, with_check) like '%notesapp_named_workspace_%')
      order by tablename, policyname`,
    [runtimeRole],
  );
  const tables = [...new Set(rows.map(({ table }) => table))];
  await client.query(`create role ${plainRole};
    grant usage on schema public to ${plainRole};
    grant execute on all functions in schema public to ${plainRole}`);
  for (const policy of rows)
    await client.query(
      `create policy plain_${policy.name} on ${policy.table}
          for ${policy.command} to ${plainRole}
          ${clauses(policy, (rule) => rule.replaceAll(shortcut, ''))}`,
    );
  const workspaces = owners.map(({ workspaceId }) => workspaceId);
  probes = await seedAccessProbes(
    client,
    tables,
    workspaces,
    owners.map(({ accountId }) => accountId),
    [runtimeRole, plainRole],
  );
  identities = [...probes.accounts, stranger.accountId, randomUUID(), ''];
  names = ['', 'no workspace', randomUUID(), ...workspaces];
});
after(async () => {
  client.release();
  await database[Symbol.asyncDispose]();
});

async function answersOf(
  role: string,
  tableName: string,
  workspace: string,
): Promise<readonly (readonly string[])[]> {
  const table = probes.tables.find(({ name }) => name === tableName);
  assert.ok(table);
  const answers = [];
  for (const account of identities)
    answers.push(
      await accessAnswers(
        client,
        role,
        account,
        workspace,
        accessStatements(probes, table, account),
      ),
    );
  return answers;
}

void test('a named workspace changes no answer of the access rules', async () => {
  await client.query('begin');
  try {
    for (const [index, { name }] of probes.tables.entries()) {
      const plain = await answersOf(plainRole, name, '');
      const { workspaces } = probes;
      const named =
        index === 0 ? names : [workspaces[index % workspaces.length] ?? ''];
      for (const workspace of named)
        assert.deepEqual(
          await answersOf(runtimeRole, name, workspace),
          plain,
          `${name}, named ${workspace}`,
        );
    }
  } finally {
    await client.query('rollback');
  }
});

void test('each role that writes is a member, so the read rule covers it', async () => {
  const seen = new Set<string>();
  for (const account of identities)
    for (const name of names) {
      await client.query('begin');
      await client.query(
        "select set_config('notesapp.account_id', $1, true), set_config('notesapp.workspace_id', $2, true)",
        [account, name],
      );
      for (const workspace of [...probes.workspaces, randomUUID()]) {
        const { rows } = await client.query<{
          member: boolean;
          role: string | null;
          named_member: string | null;
          named_role: string | null;
        }>(
          `select notesapp_is_member($1) as member, notesapp_member_role($1) as role,
                  notesapp_named_workspace_member() as named_member,
                  notesapp_named_workspace_role(array[notesapp_member_role($1)]) as named_role`,
          [workspace],
        );
        const [answer] = rows;
        assert.ok(answer);
        seen.add(answer.role ?? 'none');
        assert.equal(answer.member, answer.role !== null);
        if (name === workspace) {
          assert.equal(answer.named_member, answer.member ? name : null);
          assert.equal(answer.named_role, answer.member ? name : null);
        }
      }
      await client.query('rollback');
    }
  assert.deepEqual([...seen].sort(), [
    'admin',
    'editor',
    'none',
    'owner',
    'viewer',
  ]);
});

void test('the next statement sees a right that ended', async () => {
  const [workspace = ''] = probes.workspaces;
  const editor = probes.accounts[2] ?? '';
  const reach = (command: string) =>
    accessAnswers(client, runtimeRole, editor, workspace, [
      `${command} files where workspace_id = ${pg.escapeLiteral(workspace)}`,
    ]);
  await client.query('begin');
  assert.deepEqual(await reach('delete from'), ['4']);
  await client.query(
    "update memberships set role = 'viewer' where workspace_id = $1 and account_id = $2",
    [workspace, editor],
  );
  assert.deepEqual(await reach('delete from'), ['0']);
  assert.deepEqual(await reach('select from'), ['4']);
  await client.query(
    'delete from memberships where workspace_id = $1 and account_id = $2',
    [workspace, editor],
  );
  assert.deepEqual(await reach('select from'), ['0']);
  await client.query('rollback');
});

/** Rules of tables where a statement reaches few rows, so it asks for each. */
const answeredByRow = [
  'changesets.workspace_read',
  'daily_note_settings.daily_note_settings_member_policy',
  'memberships.memberships_read_policy',
  'mutation_receipts.mutation_receipts_member_policy',
  'note_client_bindings.workspace_read',
  'publications.publications_member_policy',
  'purge_markers.workspace_read',
  'reading_tickets.reading_tickets_member_policy',
  'revision_contributors.workspace_read',
  'revision_parents.workspace_read',
  'snapshots.snapshots_member_policy',
  'template_settings.template_settings_member_policy',
  'workspace_cursors.workspace_read',
  'workspace_cursors.workspace_write',
  'workspace_favorites.workspace_favorites_member_policy',
  'workspace_usage.workspace_read',
  'workspace_usage.workspace_write',
  'workspace_welcome_notes.workspace_welcome_notes_account_owner',
];

void test('each access policy asks one time for each statement', async () => {
  const { rows } = await client.query<Policy>(
    `select tablename as "table", policyname as name, cmd as command,
            qual as using, with_check as check
       from pg_policies
      where $1 = any (roles)
        and concat(qual, with_check) ~ 'notesapp_(is_member|member_role)\\(workspace_id'
      order by tablename, policyname`,
    [runtimeRole],
  );
  const byRow = new Set<string>();
  for (const { table, name, using, check } of rows)
    for (const rule of [using, check])
      if (rule !== null) {
        const asked = rule.replaceAll(
          shortcut,
          (_, listed: string | undefined) =>
            listed === undefined ? 'member:' : `${listed}:`,
        );
        const plain = asked
          .replaceAll('member:notesapp_is_member(workspace_id)', '')
          .replaceAll(
            /(ARRAY\[[^\]]*\]):\(notesapp_member_role\(workspace_id\) = ANY \(\1\)\)/g,
            '',
          );
        assert.doesNotMatch(plain, /member:|\]:/, `${table}.${name}`);
        if (/notesapp_(is_member|member_role)\(/.test(plain))
          byRow.add(`${table}.${name}`);
      }
  assert.deepEqual([...byRow].sort(), answeredByRow);
});
