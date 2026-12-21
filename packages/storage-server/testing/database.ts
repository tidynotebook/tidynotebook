/**
 * A migrated database that runs in the process of a test file.
 *
 * PGlite is PostgreSQL compiled to WebAssembly. A Unix socket of the same
 * process puts it behind the `pg` driver, so a test runs the store code
 * unchanged, with its pools, its transactions and its error mapping.
 *
 * PGlite has one session. The connections take turns: a connection keeps the
 * session until its transaction ends, and the session takes the role of the
 * connection that runs next. A test can therefore not show a wait for a lock.
 */
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer, type Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type pg from 'pg';
import { PGlite } from '@electric-sql/pglite';
import { btree_gin } from '@electric-sql/pglite/contrib/btree_gin';
import { unaccent } from '@electric-sql/pglite/contrib/unaccent';
import { createDocumentService } from '../src/document-service.ts';
import { authRole, runMigrations, runtimeRole } from '../src/migrate.ts';
import { notificationWorkerRole } from '../src/notification-worker-role.ts';
import { openPool } from '../src/pool.ts';

/** The superuser of PGlite. No connection of the store code takes it. */
const superuser = 'postgres';
/**
 * The owner of the schema. It is not a superuser, so the row access policies
 * also bind the functions that run as the owner.
 */
const owner = 'schema_owner';
const sslRequest = 80877103;

/** A frontend or backend message: one type byte, the length, and the body. */
function message(type: string, body: Buffer): Buffer {
  const head = Buffer.alloc(5);
  head.write(type);
  head.writeInt32BE(body.length + 4, 1);
  return Buffer.concat([head, body]);
}

const greeting = Buffer.concat([
  message('R', Buffer.alloc(4)),
  message('Z', Buffer.from('I')),
]);

/** Gives the one session of PGlite to one connection at a time. */
class Session {
  readonly #db: PGlite;
  #holder: symbol | undefined;
  #role = superuser;
  readonly #waiting: (() => void)[] = [];

  constructor(db: PGlite) {
    this.#db = db;
  }

  async run(connection: symbol, role: string, batch: Buffer): Promise<Buffer> {
    while (this.#holder !== undefined && this.#holder !== connection)
      await new Promise<void>((resolve) => this.#waiting.push(resolve));
    const entered = this.#holder === undefined;
    this.#holder = connection;
    if (entered && this.#role !== role) {
      await this.#db.exec(`reset all; set session authorization ${role}`);
      this.#role = role;
    }
    const answer = Buffer.from(await this.#db.execProtocolRaw(batch));
    // The last byte of an answer is the transaction state of the session.
    if (answer.at(-1) === 'I'.charCodeAt(0)) this.#release();
    return answer;
  }

  async leave(connection: symbol): Promise<void> {
    if (this.#holder !== connection) return;
    await this.#db.exec('rollback');
    this.#release();
  }

  #release(): void {
    this.#holder = undefined;
    for (const wake of this.#waiting.splice(0)) wake();
  }
}

function serve(session: Session, socket: Socket): void {
  const connection = Symbol();
  let role: string | undefined;
  let received = Buffer.alloc(0);
  let batchEnd = 0;
  let work = Promise.resolve();
  const fail = (error: unknown): void => {
    socket.destroy(error instanceof Error ? error : new Error(String(error)));
  };
  const startup = (): boolean => {
    if (received.length < 8) return false;
    const length = received.readInt32BE(0);
    if (received.length < length) return false;
    const body = received.subarray(8, length);
    const ssl = received.readInt32BE(4) === sslRequest;
    received = received.subarray(length);
    if (ssl) {
      socket.write('N');
      return true;
    }
    const fields = body.toString('utf8').split('\0');
    role = fields[fields.indexOf('user') + 1] ?? superuser;
    if (!/^[a-z_]+$/.test(role)) throw new Error('The role name is invalid.');
    socket.write(greeting);
    return true;
  };
  const read = (): void => {
    while (role === undefined) if (!startup()) return;
    const user = role;
    // A query message or a sync message ends the work that gets one answer.
    while (received.length >= batchEnd + 5) {
      const type = String.fromCharCode(received[batchEnd] ?? 0);
      const next = batchEnd + 1 + received.readInt32BE(batchEnd + 1);
      if (received.length < next) return;
      batchEnd = next;
      if (type === 'X') {
        socket.end();
        return;
      }
      if (type !== 'Q' && type !== 'S') continue;
      const batch = Buffer.from(received.subarray(0, batchEnd));
      received = received.subarray(batchEnd);
      batchEnd = 0;
      work = work
        .then(() => session.run(connection, user, batch))
        .then((answer) => {
          if (socket.writable) socket.write(answer);
        })
        .catch(fail);
    }
  };
  socket.on('data', (chunk: Buffer) => {
    received = Buffer.concat([received, chunk]);
    try {
      read();
    } catch (error) {
      fail(error);
    }
  });
  socket.on('error', () => undefined);
  socket.on('close', () => {
    void work.then(() => session.leave(connection));
  });
}

/** One migrated database. Close it with `await using` or in an `after` hook. */
export type TestDatabase = AsyncDisposable & {
  /** The database as a superuser, for seeds and for the catalog. */
  readonly admin: pg.Pool;
  /** The connection URL of the role that the application uses. */
  readonly appUrl: string;
  /** The connection URL of the role that Better Auth uses. */
  readonly authUrl: string;
  /** The connection URL of the role that sends the reminders. */
  readonly workerUrl: string;
};

/** Opens a new database and applies the migrations of this package. */
export async function openTestDatabase(): Promise<TestDatabase> {
  const directory = await mkdtemp(join(tmpdir(), 'tn-sql-'));
  const db = await PGlite.create({ extensions: { btree_gin, unaccent } });
  await db.exec(
    `create role ${owner} login createrole;
     alter database postgres owner to ${owner}`,
  );
  const session = new Session(db);
  const sockets = new Set<Socket>();
  const server = createServer((socket) => {
    sockets.add(socket);
    socket.once('close', () => sockets.delete(socket));
    serve(session, socket);
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(join(directory, '.s.PGSQL.5432'), resolve);
  });
  const url = (role: string): string =>
    `postgresql://${role}@/postgres?host=${encodeURIComponent(directory)}`;
  const admin = openPool({
    connectionString: url(superuser),
    max: 1,
    useQueryDeadlines: false,
  });
  const close = async (): Promise<void> => {
    await admin.end();
    for (const socket of sockets) socket.destroy();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await db.close();
    await rm(directory, { recursive: true, force: true });
  };
  try {
    await runMigrations({
      databaseUrl: url(owner),
      runtimePassword: randomUUID(),
      authPassword: randomUUID(),
      documents: createDocumentService(),
    });
  } catch (error) {
    await close();
    throw error;
  }
  return {
    admin,
    appUrl: url(runtimeRole),
    authUrl: url(authRole),
    workerUrl: url(notificationWorkerRole),
    [Symbol.asyncDispose]: close,
  };
}
