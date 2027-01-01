/**
 * The shared error mapping of the workspace store.
 *
 * Every repository reports a database fault through the same funnel here, so no
 * statement text, no bound parameter, and no PostgreSQL detail line can reach a
 * log. It also holds the identifier guard that every repository runs before a
 * value reaches SQL.
 */
import {
  OperationalError,
  fail,
  type OperationalErrorKind,
  type Result,
} from '@tidynotebook/core';
import { markdownLimitCode } from '../markdown-limits.ts';
import {
  isPoolConnectionFailure,
  isPoolConnectionLost,
  isPoolStartupFailure,
  poolFault,
} from '../pool.ts';

const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The workspace is not available to this actor.
 *
 * The row access policies hide a workspace that the account is not a member
 * of, so storage cannot tell a missing workspace from a hidden one, and it
 * must not try: the answer would disclose that the workspace exists. This is
 * not an infrastructure failure, so it is a separate error. An HTTP adapter
 * maps it to 404.
 */
export class WorkspaceUnavailableError extends Error {
  readonly workspaceId: string;

  constructor(workspaceId: string) {
    super('Tidy Notebook: the workspace is not available to this actor.');
    this.name = 'WorkspaceUnavailableError';
    this.workspaceId = workspaceId;
  }
}

/**
 * A PostgreSQL failure, reduced to the fields that carry no stored content.
 *
 * `detail`, `hint`, `where`, the statement, and its bound parameters are
 * deliberately absent: PostgreSQL echoes the offending values in `detail`, and
 * the driver keeps the parameters.
 */
export type PostgresFailure = {
  readonly code: string;
  readonly constraint: string | null;
  readonly table: string | null;
  readonly routine: string | null;
};

/** Reads the PostgreSQL failure out of a thrown value and its causes. */
export function postgresFailure(value: unknown): PostgresFailure | null {
  let current: unknown = value;
  for (let depth = 0; depth < 5; depth += 1) {
    if (typeof current !== 'object' || current === null) return null;
    if ('code' in current && typeof current.code === 'string') {
      return {
        code: current.code,
        constraint:
          'constraint' in current && typeof current.constraint === 'string'
            ? current.constraint
            : null,
        table:
          'table' in current && typeof current.table === 'string'
            ? current.table
            : null,
        routine:
          'routine' in current && typeof current.routine === 'string'
            ? current.routine
            : null,
      };
    }
    if (!('cause' in current)) return null;
    current = current.cause;
  }
  return null;
}

/**
 * A content free description of a database failure.
 *
 * The driver's own error, and the wrapper that Drizzle puts around it, carry
 * the failed statement, its bound parameters, and the PostgreSQL `detail` and
 * `hint` fields. All four echo note text and file paths, and a logger that
 * walks `cause` would write them out. This class therefore becomes the cause
 * of every `OperationalError` that this package throws. It keeps only the
 * SQLSTATE, the constraint, the table, and the server routine.
 */
export class DatabaseFailure extends Error {
  readonly sqlState: string | null;
  readonly constraintName: string | null;
  readonly tableName: string | null;
  readonly routine: string | null;

  constructor(failure: PostgresFailure | null, fallback: string) {
    super(
      failure === null
        ? `Tidy Notebook: ${fallback}`
        : `Tidy Notebook: PostgreSQL rejected a statement with SQLSTATE ${failure.code}`,
    );
    this.name = 'DatabaseFailure';
    this.sqlState = failure?.code ?? null;
    this.constraintName = failure?.constraint ?? null;
    this.tableName = failure?.table ?? null;
    this.routine = failure?.routine ?? null;
  }
}

/**
 * Whether the database refused a write because the owner of the workspace,
 * or the account itself, is locked (NA004).
 *
 * The refusal comes from a driver failure, or from the `DatabaseFailure`
 * that this package keeps of one, so both are read.
 */
export function isLockedRefusal(value: unknown): boolean {
  return writeRefusalCode(value) === 'NA004';
}

export function writeRefusalCode(value: unknown): string | null {
  const code = postgresFailure(value)?.code;
  if (code !== undefined) return code;
  let current: unknown = value;
  for (let depth = 0; depth < 5; depth += 1) {
    if (current instanceof DatabaseFailure) return current.sqlState;
    if (
      typeof current !== 'object' ||
      current === null ||
      !('cause' in current)
    )
      return null;
    current = current.cause;
  }
  return null;
}

/** The name of a thrown value, without any of its content. */
function failureName(value: unknown): string {
  if (value instanceof Error) return value.name;
  return typeof value;
}

/** PostgreSQL shutdown and startup failures outside the connection class. */
const unavailableCodes = new Set(['57P01', '57P02', '57P03']);

