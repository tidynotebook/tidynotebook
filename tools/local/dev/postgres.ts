/** The shared PostgreSQL server and the database of each worktree on it. */
import { execFileSync } from 'node:child_process';
import { createServer } from 'node:net';
import { basename } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { developmentPasswords } from '@tidynotebook/storage-server';
import pg from 'pg';
import {
  addressOf,
  assertOwnDatabase,
  databaseOf,
  databasePrefix,
  databasesOfRemoved,
  DevError,
  isRemoved,
  lockOf,
  readRegistration,
  type Command,
  type DevDatabase,
  type Registration,
} from './worktree.ts';

const migrationRole = 'notesapp_migrate';
const requiredMajor = 18;

// Advisory locks of the `postgres` database. The first number is the purpose.
const runningLock = 1_952_740_470;
const setupLock = 1_952_740_471;

type Server = { readonly host: string; readonly port: number };

/** The server that the standard variables name. */
export function serverOf(
  environment: Readonly<Record<string, string | undefined>>,
): Server {
  const named = environment['PGHOST'] || '127.0.0.1';
  // A folder is the Unix socket of this computer. The roles sign in with a
  // password, and Debian accepts a password on the TCP address only.
  const host = named.startsWith('/') ? '127.0.0.1' : named;
  if (!['127.0.0.1', '::1', 'localhost'].includes(host))
    throw new DevError(
      `PGHOST is ${named}. "pnpm dev" uses a PostgreSQL server on this computer only, because its passwords are public.`,
    );
  return { host, port: Number(environment['PGPORT'] || 5432) };
}

/** The command that makes the role. A superuser runs it one time. */
function roleCommand(port: number): string {
  const file = fileURLToPath(new URL('role.sql', import.meta.url));
  // The shell of the user reads the file, because the `postgres` user cannot
  // always read a home folder.
  return `${process.platform === 'linux' ? 'sudo -u postgres ' : ''}psql -p ${String(port)} -d postgres < '${file}'`;
}

export function databaseUrl(
  server: Server,
  user: string,
  password: string,
  database: string,
): string {
  const host = server.host === '::1' ? '[::1]' : server.host;
  return `postgres://${user}:${password}@${host}:${String(server.port)}/${database}`;
}

export function migrationUrl(server: Server, database: string): string {
  return databaseUrl(
    server,
    migrationRole,
    developmentPasswords.migration,
    database,
  );
}

function codeOf(error: unknown): string | null {
  if (error instanceof AggregateError) return codeOf(error.errors[0]);
  return error instanceof Error &&
    'code' in error &&
    typeof error.code === 'string'
    ? error.code
    : null;
}

/** Signs in to the server, or states what is missing. */
export async function connect(
  server: Server,
  command: Command,
): Promise<pg.Client> {
  const client = new pg.Client({
    connectionString: migrationUrl(server, 'postgres'),
    application_name: `tidynotebook-${command} ${String(process.pid)}`,
    connectionTimeoutMillis: 5_000,
  });
  const place = `${server.host}:${String(server.port)}`;
  try {
    await client.connect();
  } catch (error) {
    const code = codeOf(error);
    // PostgreSQL gives one answer for a wrong password and for no role.
    if (code === '28P01' || code === '28000')
      throw new DevError(
        `The PostgreSQL server on ${place} does not have the development role of Tidy Notebook.\nRun this command one time on this computer, then run "pnpm dev" again:\n\n  ${roleCommand(server.port)}\n`,
      );
    if (code === '53300')
      throw new DevError(
        `The PostgreSQL server on ${place} has no free connection. Stop the application of another worktree with "pnpm dev stop", or raise max_connections.`,
      );
    if (code === 'ECONNREFUSED' || code === null)
      throw new DevError(
        `No PostgreSQL server answers on ${place}.\nInstall PostgreSQL ${String(requiredMajor)} as a system package and start it. If it uses another port, set PGPORT.`,
      );
    throw error;
  }
  const { rows } = await client.query<{ version: string }>(
    "select current_setting('server_version') as version",
  );
  const version = rows[0]?.version ?? '';
  if (Number.parseInt(version) !== requiredMajor) {
    await client.end();
    throw new DevError(
      `The PostgreSQL server on ${place} is version ${version}. Tidy Notebook needs version ${String(requiredMajor)}. If that version uses another port, set PGPORT.`,
    );
  }
  return client;
}

/** Takes the lock of the one running copy. It ends with the connection. */
export async function takeRunningLock(
  client: pg.Client,
  worktree: string,
): Promise<boolean> {
  const { rows } = await client.query<{ taken: boolean }>(
    'select pg_try_advisory_lock($1, $2) as taken',
    [runningLock, lockOf(worktree)],
  );
  return rows[0]?.taken === true;
}

type RunningCopy = { readonly command: Command; readonly process: number };

