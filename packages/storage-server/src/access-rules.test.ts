/**
 * The access rules of the database, measured on the migrated schema.
 *
 * Every table holds one row of the owner of a workspace. Each identity tries
 * every statement on that row, and `rules` states the statements that pass. A
 * new table is not in `rules`, so the test fails until its rule is stated.
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { after, before, test } from 'node:test';
import pg from 'pg';
import { addMember, signUp } from '../testing/accounts.ts';
import { openTestDatabase, type TestDatabase } from '../testing/database.ts';
import { functionChanges, readFunctionSources } from '../testing/functions.ts';
import { generatedFile, queryTypes } from '../testing/queries.ts';
import { requiredSchemaVersion } from './migrate.ts';

type Access = Readonly<Record<string, string>>;

/** The rows of one account. Every account can add rows of its own. */
const personal = (verbs: string): Access => ({
  owner: verbs,
  admin: 'insert',
  editor: 'insert',
  viewer: 'insert',
  stranger: 'insert',
});
/** The rows of one account in a workspace, which every member can add. */
const memberOwned = (verbs: string): Access => ({
  owner: verbs,
  admin: 'insert',
  editor: 'insert',
  viewer: 'insert',
});
/** The content of a workspace: a viewer reads, and the other roles write. */
const content = (verbs: string, editorVerbs = verbs): Access => ({
  owner: verbs,
  admin: editorVerbs,
  editor: editorVerbs,
  viewer: 'read',
});
const readByMembers = content('read');
const signIn: Access = { auth: 'read insert update delete' };
/** Only the functions of the schema owner reach these rows. */
const closed: Access = {};

/**
 * The statements that pass for each identity. "insert" adds a row in the name
 * of the identity, and "forge" adds it in the name of the owner.
 */
const rules: Readonly<Record<string, Access>> = {
  account_audit_events: personal('read insert'),
  account_consents: personal('read insert update'),
  account_events: closed,
  account_handoffs: closed,
  account_identities: closed,
  account_preferences: personal('read insert update'),
  account_themes: personal('read insert delete'),
  accounts: { owner: 'read' },
  api_keys: closed,
  app_changes: closed,
  app_sources: closed,
  archive_delete_claims: closed,
  archive_import_activity_retries: closed,
  archive_import_deletes: memberOwned('insert'),
  archive_import_results: memberOwned('read insert'),
  archive_import_uploads: memberOwned('read insert update'),
  archive_jobs: closed,
  archive_multipart_retries: closed,
  archive_multipart_scans: closed,
  attachment_objects: content('read insert update'),
  attachment_reclaim_queue: closed,
  attempt_counters: closed,
  auth_account: signIn,
  // A token write needs the lock of its client and account first.
  auth_oauth_access_token: { auth: 'read' },
  // The delete of a client also deletes its tokens, so it needs the same lock.
  auth_oauth_client: { auth: 'read insert update' },
  auth_oauth_client_assertion: signIn,
  auth_oauth_client_resource: signIn,
  auth_oauth_consent: signIn,
  auth_oauth_refresh_token: { auth: 'read' },
  auth_oauth_resource: signIn,
  auth_rate_limit: signIn,
  auth_session: signIn,
  auth_user: signIn,
  auth_verification: signIn,
  changesets: content('read insert'),
  contents: content('read insert'),
  daily_note_settings: {
    owner: 'read insert update',
    admin: 'insert',
    editor: 'insert',
  },
  daily_runs: closed,
  files: content('read insert update'),
  hosted_plan_writer_releases: closed,
  installation_settings: closed,
  invitations: closed,
  live_paths: content('read insert update delete'),
  mail_days: closed,
  memberships: readByMembers,
  monthly_usage: closed,
  mutation_receipts: memberOwned('read insert'),
  note_client_bindings: content('read insert'),
  note_documents: content('read insert update delete'),
  note_links: content('read insert delete'),
  note_tags: content('read insert update delete'),
  note_terms: content('read insert update delete'),
  notification_attempts: closed,
  notification_channels: personal('read insert update delete'),
  notification_deliveries: closed,
  portable_markdown_migration_report: closed,
  publication_reports: closed,
  // A link always belongs to the owner of the workspace.
  publications: { owner: 'read insert update', admin: 'read forge update' },
  purge_markers: content('read insert'),
  read_only_folders: content('read insert delete'),
  reading_tickets: {
    owner: 'read insert',
    admin: 'read insert',
    editor: 'read insert',
    viewer: 'read insert',
  },
  reminder_schedule: closed,
  revision_contributors: {
    owner: 'read insert',
    admin: 'read',
    editor: 'read',
    viewer: 'read',
  },
  revision_parents: content('read insert'),
  revisions: content('read insert'),
  schedule_requests: closed,
  search_index: content('read insert update delete'),
  search_word_changes: closed,
  search_words: closed,
  snapshot_items: {
    owner: 'read insert delete',
    admin: 'read insert delete',
    editor: 'read insert delete',
    viewer: 'read insert delete',
  },
  snapshots: {
    owner: 'read insert delete',
    admin: 'read insert delete',
    editor: 'read insert delete',
    viewer: 'read insert delete',
  },
  stream_reservations: closed,
  sync_changes: content('read insert'),
  tag_rename_notes: content('read update'),
  tag_renames: content('read update'),
  task_completions: content('read insert delete'),
  task_events: content('read insert'),
  task_reminders: content('read insert update delete'),
  // Only a task in the trash can be deleted, and the seed puts it there.
  tasks: {
    owner: 'read insert update delete',
    admin: 'read insert update delete',
    editor: 'read insert update',
    viewer: 'read',
  },
  template_settings: {
    owner: 'read insert update',
    admin: 'insert',
    editor: 'insert',
  },
  used_challenges: closed,
  workspace_cursors: readByMembers,
  workspace_erasures: closed,
  // Favourites belong to one member. A viewer has favourites too.
  workspace_favorites: {
    owner: 'read insert update',
    admin: 'insert',
    editor: 'insert',
    viewer: 'insert',
  },
  workspace_invitations: closed,
  workspace_usage: readByMembers,
  workspace_welcome_notes: { owner: 'read update' },
  workspaces: {
    owner: 'read update',
    admin: 'read update',
    editor: 'read',
    viewer: 'read',
  },
};

