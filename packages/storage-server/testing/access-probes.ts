/**
 * Statements that show which rows the access rules of a role let through.
 *
 * Each probe table holds rows of every probe workspace. A workspace has twice
 * the rows of the one before it, so a row count also tells whose rows a
 * statement reached. Every statement runs and is undone, and its answer is the
 * row count or the SQLSTATE of the refusal.
 */
import pg from 'pg';

type Column = {
  readonly name: string;
  readonly type: string;
  readonly category: string;
  readonly account: boolean;
  readonly label: string | null;
};
type ProbeTable = {
  readonly name: string;
  readonly columns: readonly Column[];
  readonly key: string;
};
export type AccessProbes = {
  readonly workspaces: readonly string[];
  /** The accounts in the order of `seedAccessProbes`. */
  readonly accounts: readonly string[];
  readonly tables: readonly ProbeTable[];
};

const value = (input: unknown): string => pg.escapeLiteral(String(input));
const firstRows = 4;

const prober = `
  create or replace function access_probe(p_statements text[], p_account text, p_workspace text)
  returns text[] language plpgsql as $probe$
  declare
    statement text;
    reached bigint;
    answers text[] := '{}';
  begin
    perform set_config('notesapp.account_id', p_account, true),
            set_config('notesapp.workspace_id', p_workspace, true);
    foreach statement in array p_statements loop
      begin
        execute statement;
        get diagnostics reached = row_count;
        raise exception using errcode = 'TN001';
      exception
        when sqlstate 'TN001' then answers := answers || reached::text;
        when others then answers := answers || sqlstate::text;
      end;
    end loop;
    return answers;
  end $probe$;
  grant execute on function access_probe to public;`;

async function columnsOf(
  client: pg.ClientBase,
  table: string,
): Promise<readonly Column[]> {
  const { rows } = await client.query<Column>(
    `select a.attname as name, format_type(a.atttypid, null) as type,
            t.typcategory as category,
            exists (select from pg_constraint c
               where c.conrelid = a.attrelid and c.contype = 'f'
                 and c.confrelid = 'accounts'::regclass
                 and c.conkey = array[a.attnum])
              or a.attname ~ 'account_id$' as account,
            (select enumlabel from pg_enum where enumtypid = t.oid
              order by enumsortorder limit 1) as label
       from pg_attribute a join pg_type t on t.oid = a.atttypid
      where a.attrelid = $1::regclass and a.attnum > 0
        and not a.attisdropped and a.attgenerated = ''
      order by a.attnum`,
    [table],
  );
  return rows;
}

/** Row `number` of a table. Rows with one number refer to each other. */
function rowOf(
  { columns }: ProbeTable,
  number: number,
  workspace: string,
  account: string,
): Record<string, unknown> {
  const sample = ({ name, type, category, account: owns, label }: Column) => {
    if (name === 'workspace_id') return workspace;
    if (owns) return account;
    if (label !== null) return label;
    if (type === 'uuid')
      return `00000000-0000-4000-8000-${String(number).padStart(12, '0')}`;
    if (type === 'jsonb') return {};
    switch (category) {
      case 'A':
        return [];
      case 'B':
        return true;
      case 'D':
        return '2026-01-01T00:00:00Z';
      case 'N':
        return number;
      default:
        return `x${String(number)}`;
    }
  };
  return Object.fromEntries(
    columns.map((column) => [column.name, sample(column)]),
  );
}

function insertOf(table: ProbeTable, rows: readonly object[]): string {
  const names = table.columns.map(({ name }) => name).join(', ');
  return `insert into ${table.name} (${names}) select ${names}
    from jsonb_populate_recordset(null::${table.name}, ${value(JSON.stringify(rows))}::jsonb)`;
}

const rowNumber = (workspace: number, row: number): number =>
  workspace * 1000 + row;

