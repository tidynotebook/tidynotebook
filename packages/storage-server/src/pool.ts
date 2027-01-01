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
import { addAbortListener } from 'node:events';
import { AsyncLocalStorage } from 'node:async_hooks';
import type { OperationalError } from '@tidynotebook/core';
import pg from 'pg';
import { parseIntoClientConfig } from 'pg-connection-string';
import {
  clientQueryDeadline,
  databaseWorkloads,
  localTimeoutStatement,
  queryTimeoutMarginMs,
  readDatabaseTimeouts,
  writeDatabaseTimeouts,
  type DatabaseWorkload,
  type ServerQueryLimits,
} from './database-workloads.ts';
import {
  checkoutOutcome,
  endsWithCommit,
  isWriteStatement,
  poolObserver,
  queryFaultKind,
  queryVerb,
  recordCheckout,
  trackPool,
  untrackPool,
  type CheckoutOutcome,
  type PoolName,
  type QueryFaultKind,
} from './pool-observer.ts';

const queryDeadlineMessage =
  'The database query did not finish before its deadline.';
const connectionFailures = new WeakSet<Error>();
const checkoutFailures = new WeakSet<Error>();
const startupFailures = new WeakSet<Error>();
const queryFailures = new WeakSet<Error>();
const disconnectedClients = new WeakSet<pg.ClientBase>();

const defaultQueryTimeoutMs = clientQueryDeadline(
  0,
  databaseWorkloads.standard,
);
const maxTimerMs = 2_147_483_647;
const checkoutLimits = new WeakMap<pg.ClientBase, ServerQueryLimits>();
const transactionLimits = new WeakMap<pg.ClientBase, ServerQueryLimits>();
const sessionLimits = new WeakMap<
  pg.ClientBase,
  ServerQueryLimits & {
    readonly defaultStatement?: boolean;
    readonly defaultLock?: boolean;
  }
>();
const fallbackStatementLimits = new WeakMap<pg.ClientBase, number>();

type DeadlineClientConfig = pg.ClientConfig & {
  readonly usePoolTimeouts?: boolean;
  readonly useQueryDeadlines?: boolean;
  readonly poolName?: PoolName;
};

// pg-pool awaits this hook before it checks out the client.
type DatabasePoolConfig = Omit<pg.PoolConfig, 'onConnect'> &
  Pick<
    DeadlineClientConfig,
    'usePoolTimeouts' | 'useQueryDeadlines' | 'poolName'
  > & {
    readonly onConnect?: (client: pg.ClientBase) => void | Promise<void>;
  };

/** The limits that `workload` changes from the limits `current`. */
function workloadLimits(
  client: pg.PoolClient,
  workload: DatabaseWorkload,
  current: ServerQueryLimits,
): ServerQueryLimits | undefined {
  const session = sessionLimits.get(client);
  const limits = databaseWorkloads[workload];
  if (!('fallbackOnly' in limits)) return limits;
  const currentStatement = current.statementTimeoutMs ?? 0;
  const statementTimeoutMs = session?.defaultStatement
    ? Math.max(currentStatement, limits.statementTimeoutMs)
    : currentStatement;
  const lockTimeoutMs =
    session?.defaultLock && statementTimeoutMs > 1
      ? Math.min(limits.lockTimeoutMs, statementTimeoutMs - 1)
      : current.lockTimeoutMs;
  if (
    statementTimeoutMs === currentStatement &&
    lockTimeoutMs === current.lockTimeoutMs
  )
    return undefined;
  return {
    ...(statementTimeoutMs === currentStatement ? {} : { statementTimeoutMs }),
    ...(lockTimeoutMs === undefined || lockTimeoutMs === current.lockTimeoutMs
      ? {}
      : { lockTimeoutMs }),
  };
}

export async function setQueryWorkload(
  client: pg.PoolClient,
  workload: DatabaseWorkload,
  local = true,
): Promise<ServerQueryLimits | undefined> {
  const previous = {
    ...sessionLimits.get(client),
    ...checkoutLimits.get(client),
    ...(local ? transactionLimits.get(client) : undefined),
  };
  const limits = workloadLimits(client, workload, previous);
  if (limits === undefined) return undefined;
  await applyQueryLimits(client, limits, local);
  return previous;
}

export async function withWorkspaceLockAllowance<T>(
  client: pg.PoolClient,
  run: () => Promise<T>,
): Promise<T> {
  const previous = await setQueryWorkload(client, 'workspaceLock');
  const result = await run();
  await restoreQueryWorkload(client, previous, true);
  return result;
}