/** The values that decide a rule, where any other value takes a sample. */
const seeds: Readonly<Record<string, unknown>> = {
  'auth_oauth_consent.user_id': 'owner',
  'notification_channels.kind': 'ntfy',
  'tasks.trashed_at': new Date(),
};

type Column = {
  readonly name: string;
  readonly type: string;
  readonly category: string;
  readonly required: boolean;
  readonly account: boolean;
  readonly label: string | null;
};
type Table = {
  readonly name: string;
  readonly columns: readonly Column[];
  /** The condition that selects the row of the owner. */
  readonly where: string;
  readonly row: Record<string, unknown>;
};
type Identity = {
  readonly name: string;
  readonly client: pg.Client;
  readonly account: string | null;
};

const value = (input: unknown): string => pg.escapeLiteral(String(input));

let database: TestDatabase;
let workspaceId: string;
let ownerId: string;
const identities: Identity[] = [];
const clients: pg.Client[] = [];

before(async () => {
  database = await openTestDatabase();
  const owner = await signUp(database, 'owner');
  ({ workspaceId, accountId: ownerId } = owner);
  const connect = async (url: string): Promise<pg.Client> => {
    const client = new pg.Client(url);
    clients.push(client);
    await client.connect();
    return client;
  };
  const app = await connect(database.appUrl);
  identities.push({ name: 'owner', client: app, account: ownerId });
  for (const role of ['admin', 'editor', 'viewer'] as const) {
    const member = await signUp(database, role);
    await addMember(database, workspaceId, member, role);
    identities.push({ name: role, client: app, account: member.accountId });
  }
  const stranger = await signUp(database, 'stranger');
  identities.push(
    { name: 'stranger', client: app, account: stranger.accountId },
    { name: 'nobody', client: app, account: null },
    {
      name: 'auth',
      client: await connect(database.authUrl),
      account: null,
    },
    {
      name: 'worker',
      client: await connect(database.workerUrl),
      account: null,
    },
  );
});
after(async () => {
  for (const client of clients) await client.end();
  await database[Symbol.asyncDispose]();
});

