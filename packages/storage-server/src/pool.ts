/**
 * The one way this server opens a PostgreSQL connection pool.
 *
 * A bare `pg.Pool` fails in two ways, and both reach the process.
 *
 * - When PostgreSQL ends an idle connection, for example on a restart, a
 *   failover or an operator command, the pool drops that client and emits
 *   `error`. An emitter with no `error` listener throws, so the whole server
 *   stopped on an event that the next query recovers from by itself.
 *   A checked-out client can also emit an error when its connection closes.
 * - `end()` resolves as soon as it asks each client to close, before any
 *   socket has closed. A caller that then removed the database ended those
 *   sessions itself, and each client still closing raised that error.
 *
 * `openPool` answers both. The pool keeps a listener for the error of an idle
 * client, and its `end()` resolves only when every client it opened has
 * closed. Every pool of this server comes from here, so no pool can forget
 * either rule.
 */
import pg from 'pg';

const connectionFailures = new WeakSet<Error>();
const queryFailures = new WeakSet<Error>();
const disconnectedClients = new WeakSet<pg.ClientBase>();
const checkoutTimeouts = new WeakMap<pg.ClientBase, number>();

export const defaultQueryTimeoutMs = 1000;
const queryDeadline = Symbol('queryDeadline');

export async function withDefaultQueryTimeout<T>(
  client: pg.PoolClient,
  timeoutMs: number,
  run: () => Promise<T>,
): Promise<T> {
  const previous = checkoutTimeouts.get(client);
  checkoutTimeouts.set(client, timeoutMs);
  try {
    return await run();
  } finally {
    if (previous === undefined) checkoutTimeouts.delete(client);
    else checkoutTimeouts.set(client, previous);
  }
}

export function boundedQuery(
  text: string,
  timeoutMs: number,
  values: unknown[] = [],
) {
  return { text, values, [queryDeadline]: timeoutMs };
}

class DeadlineClient extends pg.Client {
  readonly #configuredTimeoutMs: number | undefined;

  constructor(config: pg.ClientConfig = {}) {
    const { connectionString, query_timeout, ...options } = config;
    const url =
      connectionString === undefined ? null : URL.parse(connectionString);
    const urlTimeout = Number(url?.searchParams.get('query_timeout'));
    const hasUrlTimeout = url?.searchParams.has('query_timeout') === true;
    if (hasUrlTimeout) url.searchParams.delete('query_timeout');
    super({
      ...options,
      connectionString: hasUrlTimeout ? url.href : connectionString,
    });
    this.#configuredTimeoutMs =
      Number.isFinite(urlTimeout) && urlTimeout > 0
        ? urlTimeout
        : query_timeout || undefined;
  }

  override query = new Proxy(super.query.bind(this), {
    apply: (_query, _client, args: unknown[]): unknown => {
      const input = args[0];
      if (input !== null && typeof input === 'object' && 'submit' in input)
        return Reflect.apply(super.query.bind(this), undefined, args);
      const timeoutMs =
        input !== null &&
        typeof input === 'object' &&
        queryDeadline in input &&
        typeof input[queryDeadline] === 'number'
          ? input[queryDeadline]
          : (this.#configuredTimeoutMs ??
            checkoutTimeouts.get(this) ??
            defaultQueryTimeoutMs);
      const callback = args.at(-1);
      if (typeof callback === 'function') {
        this.#queryBeforeDeadline(
          args.slice(0, -1),
          timeoutMs,
          (error, result) => {
            Reflect.apply(callback, undefined, [error, result]);
          },
        );
        return;
      }
      return new Promise((resolve, reject) => {
        this.#queryBeforeDeadline(args, timeoutMs, (error, result) => {
          if (error) reject(error);
          else resolve(result);
        });
      });
    },
  });

  #queryBeforeDeadline(
    args: unknown[],
    timeoutMs: number,
    done: (error: unknown, result?: unknown) => void,
  ): void {
    let expired = false;
    const timer = setTimeout(() => {
      expired = true;
      const error = new Error(
        'The database query did not finish before its deadline.',
      );
      queryFailures.add(error);
      connectionFailures.add(error);
      disconnectedClients.add(this);
      // A server or network fault can leave the connection waiting for a reply.
      // Closing an active client stops the wait and prevents its reuse.
      void this.end().catch(() => undefined);
      done(error);
    }, timeoutMs).unref();
    try {
      Reflect.apply(super.query.bind(this), undefined, [
        ...args,
        (error: unknown, result: unknown) => {
          clearTimeout(timer);
          if (expired) return;
          this.#recordQueryFailure(error);
          done(error, result);
        },
      ]);
    } catch (error) {
      clearTimeout(timer);
      this.#recordQueryFailure(error);
      throw error;
    }
  }

  #recordQueryFailure(error: unknown): void {
    if (!(error instanceof Error)) return;
    queryFailures.add(error);
    if (disconnectedClients.has(this)) connectionFailures.add(error);
  }
}