export async function restoreQueryWorkload(
  client: pg.PoolClient,
  previous: ServerQueryLimits | undefined,
  local: boolean,
): Promise<void> {
  if (previous !== undefined) await applyQueryLimits(client, previous, local);
}

export async function setQueryDeadline(
  client: pg.PoolClient,
  expiresAt: number,
): Promise<void> {
  const remaining = Math.ceil(expiresAt - performance.now());
  if (remaining <= 0) throw new Error('The database query deadline passed.');
  await applyQueryLimits(
    client,
    {
      lockTimeoutMs: Math.max(1, remaining - 1),
      statementTimeoutMs: remaining,
    },
    true,
  );
}

async function applyQueryLimits(
  client: pg.PoolClient,
  limits: ServerQueryLimits,
  local: boolean,
): Promise<void> {
  await writeDatabaseTimeouts(client, limits, local);
  const scopedLimits = local ? transactionLimits : checkoutLimits;
  scopedLimits.set(client, { ...scopedLimits.get(client), ...limits });
}

/**
 * PostgreSQL does not cancel a COMMIT that waits for the WAL flush, and a
 * write outside a transaction commits inside its own statement. A slow disk
 * makes the client deadline end such a write that the server finishes, so a
 * COMMIT and a write get this longer client deadline. Reads keep the short
 * one, and the server timeouts stay the same.
 */
export const writeDeadlineMs = 5_000;
/** A successful write or COMMIT that takes longer than this is reported as slow. */
export const slowWriteMs = 1_000;

/**
 * The client deadline of one query input, from the deadline of its statements.
 *
 * A query with a deadline cleanup keeps the short deadline. The COMMIT that
 * persists a held cursor runs the cursor query with no statement_timeout, so
 * the client deadline and its cleanup are the only stop of that work.
 */
export function queryDeadlineMs(
  statementsMs: number,
  input: unknown,
  hasCleanup: boolean,
): number {
  if (statementsMs === 0 || hasCleanup || !writesOrCommits(input))
    return statementsMs;
  return Math.max(statementsMs, writeDeadlineMs);
}

function writesOrCommits(input: unknown): boolean {
  return endsWithCommit(input) || isWriteStatement(input);
}

/**
 * The transaction limits that apply to each statement of one batch, or
 * `undefined` for the limits that the open transaction has.
 */
const batchLimits = new WeakMap<
  object,
  readonly (ServerQueryLimits | undefined)[]
>();
type DeadlineCleanup = (disconnect: () => Promise<void>) => Promise<void>;
const deadlineCleanups = new WeakMap<object, DeadlineCleanup>();

/**
 * Sends a trusted SQL batch in one round trip, with one budget per statement.
 * PostgreSQL takes no parameters here and applies `statement_timeout` to each
 * statement by itself. The first failure ends the batch.
 */
export async function queryBatch(
  client: pg.PoolClient,
  statements: readonly string[],
): Promise<readonly pg.QueryResult[]> {
  return sendBatch(
    client,
    statements,
    statements.map(() => undefined),
  );
}

async function sendBatch(
  client: pg.PoolClient,
  statements: readonly string[],
  limits: readonly (ServerQueryLimits | undefined)[],
): Promise<readonly pg.QueryResult[]> {
  const query = { text: statements.join('; ') };
  batchLimits.set(query, limits);
  const answer: pg.QueryResult | pg.QueryResult[] = await client.query(query);
  return Array.isArray(answer) ? answer : [answer];
}

/** One part of the message that opens a transaction. */
export type OpeningPart =
  | string
  /** Sets the limits of a workload for the rest of the transaction. */
  | { readonly workload: DatabaseWorkload }
  /** Runs one statement with the allowance of a wait for a workspace lock. */
  | { readonly workspaceLock: string };

/**
 * Opens a transaction in one round trip, and answers the results in order.
 *
 * The parts run one after the other as they do in separate messages, so a
 * statement after a lock still reads a snapshot that starts after the lock.
 * The text holds no parameter: a caller writes each identifier with
 * `uuidLiteral`, which refuses any other shape.
 */
export function openTransaction(
  client: pg.PoolClient,
  begin: string,
  parts: readonly OpeningPart[],
): Promise<readonly pg.QueryResult[]> {
  return sendParts(client, [begin], parts, {});
}