async function columnsOf(
  admin: pg.PoolClient,
  table: string,
): Promise<readonly Column[]> {
  const { rows } = await admin.query<Column>(
    `select a.attname as name, format_type(a.atttypid, null) as type,
            t.typcategory as category,
            a.attnotnull and not a.atthasdef as required,
            a.attname ~ 'account_id$' or exists (
              select from pg_constraint c
               where c.conrelid = a.attrelid and c.contype = 'f'
                 and c.confrelid = 'accounts'::regclass
                 and c.conkey = array[a.attnum]) as account,
            (select enumlabel from pg_enum where enumtypid = t.oid
              order by enumsortorder limit 1) as label
       from pg_attribute a join pg_type t on t.oid = a.atttypid
      where a.attrelid = $1::regclass and a.attnum > 0
        and not a.attisdropped and a.attgenerated = ''
        and a.attidentity <> 'a'
      order by a.attnum`,
    [table],
  );
  return rows;
}

function sample(table: string, column: Column, id: string): unknown {
  const seed = seeds[`${table}.${column.name}`];
  if (seed !== undefined) return seed;
  if (column.name === 'workspace_id') return workspaceId;
  if (column.account) return ownerId;
  if (column.label !== null) return column.label;
  if (column.type === 'uuid') return id;
  if (column.type === 'jsonb') return '{}';
  switch (column.category) {
    case 'A':
      return '{}';
    case 'B':
      return true;
    case 'D':
      return new Date();
    case 'N':
      return 1;
    default:
      return 'x';
  }
}

/**
 * Finds the row of the owner in each table, or adds one. The seed turns off
 * the triggers, the foreign keys and the value checks, because the subject is
 * who reaches a row and not what the row holds.
 */
async function seededTables(): Promise<readonly Table[]> {
  const admin = await database.admin.connect();
  try {
    await admin.query('begin');
    await admin.query("set local session_replication_role = 'replica'");
    const { rows: names } = await admin.query<{ name: string }>(
      `select relname as name from pg_class
        where relnamespace = 'public'::regnamespace and relkind in ('r', 'p')
        order by relname`,
    );
    const { rows: checks } = await admin.query<{ statement: string }>(
      `select format('alter table %s drop constraint %I',
                     conrelid::regclass, conname) as statement
         from pg_constraint
        where contype = 'c' and connamespace = 'public'::regnamespace
          and conrelid <> 0`,
    );
    for (const { statement } of checks) await admin.query(statement);
    const id = randomUUID();
    const tables: Table[] = [];
    for (const { name } of names) {
      const columns = await columnsOf(admin, name);
      const has = (column: string): boolean =>
        columns.some((entry) => entry.name === column);
      const account = columns.find((column) => column.account)?.name;
      const where =
        name === 'workspaces'
          ? `id = ${value(workspaceId)}`
          : name === 'accounts'
            ? `id = ${value(ownerId)}`
            : has('workspace_id')
              ? `workspace_id = ${value(workspaceId)}`
              : account === undefined
                ? 'true'
                : `${account} = ${value(ownerId)}`;
      const read = () =>
        admin.query<{ row: Record<string, unknown> }>(
          `select to_jsonb(t) as row from ${name} t where ${where} limit 1`,
        );
      let found = await read();
      if (found.rows.length === 0) {
        const filled = columns.filter(
          (column) =>
            column.required ||
            column.account ||
            column.name === 'workspace_id' ||
            `${name}.${column.name}` in seeds,
        );
        await admin.query(
          `insert into ${name} (${filled.map((column) => column.name).join(', ')})
           values (${filled.map((_, index) => `$${String(index + 1)}`).join(', ')})`,
          filled.map((column) => sample(name, column, id)),
        );
        found = await read();
      }
      const row = found.rows[0]?.row;
      assert.ok(row, `The table ${name} has no row of the owner.`);
      tables.push({ name, columns, where, row });
    }
    await admin.query('commit');
    return tables;
  } finally {
    admin.release();
  }
}