function hasMarkedFailure(value: unknown, failures: WeakSet<Error>): boolean {
  let current = value;
  for (let depth = 0; depth < 5 && current instanceof Error; depth += 1) {
    if (failures.has(current)) return true;
    current = current.cause;
  }
  return false;
}

export function isPoolConnectionFailure(value: unknown): boolean {
  return hasMarkedFailure(value, connectionFailures);
}

export function isPoolQueryFailure(value: unknown): boolean {
  return hasMarkedFailure(value, queryFailures);
}

type ConnectCallback = Parameters<pg.Pool['connect']>[0];

/**
 * A pool whose `end()` waits for the close of every client.
 *
 * A client joins the open set when it connects and leaves it when its
 * connection ends, so a client that never connected is never waited for.
 */
class ClosingPool extends pg.Pool {
  readonly #open = new Set<pg.PoolClient>();

  constructor(config: pg.PoolConfig) {
    super({
      keepAlive: true,
      keepAliveInitialDelayMillis: 5000,
      ...config,
      Client: DeadlineClient,
    });
    // The pool has already dropped the client, and the next checkout opens a
    // new one. A query that needs the database reports its own failure, so
    // nothing is lost here.
    this.on('error', () => {});
    this.on('connect', (client) => {
      this.#open.add(client);
      // The driver emits terminal socket failures without requiring a SQLSTATE.
      client.on('error', (error: Error) => {
        connectionFailures.add(error);
        disconnectedClients.add(client);
      });
      client.once('end', () => {
        disconnectedClients.add(client);
        this.#open.delete(client);
      });
    });
  }

  override connect(): Promise<pg.PoolClient>;
  override connect(callback: ConnectCallback): void;
  override connect(callback?: ConnectCallback): Promise<pg.PoolClient> | void {
    if (callback === undefined)
      return super.connect().catch((error: unknown) => {
        if (error instanceof Error) connectionFailures.add(error);
        throw error;
      });
    super.connect((error, client, release) => {
      if (error instanceof Error) connectionFailures.add(error);
      callback(error, client, release);
    });
  }

  /** Waits until every client of this pool has closed its connection. */
  async #closed(): Promise<void> {
    await Promise.all(
      [...this.#open].map(
        (client) =>
          new Promise<void>((resolve) => {
            if (!this.#open.has(client)) resolve();
            else client.once('end', () => resolve());
          }),
      ),
    );
  }

  override end(): Promise<void>;
  override end(callback: () => void): void;
  override end(callback?: () => void): Promise<void> | void {
    const ended = super.end().then(() => this.#closed());
    if (callback === undefined) return ended;
    void ended.then(callback, callback);
  }
}

/**
 * The size of each pool of one server process.
 *
 * A pool that a caller opens with no size of its own takes its size here, so
 * the whole connection budget of a process is one sum. The load tool of the
 * sync notices holds that sum as its bound (issue 191).
 */
export const poolSizes = {
  identity: 10,
  content: 10,
  readiness: 1,
  attachments: 10,
  coordination: 4,
  auth: 5,
  listener: 1,
  notifications: 1,
} as const;

/** The most connections that one server process opens. */
export const processConnectionLimit = Object.values(poolSizes).reduce(
  (sum, size) => sum + size,
  0,
);

/** Opens one connection pool with the two rules of this module. */
export function openPool(config: pg.PoolConfig): pg.Pool {
  return new ClosingPool(config);
}