/** Sends the same parts in one round trip inside an open transaction. */
export function queryParts(
  client: pg.PoolClient,
  parts: readonly OpeningPart[],
): Promise<readonly pg.QueryResult[]> {
  return sendParts(client, [], parts, transactionLimits.get(client) ?? {});
}

async function sendParts(
  client: pg.PoolClient,
  first: readonly string[],
  parts: readonly OpeningPart[],
  start: ServerQueryLimits,
): Promise<readonly pg.QueryResult[]> {
  const statements = [...first];
  let local = start;
  const limits = first.map(() => local);
  const outer = { ...sessionLimits.get(client), ...checkoutLimits.get(client) };
  const add = (text: string): void => {
    statements.push(text);
    limits.push(local);
  };
  const change = (next: ServerQueryLimits): void => {
    add(localTimeoutStatement(next));
    local = { ...local, ...next };
  };
  for (const part of parts) {
    if (typeof part === 'string') {
      add(part);
      continue;
    }
    const before = { ...outer, ...local };
    const next = workloadLimits(
      client,
      'workload' in part ? part.workload : 'workspaceLock',
      before,
    );
    if (next !== undefined) change(next);
    if ('workspaceLock' in part) {
      add(part.workspaceLock);
      if (next !== undefined) change(before);
    }
  }
  const results = await sendBatch(client, statements, limits);
  transactionLimits.set(client, local);
  return results;
}

/** A value that holds only until its connection runs another statement. */
export type OpeningValue<T> = {
  /** The value, or `undefined` after a statement or after the first call. */
  take(): T | undefined;
};

const discards = new WeakMap<pg.PoolClient, () => void>();

/**
 * Keeps a value that the last statement of `client` read. The next statement
 * of any kind discards it, so a write, a wait for a lock or another read
 * always makes the caller read the value again.
 */
export function untilNextStatement<T>(
  client: pg.PoolClient,
  value: T,
): OpeningValue<T> {
  let held: T | undefined = value;
  const discard = (): void => {
    held = undefined;
  };
  // A pooled connection serves many transactions, so it gets one wrapper.
  if (!discards.has(client))
    client.query = new Proxy(client.query.bind(client), {
      apply: (send, _client, args: unknown[]): unknown => {
        discards.get(client)?.();
        return Reflect.apply(send, undefined, args);
      },
    });
  discards.set(client, discard);
  return {
    take() {
      const taken = held;
      discard();
      return taken;
    },
  };
}

export function queryWithDeadlineCleanup(
  client: pg.PoolClient,
  text: string,
  cleanup: DeadlineCleanup,
): Promise<unknown> {
  const query = { text };
  deadlineCleanups.set(query, cleanup);
  return client.query(query);
}

function startQueryTimer(timeoutMs: number, expire: () => void): () => void {
  const deadline = performance.now() + timeoutMs;
  let timer: NodeJS.Timeout;
  const check = () => {
    const remaining = Math.ceil(deadline - performance.now());
    if (remaining <= 0) expire();
    else timer = setTimeout(check, Math.min(remaining, maxTimerMs)).unref();
  };
  timer = setTimeout(check, Math.min(timeoutMs, maxTimerMs)).unref();
  return () => clearTimeout(timer);
}

async function readSessionLimits(client: pg.ClientBase): Promise<void> {
  // PostgreSQL resolves precedence for startup options, roles and databases.
  const { statementTimeoutMs: stated, lockTimeoutMs: statedLock } =
    await readDatabaseTimeouts(client);
  const statementTimeoutMs =
    stated ||
    (fallbackStatementLimits.get(client) ??
      defaultQueryTimeoutMs - queryTimeoutMarginMs);
  const lockTimeoutMs =
    statedLock ||
    Math.min(
      databaseWorkloads.standard.lockTimeoutMs,
      Math.max(statementTimeoutMs - 1, 1),
    );
  if (stated === 0 || statedLock === 0)
    await writeDatabaseTimeouts(
      client,
      {
        ...(stated === 0 ? { statementTimeoutMs } : {}),
        ...(statedLock === 0 ? { lockTimeoutMs } : {}),
      },
      false,
    );
  sessionLimits.set(client, {
    statementTimeoutMs,
    defaultStatement: stated === 0,
    lockTimeoutMs,
    defaultLock: statedLock === 0,
  });
}