/** Whether the access rules let the statement reach a row. */
async function passes(
  { client, account }: Identity,
  statement: string,
): Promise<boolean> {
  await client.query(
    `begin; select set_config('notesapp.account_id', ${value(account ?? '')}, true)`,
  );
  try {
    const { rowCount } = await client.query(statement);
    return (rowCount ?? 0) > 0;
  } catch (error) {
    if (!(error instanceof pg.DatabaseError)) throw error;
    if (error.code === '42501') return false;
    // The row passed the rules, and a constraint or a trigger refused it.
    if (error.code?.startsWith('42') === true) throw error;
    return true;
  } finally {
    await client.query('rollback');
  }
}

/** The insert of the row, with `account` in the account columns if given. */
function insertOf({ name, columns, row }: Table, account?: string): string {
  const copy = { ...row };
  if (account !== undefined)
    for (const column of columns)
      if (column.account) copy[column.name] = account;
  const names = columns.map((column) => column.name).join(', ');
  return `insert into ${name} (${names}) select ${names}
    from jsonb_populate_record(null::${name}, ${value(JSON.stringify(copy))})`;
}

async function accessOf(table: Table, identity: Identity): Promise<string> {
  const { name, columns, where } = table;
  const {
    rows: [updatable],
  } = await identity.client.query<{ name: string }>(
    `select attname as name from pg_attribute
      where attrelid = $1::regclass and attnum > 0 and not attisdropped
        and attgenerated = '' and has_column_privilege(attrelid, attnum, 'UPDATE')
      order by attnum limit 1`,
    [name],
  );
  const { account } = identity;
  const attempts: readonly (readonly [string, string | undefined])[] = [
    ['read', `select 1 from ${name} where ${where}`],
    ['insert', insertOf(table, account ?? undefined)],
    [
      'forge',
      account !== null &&
      account !== ownerId &&
      columns.some((column) => column.account)
        ? insertOf(table)
        : undefined,
    ],
    [
      'update',
      updatable &&
        `update ${name} set ${updatable.name} = ${updatable.name} where ${where}`,
    ],
    ['delete', `delete from ${name} where ${where}`],
  ];
  const passed: string[] = [];
  for (const [verb, statement] of attempts)
    if (statement !== undefined && (await passes(identity, statement)))
      passed.push(verb);
  return passed.join(' ');
}

void test('each identity reaches only the rows that the rules state', async () => {
  const measured: Record<string, Access> = {};
  for (const table of await seededTables()) {
    const access: Record<string, string> = {};
    for (const identity of identities) {
      const passed = await accessOf(table, identity);
      if (passed !== '') access[identity.name] = passed;
    }
    measured[table.name] = access;
  }
  assert.deepEqual(measured, rules);
});

void test('an editor changes a task and not the account that made it', async () => {
  const editor = identities.find(({ name }) => name === 'editor');
  assert.ok(editor);
  const change = (column: string) =>
    passes(
      editor,
      `update tasks set ${column} = ${column} where workspace_id = ${value(workspaceId)}`,
    );
  assert.equal(await change('title'), true);
  assert.equal(await change('created_by'), false);
  assert.equal(await change('created_by_grant'), false);
});

void test('no runtime role reads a view, which would pass the row policies', async () => {
  const { rows } = await database.admin.query(
    `select c.relname, g.grantee::regrole::text as role
       from pg_class c, aclexplode(c.relacl) g
      where c.relnamespace = 'public'::regnamespace
        and c.relkind in ('v', 'm') and g.grantee <> c.relowner`,
  );
  assert.deepEqual(rows, []);
});

void test('the migrations give each function the definition of its source file', async () => {
  const { statements } = await functionChanges(
    database.admin,
    await readFunctionSources(),
  );
  assert.deepEqual(statements, [], 'Run pnpm db:functions.');
  const { rows } = await database.admin.query(
    'select notesapp_schema_version() as version',
  );
  assert.deepEqual(rows, [{ version: requiredSchemaVersion }]);
});

