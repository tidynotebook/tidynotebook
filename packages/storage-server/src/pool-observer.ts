/**
 * The one port through which a process can watch its connection pools.
 *
 * This package does no telemetry of its own. A server that wants pool
 * metrics or query spans sets one observer, and every pool of `openPool`
 * reports to it. With no observer, each report is one function call that
 * does nothing.
 *
 * No report carries SQL text, a parameter, a role or a database name. A
 * query reports only its first keyword, so a span or a metric can never
 * hold note text or an account value.
 */
import type pg from 'pg';
import { readOnlyFunctions } from './read-only-functions.ts';

/** The name of one pool. It is a label of a metric, so the set is closed. */
export type PoolName =
  | 'identity'
  | 'content'
  | 'readiness'
  | 'attachments'
  | 'archiveControl'
  | 'coordination'
  | 'importLocks'
  | 'auth'
  | 'listener'
  | 'liveRelay'
  | 'notifications'
  | 'migration'
  | 'other';

/** Why a query failed, in a closed set that an alert rule can name. */
export type QueryFaultKind =
  | 'statement_timeout'
  | 'lock_timeout'
  | 'deadlock'
  | 'serialization'
  | 'client_deadline'
  | 'connection'
  | 'other';

/** The live counts of one pool. */
export type PoolStats = {
  readonly name: PoolName;
  readonly max: number;
  readonly total: number;
  readonly idle: number;
  readonly waiting: number;
};

/** The first SQL keyword of a query, or `other`. */
export type QueryVerb =
  | 'select'
  | 'insert'
  | 'update'
  | 'delete'
  | 'with'
  | 'begin'
  | 'commit'
  | 'rollback'
  | 'set'
  | 'lock'
  | 'other';

/**
 * How one checkout ended. A queue timeout waited for a free client of a full
 * pool. A connect timeout or error happened while a new client connected.
 */
export type CheckoutOutcome =
  'ok' | 'queue_timeout' | 'connect_timeout' | 'connect_error';

/** The checkouts of one pool name since the last read of the window. */
export type CheckoutWindow = {
  readonly name: PoolName;
  readonly checkouts: number;
  /** Checkouts that found the pool full, with no idle client. */
  readonly queued: number;
  readonly waitTotalMs: number;
  readonly waitMaxMs: number;
  readonly failures: number;
};

/** The receiver of every pool report. */
export type PoolObserver = {
  /** One checkout waited this long for a client, and ended so. */
  readonly checkout: (
    pool: PoolName,
    waitMs: number,
    outcome: CheckoutOutcome,
  ) => void;
  /**
   * One query starts. The returned function is called once when it ends,
   * with the fault kind or `null` for success.
   */
  readonly queryStart: (
    pool: PoolName,
    verb: QueryVerb,
  ) => (fault: QueryFaultKind | null) => void;
  /**
   * One write or COMMIT succeeded, but took more than `slowWriteMs`. The
   * client waits longer for a write than for a read, so this report shows
   * the storage latency that does not become a fault.
   */
  readonly slowWrite?: (
    pool: PoolName,
    verb: QueryVerb,
    durationMs: number,
  ) => void;
};

const noop: PoolObserver = {
  checkout: () => {},
  queryStart: () => () => {},
};

let current: PoolObserver = noop;
const live = new Map<
  pg.Pool,
  { readonly name: PoolName; readonly max: number }
>();

/** Sets the observer of every pool of this process, or `null` for none. */
export function setPoolObserver(observer: PoolObserver | null): void {
  current = observer ?? noop;
}

/** The observer that pools report to now. */
export function poolObserver(): PoolObserver {
  return current;
}

/** Adds one open pool to the set that `poolStats` reads. */
export function trackPool(pool: pg.Pool, name: PoolName, max: number): void {
  live.set(pool, { name, max });
}

/** Removes one pool that ended. */
export function untrackPool(pool: pg.Pool): void {
  live.delete(pool);
}

/** The counts of every open pool of this process. */
export function poolStats(): readonly PoolStats[] {
  return [...live].map(([pool, { name, max }]) => ({
    name,
    max,
    total: pool.totalCount,
    idle: pool.idleCount,
    waiting: pool.waitingCount,
  }));
}