class DeadlineClient extends pg.Client {
  readonly #configuredTimeoutMs: number | undefined;
  readonly #useQueryDeadlines: boolean;
  readonly #poolName: PoolName;

  constructor(config: DeadlineClientConfig = {}) {
    const {
      connectionString,
      usePoolTimeouts,
      useQueryDeadlines,
      poolName,
      ...options
    } = config;
    const parsed = connectionString
      ? parseIntoClientConfig(connectionString)
      : {};
    const { query_timeout, ...clientOptions } = {
      ...options,
      ...parsed,
      ...(usePoolTimeouts === true
        ? {
            query_timeout: options.query_timeout,
            statement_timeout: options.statement_timeout,
            lock_timeout: options.lock_timeout,
          }
        : {}),
    };
    super(clientOptions);
    this.#poolName = poolName ?? 'other';
    this.#useQueryDeadlines = useQueryDeadlines !== false;
    const configuredTimeout = Number(query_timeout);
    this.#configuredTimeoutMs =
      Number.isFinite(configuredTimeout) && configuredTimeout > 0
        ? configuredTimeout
        : undefined;
    fallbackStatementLimits.set(
      this,
      Math.min(
        maxTimerMs,
        Math.max(
          1,
          Math.floor(this.#configuredTimeoutMs ?? defaultQueryTimeoutMs) -
            queryTimeoutMarginMs,
        ),
      ),
    );
  }

  override connect(): Promise<pg.Client>;
  override connect(callback: ClientConnectCallback): void;
  override connect(
    callback?: ClientConnectCallback,
  ): Promise<pg.Client> | void {
    if (callback === undefined)
      return super.connect().catch((error: unknown) => {
        if (error instanceof Error) startupFailures.add(error);
        throw error;
      });
    super.connect((error: Error | null) => {
      if (error !== null) {
        startupFailures.add(error);
        Reflect.apply(callback, undefined, [error]);
      } else {
        Reflect.apply(callback, undefined, [null, this]);
      }
    });
  }

  override query = new Proxy(super.query.bind(this), {
    apply: (_query, _client, args: unknown[]): unknown => {
      const input = args[0];
      if (input !== null && typeof input === 'object' && 'submit' in input)
        return Reflect.apply(super.query.bind(this), undefined, args);
      if (this.getTransactionStatus() === 'I') transactionLimits.delete(this);
      const batch =
        input !== null && typeof input === 'object'
          ? batchLimits.get(input)
          : undefined;
      const cleanup =
        input !== null && typeof input === 'object'
          ? deadlineCleanups.get(input)
          : undefined;
      const timeoutMs = this.#useQueryDeadlines
        ? queryDeadlineMs(
            (batch ?? [undefined]).reduce(
              (total: number, limits) =>
                total +
                clientQueryDeadline(
                  this.#configuredTimeoutMs ?? defaultQueryTimeoutMs,
                  {
                    ...sessionLimits.get(this),
                    ...checkoutLimits.get(this),
                    ...(limits ?? transactionLimits.get(this)),
                  },
                ),
              0,
            ),
            input,
            cleanup !== undefined,
          )
        : 0;
      const callback = args.at(-1);
      if (typeof callback === 'function') {
        this.#queryBeforeDeadline(
          args.slice(0, -1),
          timeoutMs,
          (error, result) => {
            Reflect.apply(callback, undefined, [error, result]);
          },
          cleanup,
        );
        return;
      }
      return new Promise((resolve, reject) => {
        this.#queryBeforeDeadline(
          args,
          timeoutMs,
          (error, result) => {
            if (error) reject(error);
            else resolve(result);
          },
          cleanup,
        );
      });
    },
  });

  #queryBeforeDeadline(
    args: unknown[],
    timeoutMs: number,
    done: (error: unknown, result?: unknown) => void,
    cleanup: DeadlineCleanup | undefined,
  ): void {
    let expired = false;
    // The driver answers on the socket of the connection, so its callback
    // runs in the context of the request that opened the connection. The
    // report runs in the context of the request that sent this query.
    const inCaller = AsyncLocalStorage.snapshot();
    const observer = poolObserver();
    const commit = endsWithCommit(args[0]);
    const write = commit || isWriteStatement(args[0]);
    const verb = commit ? 'commit' : queryVerb(args[0]);
    const startedAt = performance.now();
    const started = observer.queryStart(this.#poolName, verb);
    const ended = (fault: QueryFaultKind | null): void => {
      const durationMs = performance.now() - startedAt;
      inCaller(() => {
        started(fault);
        if (fault === null && write && durationMs > slowWriteMs)
          observer.slowWrite?.(this.#poolName, verb, durationMs);
      });
    };
    const cancel =
      timeoutMs === 0
        ? undefined
        : startQueryTimer(timeoutMs, () => {
            expired = true;
            const error = new Error(queryDeadlineMessage);
            connectionFailures.add(error);
            disconnectedClients.add(this);
            this.#recordQueryFailure(error);
            ended('client_deadline');
            if (cleanup !== undefined) {
              void cleanup(() => this.end()).then(
                () => done(error),
                (failure: unknown) => {
                  void this.end().catch(() => undefined);
                  done(failure);
                },
              );
              return;
            }
            // A server or network fault can leave the connection waiting for a reply.
            // Closing an active client stops the wait and prevents its reuse.
            void this.end().catch(() => undefined);
            done(error);
          });
    try {
      Reflect.apply(super.query.bind(this), undefined, [
        ...args,
        (error: unknown, result: unknown) => {
          cancel?.();
          if (expired) return;
          this.#recordQueryFailure(error);
          ended(this.#faultOf(error));
          done(error, result);
        },
      ]);
    } catch (error) {
      cancel?.();
      this.#recordQueryFailure(error);
      ended(this.#faultOf(error));
      throw error;
    }
  }

  #faultOf(error: unknown): ReturnType<typeof queryFaultKind> | null {
    if (error === null || error === undefined) return null;
    return queryFaultKind(
      error,
      error instanceof Error && connectionFailures.has(error),
      false,
    );
  }

  #recordQueryFailure(error: unknown): void {
    if (!(error instanceof Error)) return;
    queryFailures.add(error);
    if (
      disconnectedClients.has(this) ||
      (error instanceof pg.DatabaseError &&
        (error.severity === 'FATAL' || error.severity === 'PANIC'))
    )
      connectionFailures.add(error);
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
  return (
    isPoolConnectionLost(value) || hasMarkedFailure(value, checkoutFailures)
  );
}

/** Why the database gave no answer, also when the driver names no code. */
export function poolFault(value: unknown): OperationalError['fault'] {
  if (!isPoolConnectionFailure(value)) return null;
  let current = value;
  for (let depth = 0; depth < 5 && current instanceof Error; depth += 1) {
    if (current.message === queryDeadlineMessage) return 'query_timeout';
    const outcome = checkoutOutcome(current);
    if (outcome === 'queue_timeout') return 'checkout_timeout';
    if (outcome === 'connect_timeout') return outcome;
    current = current.cause;
  }
  return 'connection_lost';
}

export function isPoolConnectionLost(value: unknown): boolean {
  return (
    hasMarkedFailure(value, connectionFailures) || isPoolStartupFailure(value)
  );
}

export function isPoolStartupFailure(value: unknown): boolean {
  return hasMarkedFailure(value, startupFailures);
}

export function isPoolQueryFailure(value: unknown): boolean {
  return hasMarkedFailure(value, queryFailures);
}

type ConnectCallback = Parameters<pg.Pool['connect']>[0];
type ClientConnectCallback = Parameters<pg.Client['connect']>[0];

/**
 * A pool whose `end()` waits for the close of every client.
 *
 * A client joins the open set when it connects and leaves it when its
 * connection ends, so a client that never connected is never waited for.
 */
class ClosingPool extends pg.Pool {
  readonly #open = new Set<pg.PoolClient>();
  readonly #name: PoolName;
  readonly #max: number;

  constructor(config: DatabasePoolConfig) {
    const options: DatabasePoolConfig = {
      keepAlive: true,
      keepAliveInitialDelayMillis: 5000,
      ...config,
      Client: DeadlineClient,
      onConnect: async (client) => {
        await config.onConnect?.(client);
        if (config.useQueryDeadlines === false) return;
        if (config.usePoolTimeouts === true) {
          const statementTimeoutMs = Number(config.statement_timeout) || 0;
          const lockTimeoutMs = Number(config.lock_timeout) || 0;
          await writeDatabaseTimeouts(
            client,
            { statementTimeoutMs, lockTimeoutMs },
            false,
          );
          sessionLimits.set(client, { statementTimeoutMs, lockTimeoutMs });
        } else {
          await readSessionLimits(client);
        }
      },
    };
    super(options);
    this.#name = config.poolName ?? 'other';
    this.#max = config.max ?? 10;
    trackPool(this, this.#name, this.#max);
    // The pool has already dropped the client, and the next checkout opens a
    // new one. A query that needs the database reports its own failure, so
    // nothing is lost here.
    this.on('error', () => {});
    this.on('release', (_error: Error | undefined, client: pg.PoolClient) => {
      checkoutLimits.delete(client);
      transactionLimits.delete(client);
    });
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
    const started = performance.now();
    const queued = this.idleCount === 0 && this.totalCount >= this.#max;
    // A queued checkout ends when another request releases its client, so
    // the report goes back to the context of this caller.
    const inCaller = AsyncLocalStorage.snapshot();
    const report = (outcome: CheckoutOutcome): void => {
      const waitMs = performance.now() - started;
      recordCheckout(this.#name, waitMs, outcome, queued);
      inCaller(() => {
        poolObserver().checkout(this.#name, waitMs, outcome);
      });
    };
    if (callback === undefined)
      return super.connect().then(
        (client) => {
          report('ok');
          return client;
        },
        (error: unknown) => {
          report(checkoutOutcome(error));
          if (error instanceof Error) checkoutFailures.add(error);
          throw error;
        },
      );
    // `pool.query()` checks out through this callback and runs its query in
    // it, so the callback also runs in the context of this caller.
    super.connect((error, client, release) => {
      inCaller(() => {
        report(error instanceof Error ? checkoutOutcome(error) : 'ok');
        if (error instanceof Error) checkoutFailures.add(error);
        callback(error, client, release);
      });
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
    untrackPool(this);
    const ended = super.end().then(() => this.#closed());
    if (callback === undefined) return ended;
    void ended.then(callback, callback);
  }
}

/**
 * The size of each pool of one server process.
 *
 * A pool that a caller opens with no size of its own takes its size here, so
 * the whole connection budget of a process is one sum.
 *
 * The sizes come from load runs on one computer (issue 191): at 16 concurrent
 * readers and at a reconnect of 200 devices, these sizes kept the p95 of the larger sizes before them. The pools of the
 * import and registration locks never held more than one connection in those
 * runs.
 */
export const poolSizes = {
  identity: 8,
  content: 8,
  readiness: 1,
  attachments: 2,
  archiveControl: 1,
  coordination: 3,
  importLocks: 2,
  registrationLocks: 1,
  auth: 4,
  listener: 1,
  liveRelay: 1,
  notifications: 1,
} as const;

/**
 * The bounds of a pool that serves requests.
 *
 * pg-pool closes an idle connection after 10 seconds by default. A request
 * after a quiet time then waits for the sign-in of a new connection on each
 * pool it uses, and for a server process with cold caches. Up to two
 * connections therefore stay open. A connection above them closes after 30
 * idle seconds, because every process shares `max_connections` of the server.
 */
export function servingPool(max: number) {
  return { max, min: Math.min(2, max), idleTimeoutMillis: 30_000 };
}

/** The most connections that one server process opens. */
export const processConnectionLimit = Object.values(poolSizes).reduce(
  (sum, size) => sum + size,
  0,
);

/** Opens one connection pool with the two rules of this module. */
export function openPool(config: DatabasePoolConfig): pg.Pool {
  return new ClosingPool(config);
}

/**
 * Runs `run` on one pooled client. An abort of `signal`, such as the end of
 * a deadline, stops the wait for a client and destroys the client of a run
 * that has not ended, so the database cancels its work and the pool gets the
 * slot back.
 */
export async function withSignalClient<T>(
  pool: pg.Pool,
  run: (client: pg.PoolClient) => Promise<T>,
  signal?: AbortSignal,
): Promise<T> {
  signal?.throwIfAborted();
  let client: pg.PoolClient | undefined;
  let discard = false;
  const aborted = Promise.withResolvers<never>();
  using _cancel =
    signal &&
    addAbortListener(signal, () => {
      client?.release(true);
      client = undefined;
      aborted.reject(signal.reason);
    });
  const work = pool.connect().then((checkedOut) => {
    if (signal?.aborted) {
      checkedOut.release(true);
      signal.throwIfAborted();
    }
    client = checkedOut;
    return run(checkedOut);
  });
  try {
    return await (signal ? Promise.race([work, aborted.promise]) : work);
  } catch (error) {
    discard = true;
    throw error;
  } finally {
    client?.release(discard);
  }
}
