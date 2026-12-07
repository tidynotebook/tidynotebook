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

/** The receiver of every pool report. */
export type PoolObserver = {
  /** One checkout waited this long for a client, or failed. */
  readonly checkout: (
    pool: PoolName,
    waitMs: number,
    outcome: 'ok' | 'failed',
  ) => void;
  /**
   * One query starts. The returned function is called once when it ends,
   * with the fault kind or `null` for success.
   */
  readonly queryStart: (
    pool: PoolName,
    verb: QueryVerb,
  ) => (fault: QueryFaultKind | null) => void;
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

/** The first keyword of one query input, read without keeping the text. */
export function queryVerb(input: unknown): QueryVerb {
  const text =
    typeof input === 'string'
      ? input
      : input !== null &&
          typeof input === 'object' &&
          'text' in input &&
          typeof input.text === 'string'
        ? input.text
        : '';
  const match = /^\s*([a-z]+)/i.exec(text);
  const word = match?.[1]?.toLowerCase();
  return verbs.find((verb) => verb === word) ?? 'other';
}
