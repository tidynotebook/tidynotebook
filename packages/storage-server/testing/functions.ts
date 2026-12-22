/**
 * The source files of the database functions.
 *
 * `functions/<area>/<name>.sql` holds the current definition of one function,
 * with its overloads and its grants. A function with no grant answers only to
 * the owner of the schema. To add, change or remove a function, do so with its
 * file, as `CREATE OR REPLACE`, and run
 *
 *     pnpm db:functions <migration name>
 *
 * The command applies the changed files to a migrated PGlite, writes them back
 * in the form that PostgreSQL gives, and writes the migration. With no name it
 * completes the last migration, which must not be on `main`.
 */
import { execFileSync } from 'node:child_process';
import { glob, readFile, writeFile } from 'node:fs/promises';
import { basename } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import type pg from 'pg';
import { authRole, migrationsFolder, runtimeRole } from '../src/migrate.ts';
import { notificationWorkerRole } from '../src/notification-worker-role.ts';
import { postgresFailure } from '../src/workspace-store/errors.ts';
import { openTestDatabase } from './database.ts';

const packageFolder = fileURLToPath(new URL('../', import.meta.url));
const migrateFile = `${packageFolder}src/migrate.ts`;
const marker =
  '-- Written by `pnpm db:functions` from packages/storage-server/functions.\n';
const breakpoint = '\n--> statement-breakpoint\n';
const versionFunction = 'notesapp_schema_version';
const roles = `PUBLIC, ${runtimeRole}, ${authRole}, ${notificationWorkerRole}`;

type Source = { readonly path: string; readonly text: string };

/** Reads the source files by the name of their function. */
export async function readFunctionSources(): Promise<Map<string, Source>> {
  const sources = new Map<string, Source>();
  for await (const file of glob('functions/*/*.sql', { cwd: packageFolder })) {
    const name = basename(file, '.sql');
    if (sources.has(name))
      throw new Error(`The function ${name} has more than one source file.`);
    const path = packageFolder + file;
    sources.set(name, { path, text: await readFile(path, 'utf8') });
  }
  return sources;
}

/** Splits the comment at the start of a source file from the definition. */
function split(text: string): readonly [comment: string, definition: string] {
  const comment = /^(?:--.*\n)*/.exec(text)?.[0] ?? '';
  return [comment, text.slice(comment.length)];
}

type Definition = {
  readonly name: string;
  readonly signature: string;
  readonly create: string;
  readonly grant: string | null;
  /** Whether the current transaction wrote the function. */
  readonly written: boolean;
};

/** Reads the functions of the schema by name, without those of an extension. */
async function readDefinitions(
  client: pg.PoolClient,
): Promise<Map<string, Definition[]>> {
  // Each name outside the system catalog then has its schema.
  await client.query('set local search_path to pg_catalog');
  const { rows } = await client.query<Definition>(
    `select name, signature, written,
            rtrim(pg_get_functiondef(oid), E'\\n') || ';' as create,
            'GRANT EXECUTE ON FUNCTION ' || signature || ' TO ' || grantees || ';' as grant
       from (select p.oid, p.proname as name,
                    format('public.%I(%s)', p.proname, oidvectortypes(p.proargtypes)) as signature,
                    p.xmin::text::bigint >= pg_current_xact_id()::text::bigint as written,
                    (select string_agg(who, ', ' order by who)
                       from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))),
                            lateral (select case grantee when 0 then 'PUBLIC'
                                       else grantee::regrole::text end as who) named
                      where grantee <> p.proowner) as grantees
               from pg_proc p
              where p.pronamespace = 'public'::regnamespace
                and not exists (select from pg_depend d
                                 where d.objid = p.oid and d.deptype = 'e')) f
      order by name, signature`,
  );
  await client.query('set local search_path to public');
  return Map.groupBy(rows, ({ name }) => name);
}

const textOf = (functions: readonly Definition[] = []): string =>
  functions
    .map(
      ({ create, grant }) => `${create}\n${grant === null ? '' : `${grant}\n`}`,
    )
    .join('');

const drop = ({ signature }: Definition): string =>
  `DROP FUNCTION ${signature};`;
const revoke = ({ signature }: Definition): string =>
  `REVOKE ALL ON FUNCTION ${signature} FROM ${roles};`;

/** Applies one source file, and gives the statements that do the same. */
async function applySource(
  client: pg.PoolClient,
  name: string,
  text: string,
): Promise<string[]> {
  const read = async () => (await readDefinitions(client)).get(name) ?? [];
  const before = await read();
  let dropped: readonly Definition[] = [];
  await client.query('savepoint source');
  try {
    await client.query(text);
  } catch (error) {
    // PostgreSQL replaces no function that gets another result type.
    if (postgresFailure(error)?.code !== '42P13') throw error;
    await client.query('rollback to savepoint source');
    dropped = before;
    for (const old of dropped) await client.query(drop(old));
    await client.query(text);
  }
  const now = await read();
  const written = now.filter((entry) => entry.written);
  if (written.length === 0)
    throw new Error(`The source file of ${name} does not define it.`);
  for (const old of now) {
    if (old.written) continue;
    dropped = [...dropped, old];
    await client.query(drop(old));
  }
  // The second run gives the grants of the file and no others.
  for (const entry of written) await client.query(revoke(entry));
  await client.query(text);
  const same = new Set(before.map((entry) => textOf([entry])));
  const changed = (await read()).filter((entry) => !same.has(textOf([entry])));
  return [
    ...dropped.map(drop),
    ...changed.flatMap((entry) => [
      entry.create,
      revoke(entry),
      ...(entry.grant === null ? [] : [entry.grant]),
    ]),
  ];
}