/** The infrastructure failure kind of one database failure code. */
function failureKind(code: string): OperationalErrorKind {
  if (code === '40001' || code === '40P01') return 'serialization';
  if (code === '55P03' || code === '57014' || code === '25P04')
    return 'timeout';
  if (code.startsWith('53')) return 'capacity';
  if (unavailableCodes.has(code) || code.startsWith('08')) return 'unavailable';
  return 'unexpected';
}

function databaseFailureKind(
  value: unknown,
  failure: PostgresFailure | null,
): OperationalErrorKind {
  const code = failure?.code ?? '';
  if (code === '08P01')
    return isPoolConnectionLost(value) ? 'unavailable' : 'unexpected';
  const kind = failureKind(code);
  if (kind === 'unexpected' && isPoolStartupFailure(value))
    return 'unavailable';
  if (kind !== 'unexpected' || (/^[0-9A-Z]{5}$/.test(code) && code !== 'EPIPE'))
    return kind;
  return isPoolConnectionFailure(value) ? 'unavailable' : 'unexpected';
}

/** Whether a database operation failed because the connection is unavailable. */
export function isDatabaseUnavailable(value: unknown): boolean {
  const kind =
    value instanceof OperationalError
      ? value.kind
      : databaseFailureKind(value, postgresFailure(value));
  return kind === 'unavailable' || kind === 'capacity';
}

export function isDatabaseTimeout(value: unknown): boolean {
  return failureKind(writeRefusalCode(value) ?? '') === 'timeout';
}

/** Whether a statement stopped because it waited too long for a lock (55P03). */
export function isLockTimeout(value: unknown): boolean {
  return writeRefusalCode(value) === '55P03';
}

/** Wraps an unexpected failure as an infrastructure failure. */
export function operational(value: unknown): OperationalError {
  if (value instanceof OperationalError) return value;
  const failure = postgresFailure(value);
  const kind = databaseFailureKind(value, failure);
  // The cause is rebuilt, never forwarded, so no statement text, no bound
  // parameter, and no PostgreSQL detail line can reach a log.
  return new OperationalError(
    kind,
    'Tidy Notebook: the workspace store failed.',
    {
      cause: new DatabaseFailure(failure, `a ${failureName(value)} was thrown`),
      fault: poolFault(value),
    },
  );
}

/**
 * Maps a SQL failure that is an expected domain outcome.
 *
 * Only the named constraints below are expected outcomes of a valid request.
 * Every other failure stays an infrastructure failure, so a defect cannot hide
 * behind a domain error code.
 */
export function domainFailure(
  value: unknown,
  fileIds: readonly string[],
): Result<never> | null {
  // A note that the Markdown package refuses is an expected outcome of a
  // valid save, so it leaves this layer as a domain failure with a message
  // for the author rather than as a server fault.
  const refused = markdownLimitCode(value);
  if (refused !== null) return fail<never>(refused, fileIds);
  const failure = postgresFailure(value);
  if (failure === null) return null;
  // A write to a workspace whose owner is locked.
  if (failure.code === 'NA004') return fail<never>('account_locked', fileIds);
  const constraint = failure.constraint ?? '';
  if (failure.code === '23505') {
    if (constraint === 'live_paths_path_key')
      return fail<never>('path_conflict', fileIds);
    if (constraint === 'changesets_mutation_key') {
      return fail<never>('mutation_reused', fileIds);
    }
    if (constraint.startsWith('mutation_receipts')) {
      return fail<never>('mutation_reused', fileIds);
    }
    if (constraint === 'revisions_workspace_id_id_pk')
      return fail<never>('invalid_graph', fileIds);
    return null;
  }
  if (failure.code === '23503') {
    if (
      constraint === 'revision_parents_parent_fk' ||
      constraint === 'revision_parents_child_fk' ||
      constraint === 'revisions_restored_from_fk' ||
      constraint === 'revisions_content_fk' ||
      constraint === 'revisions_file_fk' ||
      constraint === 'files_head_revision_fk'
    ) {
      return fail<never>('invalid_graph', fileIds);
    }
    return null;
  }
  if (failure.code === '23514' && constraint.startsWith('revision_parents')) {
    return fail<never>('invalid_graph', fileIds);
  }
  return null;
}

/**
 * Whether a value has the shape of a UUID.
 *
 * A caller that answers nothing for an unknown identifier reads this, and a
 * caller whose transport already validated the value asserts it below.
 */
export function isUuid(value: string): boolean {
  return uuidPattern.test(value);
}

/** Rejects an identifier that is not a UUID before it reaches SQL. */
export function assertUuid(value: string, what: string): void {
  if (!isUuid(value)) {
    throw new OperationalError(
      'unexpected',
      `Tidy Notebook: ${what} is not a UUID; the transport must validate it.`,
    );
  }
}

/**
 * One identifier as a SQL text literal, for a batch that takes no parameter.
 *
 * Only hexadecimal digits and hyphens pass the check, so the value cannot end
 * the literal.
 */
export function uuidLiteral(value: string, what: string): string {
  assertUuid(value, what);
  return `'${value}'`;
}