/** The copy that holds the lock of a worktree, or `null`. */
export async function runningCopy(
  client: pg.Client,
  worktree: string,
): Promise<RunningCopy | null> {
  const { rows } = await client.query<{ name: string }>(
    `select a.application_name as name
     from pg_locks l join pg_stat_activity a on a.pid = l.pid
     where l.locktype = 'advisory' and l.granted and l.objsubid = 2
       and l.classid = $1::oid and l.objid = $2::oid`,
    [runningLock, lockOf(worktree)],
  );
  const [, command, id] =
    /^tidynotebook-(dev|preview) (\d+)$/.exec(rows[0]?.name ?? '') ?? [];
  return command === undefined
    ? null
    : {
        command: command === 'preview' ? 'preview' : 'dev',
        process: Number(id),
      };
}

/** Stops the copy of a worktree. Gives `null` when none runs. */
export async function stopCopy(
  client: pg.Client,
  worktree: string,
): Promise<Command | null> {
  const running = await runningCopy(client, worktree);
  if (running === null) return null;
  process.kill(running.process, 'SIGTERM');
  for (let attempt = 0; attempt < 100; attempt += 1) {
    if ((await runningCopy(client, worktree)) === null) return running.command;
    await delay(100);
  }
  throw new DevError(
    `The process ${String(running.process)} did not stop in 10 seconds.`,
  );
}

/** Runs one change of the databases at a time on the whole server. */
export async function withSetupLock<T>(
  client: pg.Client,
  run: () => Promise<T>,
): Promise<T> {
  await client.query('select pg_advisory_lock($1, 0)', [setupLock]);
  try {
    return await run();
  } finally {
    await client.query('select pg_advisory_unlock($1, 0)', [setupLock]);
  }
}

/** Every development database of the server. */
async function databases(client: pg.Client): Promise<DevDatabase[]> {
  const { rows } = await client.query<{ name: string; note: string | null }>(
    `select datname as name, shobj_description(oid, 'pg_database') as note
     from pg_database
     where starts_with(datname, $1) and pg_get_userbyid(datdba) = current_user`,
    [databasePrefix],
  );
  return rows.map((row) => ({
    name: row.name,
    comment: row.note,
    registration: readRegistration(row.note),
  }));
}

/** The address that the database of this worktree records, or `null`. */
export async function registrationOf(
  client: pg.Client,
  worktree: string,
): Promise<Registration | null> {
  const found = (await databases(client)).find(
    (one) => one.name === databaseOf(worktree),
  );
  return found?.registration ?? null;
}

function isFree(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const probe = createServer();
    probe.once('error', () => resolve(false));
    probe.listen(port, '127.0.0.1', () => probe.close(() => resolve(true)));
  });
}

/** The branch of a worktree, or the name of its folder when it has none. */
function nameOf(worktree: string): string {
  try {
    return execFileSync('git', ['symbolic-ref', '--short', '--quiet', 'HEAD'], {
      cwd: worktree,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
  } catch {
    return basename(worktree);
  }
}

/**
 * Whether a database is one that a first start made and did not record.
 *
 * PostgreSQL has no one step that makes a database and its comment, so a start
 * that ends between the two leaves an empty database with no comment.
 */
async function isUnfinished(
  server: Server,
  database: DevDatabase,
): Promise<boolean> {
  if (database.comment !== null) return false;
  const client = new pg.Client({
    connectionString: migrationUrl(server, database.name),
  });
  await client.connect();
  try {
    const { rows } = await client.query(
      `select from pg_class c join pg_namespace n on n.oid = c.relnamespace
       where n.nspname !~ '^pg_' and n.nspname <> 'information_schema'
       limit 1`,
    );
    return rows.length === 0;
  } finally {
    await client.end();
  }
}

/** Makes the database of a worktree when it has none, and gives its address. */
export async function claimDatabase(
  client: pg.Client,
  server: Server,
  worktree: string,
): Promise<Registration> {
  const name = databaseOf(worktree);
  const all = await databases(client);
  const existing = all.find((one) => one.name === name);
  if (existing !== undefined && !(await isUnfinished(server, existing)))
    assertOwnDatabase(worktree, existing);
  const registration = await addressOf(
    worktree,
    nameOf(worktree),
    all.flatMap((one) => one.registration ?? []),
    isFree,
  );
  const quoted = pg.escapeIdentifier(name);
  if (existing === undefined) await client.query(`create database ${quoted}`);
  await client.query(
    `comment on database ${quoted} is ${pg.escapeLiteral(JSON.stringify(registration))}`,
  );
  return registration;
}

async function drop(client: pg.Client, name: string): Promise<void> {
  await client.query(`drop database ${pg.escapeIdentifier(name)} with (force)`);
}

/** Drops the databases of the worktrees that do not exist any more. */
export async function dropDatabasesOfRemoved(client: pg.Client): Promise<void> {
  for (const { name, worktree } of databasesOfRemoved(
    await databases(client),
    isRemoved,
  )) {
    // Its application can still run, with no files to serve.
    await stopCopy(client, worktree);
    await drop(client, name);
    process.stdout.write(
      `Dropped the database ${name}, because its worktree ${worktree} does not exist.\n`,
    );
  }
}

/** Drops the database of this worktree. Gives its name, or `null` for none. */
export async function dropDatabase(
  client: pg.Client,
  worktree: string,
): Promise<string | null> {
  const name = databaseOf(worktree);
  const existing = (await databases(client)).find((one) => one.name === name);
  if (existing === undefined) return null;
  assertOwnDatabase(worktree, existing);
  await drop(client, name);
  return name;
}