/**
 * Compares the migrated functions with the sources. It gives the statements
 * that make them equal, and each changed source in the form of PostgreSQL. It
 * leaves the database as it was.
 */
export async function functionChanges(
  database: pg.Pool,
  sources: ReadonlyMap<string, Pick<Source, 'text'>>,
): Promise<{
  readonly statements: readonly string[];
  readonly sources: ReadonlyMap<string, string>;
}> {
  const client = await database.connect();
  try {
    await client.query('begin');
    const { rows } = await client.query<{ statement: string }>(
      `select 'set local role ' || relowner::regrole as statement
         from pg_class where oid = 'public.accounts'::regclass`,
    );
    for (const { statement } of rows) await client.query(statement);
    const current = await readDefinitions(client);
    const changed = [...sources].filter(
      ([name, { text }]) => split(text)[1] !== textOf(current.get(name)),
    );
    const statements: string[] = [];
    // A function can need another new one, so the refused files try again.
    let waiting = changed;
    while (waiting.length > 0) {
      const refused: typeof waiting = [];
      let refusal: unknown;
      for (const entry of waiting) {
        await client.query('savepoint change');
        try {
          statements.push(
            ...(await applySource(client, entry[0], entry[1].text)),
          );
        } catch (error) {
          await client.query('rollback to savepoint change');
          refused.push(entry);
          refusal = error;
        }
      }
      if (refused.length === waiting.length)
        throw new Error(
          `The source file of ${refused.map(([name]) => name).join(', ')} was refused.`,
          { cause: refusal },
        );
      waiting = refused;
    }
    for (const [name, removed] of current) {
      if (sources.has(name)) continue;
      statements.push(...removed.map(drop));
      for (const old of removed) await client.query(drop(old));
    }
    const result = await readDefinitions(client);
    for (const name of result.keys())
      if (!sources.has(name))
        throw new Error(`The function ${name} has no source file.`);
    return {
      statements,
      sources: new Map(
        changed.map(([name, { text }]) => [
          name,
          split(text)[0] + textOf(result.get(name)),
        ]),
      ),
    };
  } finally {
    await client.query('rollback');
    client.release();
  }
}

/** The numbers of the last migration and of the whole set. */
async function readJournal(): Promise<{ tag: string; count: number }> {
  const journal: unknown = JSON.parse(
    await readFile(`${migrationsFolder()}meta/_journal.json`, 'utf8'),
  );
  if (
    typeof journal === 'object' &&
    journal !== null &&
    'entries' in journal &&
    Array.isArray(journal.entries)
  ) {
    const last: unknown = journal.entries.at(-1);
    if (
      typeof last === 'object' &&
      last !== null &&
      'tag' in last &&
      typeof last.tag === 'string'
    )
      return { tag: last.tag, count: journal.entries.length };
  }
  throw new Error('The migration journal is invalid.');
}

function isOnMain(file: string): boolean {
  try {
    execFileSync('git', ['cat-file', '-e', `origin/main:./${file}`], {
      cwd: packageFolder,
      stdio: 'ignore',
    });
    return true;
  } catch {
    return false;
  }
}

async function main(name: string | undefined): Promise<void> {
  if (name !== undefined)
    execFileSync(
      'pnpm',
      ['exec', 'drizzle-kit', 'generate', '--custom', `--name=${name}`],
      { cwd: packageFolder, stdio: ['ignore', 'ignore', 'inherit'] },
    );
  const { tag, count } = await readJournal();
  if (isOnMain(`migrations/${tag}.sql`))
    throw new Error(
      `The migration ${tag} is on main. Run pnpm db:functions <migration name>.`,
    );
  const migration = `${migrationsFolder()}${tag}.sql`;
  const written =
    name === undefined ? await readFile(migration, 'utf8') : marker;
  const own = (written.split(marker)[0] ?? '').replace(
    /\s*(?:--> statement-breakpoint\s*)?$/,
    '',
  );
  await writeFile(migration, own);
  const sources = await readFunctionSources();
  const version = sources.get(versionFunction);
  if (version === undefined)
    throw new Error(`The function ${versionFunction} has no source file.`);
  sources.set(versionFunction, {
    ...version,
    text: version.text.replace(/SELECT \d+/, `SELECT ${String(count)}`),
  });
  await using database = await openTestDatabase();
  const changes = await functionChanges(database.admin, sources);
  for (const [changed, text] of changes.sources) {
    const source = sources.get(changed);
    if (source !== undefined) await writeFile(source.path, text);
  }
  await writeFile(
    migration,
    [own, marker + changes.statements.join(breakpoint)]
      .filter((part) => part !== '')
      .join(breakpoint) + '\n',
  );
  const migrate = await readFile(migrateFile, 'utf8');
  await writeFile(
    migrateFile,
    migrate.replace(/(requiredSchemaVersion = )\d+/, `$1${String(count)}`),
  );
  process.stdout.write(
    `Wrote migrations/${tag}.sql with ${String(changes.sources.size)} changed functions.\n`,
  );
}

if (import.meta.main) await main(process.argv[2]);