void test('a changed source file gives the statements of its migration', async () => {
  const sources = new Map<string, { readonly text: string }>(
    await readFunctionSources(),
  );
  const define = (signature: string, body: string, grant = '') =>
    `create or replace function public.${signature} language sql
     set search_path = pg_catalog as $$ ${body} $$;${grant}`;
  // The first name needs the second one, and the third gets a new result type.
  sources.set('a_caller', {
    text: define('a_caller() returns integer', 'select public.b_new(1)'),
  });
  sources.set('b_new', {
    text: define(
      'b_new(value integer) returns integer',
      'select value',
      'grant execute on function public.b_new to notesapp_auth;',
    ),
  });
  sources.set('notesapp_schema_version', {
    text: define('notesapp_schema_version() returns text', "select '1'"),
  });
  sources.delete('notesapp_revoke_api_key');
  const { statements } = await functionChanges(database.admin, sources);
  const roles = 'PUBLIC, notesapp_app, notesapp_auth, notesapp_worker';
  assert.deepEqual(
    statements.map((statement) =>
      statement.replace(/^(CREATE OR REPLACE FUNCTION \S+\().*/s, '$1'),
    ),
    [
      'DROP FUNCTION public.notesapp_schema_version();',
      'CREATE OR REPLACE FUNCTION public.notesapp_schema_version(',
      `REVOKE ALL ON FUNCTION public.notesapp_schema_version() FROM ${roles};`,
      'CREATE OR REPLACE FUNCTION public.b_new(',
      `REVOKE ALL ON FUNCTION public.b_new(integer) FROM ${roles};`,
      'GRANT EXECUTE ON FUNCTION public.b_new(integer) TO notesapp_auth;',
      'CREATE OR REPLACE FUNCTION public.a_caller(',
      `REVOKE ALL ON FUNCTION public.a_caller() FROM ${roles};`,
      'DROP FUNCTION public.notesapp_revoke_api_key(uuid);',
    ],
  );
});

void test('no function gives a role more than its own rights', async () => {
  const { rows } = await database.admin.query<{
    name: string;
    everyone: boolean;
    foreign: boolean;
    unpinned: boolean;
    auth: boolean;
    worker: boolean;
  }>(
    `select p.oid::regprocedure::text as name,
            p.prorettype <> 'trigger'::regtype and exists (
              select from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner)))
               where grantee = 0) as everyone,
            p.proowner <> 'schema_owner'::regrole as foreign,
            p.prosecdef and not coalesce(p.proconfig::text ~ 'search_path=pg_catalog', false)
              as unpinned,
            has_function_privilege('notesapp_auth', p.oid, 'EXECUTE') as auth,
            has_function_privilege('notesapp_worker', p.oid, 'EXECUTE') as worker
       from pg_proc p
      where p.pronamespace = 'public'::regnamespace
        and p.prorettype <> 'trigger'::regtype
        and not exists (select from pg_depend d
                         where d.objid = p.oid and d.deptype = 'e')
      order by 1`,
  );
  const named = (
    key: 'everyone' | 'foreign' | 'unpinned' | 'auth' | 'worker',
  ) => [
    ...new Set(
      rows.filter((row) => row[key]).map(({ name }) => name.split('(')[0]),
    ),
  ];
  assert.deepEqual(named('everyone'), []);
  assert.deepEqual(named('foreign'), []);
  assert.deepEqual(named('unpinned'), []);
  assert.deepEqual(named('auth'), [
    'notesapp_claim_daily_run',
    'notesapp_lock_account',
    'notesapp_oauth_account',
    'notesapp_oauth_grant_allowed',
    'notesapp_oauth_issue_allowed',
    'notesapp_oauth_lock_pair',
    'notesapp_scheduled_access_enabled',
  ]);
  assert.deepEqual(named('worker'), [
    'begin_dispatch',
    'cancel_receipt_resend',
    'claim_deliveries',
    'compute_schedules',
    'notification_delivery_health',
    'plan_due_schedules',
    'record_delivery_result',
    'record_notification_receipt',
    'start_receipt_resend',
  ]);
});

void test('the types of the SQL statements are current', async () => {
  assert.ok(
    (await queryTypes(database.admin)) ===
      (await readFile(generatedFile, 'utf8')),
    'Run `pnpm db:types`.',
  );
});

void test('a static SQL statement needs its values', async () => {
  await assert.rejects(
    // @ts-expect-error The statement takes one value.
    () => database.admin.query('select notesapp_member_role($1) as role'),
  );
});