/**
 * Fills the tables and gives the tested roles every right on them. The checks,
 * the foreign keys and the triggers go away, because the subject is the rules
 * and not what a row holds.
 */
export async function seedAccessProbes(
  client: pg.ClientBase,
  names: readonly string[],
  workspaces: readonly string[],
  accounts: readonly string[],
  roles: readonly string[],
): Promise<AccessProbes> {
  await client.query(prober);
  const tables: ProbeTable[] = [];
  for (const name of names) {
    const { rows: found } = await client.query<{ statement: string }>(
      `select format('alter table %s drop constraint %I',
                     conrelid::regclass, conname) as statement
         from pg_constraint
        where contype = 'c' and conrelid = $1::regclass`,
      [name],
    );
    for (const { statement } of found) await client.query(statement);
    await client.query(`alter table ${name} disable trigger all`);
    await client.query(`delete from ${name}`);
    await client.query(`grant all on ${name} to ${roles.join(', ')}`);
    const { rows: keys } = await client.query<{ key: string }>(
      `select string_agg(quote_ident(a.attname), ', ') as key
         from pg_index i join pg_attribute a
           on a.attrelid = i.indrelid and a.attnum = any (i.indkey)
        where i.indrelid = $1::regclass and i.indisprimary`,
      [name],
    );
    const table: ProbeTable = {
      name,
      columns: await columnsOf(client, name),
      key: keys[0]?.key ?? '',
    };
    tables.push(table);
    const rows = workspaces.flatMap((workspace, index) =>
      Array.from({ length: firstRows * 2 ** index }, (_, row) =>
        rowOf(
          table,
          rowNumber(index, row),
          workspace,
          accounts[row % firstRows] ?? '',
        ),
      ),
    );
    await client.query(insertOf(table, rows));
  }
  await client.query('analyze');
  return { workspaces, accounts, tables };
}

/** The statements that one account tries on one table. */
export function accessStatements(
  { workspaces, accounts }: AccessProbes,
  table: ProbeTable,
  account: string,
): readonly string[] {
  const { name, key, columns } = table;
  const change = 'workspace_id = workspace_id';
  const own = Math.max(accounts.indexOf(account), 0) % firstRows;
  const self = account === '' ? (accounts[0] ?? '') : account;
  const other = accounts[(own + 1) % firstRows] ?? '';
  const statements = [
    `select from ${name}`,
    `select from ${name} a join ${name} b on a.workspace_id < b.workspace_id`,
    `select from ${name} for update`,
    `select from ${name} for share`,
    `update ${name} set ${change} returning *`,
    `delete from ${name}`,
  ];
  const last = columns.at(-1)?.name ?? '';
  for (const [index, workspace] of workspaces.entries()) {
    const held = insertOf(table, [
      rowOf(table, rowNumber(index, own), workspace, self),
    ]);
    const fresh = (owner: string) =>
      insertOf(table, [rowOf(table, rowNumber(index, 999), workspace, owner)]);
    const next = workspaces[(index + 1) % workspaces.length];
    const here = `where workspace_id = ${value(workspace)}`;
    statements.push(
      `${fresh(self)} returning *`,
      fresh(other),
      `${held} on conflict do nothing`,
      `${held} on conflict (${key}) do update set ${last} = excluded.${last}`,
      `update ${name} set ${change} ${here}`,
      `update ${name} set workspace_id = ${value(next)} ${here}`,
    );
  }
  return statements;
}

/** The answers of the statements, for a role that acts for the account. */
export async function accessAnswers(
  client: pg.ClientBase,
  role: string,
  account: string,
  workspace: string,
  statements: readonly string[],
): Promise<readonly string[]> {
  await client.query(`set local role ${role}`);
  const { rows } = await client.query<{ answers: string[] }>(
    'select access_probe($1::text[], $2::text, $3::text) as answers',
    [statements, account, workspace],
  );
  await client.query('reset role');
  return rows[0]?.answers ?? [];
}