type MutableWindow = {
  -readonly [Key in keyof CheckoutWindow]: CheckoutWindow[Key];
};

const windows = new Map<PoolName, MutableWindow>();

/** Adds one checkout to the window of its pool name. */
export function recordCheckout(
  name: PoolName,
  waitMs: number,
  outcome: CheckoutOutcome,
  queued: boolean,
): void {
  const window = windows.get(name) ?? {
    name,
    checkouts: 0,
    queued: 0,
    waitTotalMs: 0,
    waitMaxMs: 0,
    failures: 0,
  };
  window.checkouts += 1;
  if (queued) window.queued += 1;
  if (outcome !== 'ok') window.failures += 1;
  window.waitTotalMs += waitMs;
  window.waitMaxMs = Math.max(window.waitMaxMs, waitMs);
  windows.set(name, window);
}

/** The checkout window of each pool name, which this call starts again. */
export function takeCheckoutWindows(): readonly CheckoutWindow[] {
  const taken = [...windows.values()];
  windows.clear();
  return taken;
}

/**
 * The outcome of one failed checkout. pg-pool names the two timeouts only in
 * the error message, so the message is the one signal.
 */
export function checkoutOutcome(error: unknown): CheckoutOutcome {
  const message = error instanceof Error ? error.message : '';
  if (message === 'timeout exceeded when trying to connect')
    return 'queue_timeout';
  if (message === 'Connection terminated due to connection timeout')
    return 'connect_timeout';
  return 'connect_error';
}

const faultBySqlState: Readonly<Record<string, QueryFaultKind>> = {
  '57014': 'statement_timeout',
  '55P03': 'lock_timeout',
  '40P01': 'deadlock',
  '40001': 'serialization',
};

/** The fault kind of one query failure. */
export function queryFaultKind(
  error: unknown,
  connectionLost: boolean,
  deadlinePassed: boolean,
): QueryFaultKind {
  if (deadlinePassed) return 'client_deadline';
  const code =
    error !== null && typeof error === 'object' && 'code' in error
      ? error.code
      : undefined;
  if (typeof code === 'string') {
    const kind = faultBySqlState[code];
    if (kind !== undefined) return kind;
  }
  return connectionLost ? 'connection' : 'other';
}

const verbs: readonly QueryVerb[] = [
  'select',
  'insert',
  'update',
  'delete',
  'with',
  'begin',
  'commit',
  'rollback',
  'set',
  'lock',
];

function queryText(input: unknown): string {
  return typeof input === 'string'
    ? input
    : input !== null &&
        typeof input === 'object' &&
        'text' in input &&
        typeof input.text === 'string'
      ? input.text
      : '';
}

/** The first keyword of one query input, read without keeping the text. */
export function queryVerb(input: unknown): QueryVerb {
  const text = queryText(input);
  const match = /^\s*([a-z]+)/i.exec(text);
  const word = match?.[1]?.toLowerCase();
  return verbs.find((verb) => verb === word) ?? 'other';
}

/** True when one query input is a COMMIT, or a batch that ends with one. */
export function endsWithCommit(input: unknown): boolean {
  return /(?:^|;)\s*commit\s*;?\s*$/i.test(queryText(input));
}

const writeClause =
  /\b(?:insert\s+into|update\s+(?:only\s+)?[\w."]+\s+(?:as\s+\w+\s+)?set|delete\s+from|merge\s+into)\b/i;
const functionCall = /\bnotesapp_\w+(?=\s*\()/gi;

/**
 * True when one query input can write rows: an INSERT, UPDATE, DELETE or
 * MERGE anywhere in its text, or a call of a `notesapp_` function that is
 * not read-only. A write outside a transaction commits inside its own
 * statement, so it waits for the WAL flush as a COMMIT does.
 */
export function isWriteStatement(input: unknown): boolean {
  const text = queryText(input);
  if (writeClause.test(text)) return true;
  for (const [name] of text.matchAll(functionCall))
    if (!readOnlyFunctions.has(name.toLowerCase())) return true;
  return false;
}
