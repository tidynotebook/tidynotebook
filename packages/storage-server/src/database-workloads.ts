import type pg from 'pg';
import { maxArchiveBytes } from '@tidynotebook/core';

export const queryTimeoutMarginMs = 150;

export type ServerQueryLimits = {
  readonly statementTimeoutMs?: number;
  readonly lockTimeoutMs?: number;
};

// A held task cursor can spool one full archive to PostgreSQL's temp volume.
// Allow two passes at 64 MiB/s, plus 30 seconds for sorting and row conversion.
const exportCursorTimeoutMs =
  2 * Math.ceil(maxArchiveBytes / (64 * 1024 * 1024)) * 1000 + 30_000;

export const databaseWorkloads = {
  standard: { lockTimeoutMs: 650, statementTimeoutMs: 850 },
  readiness: { lockTimeoutMs: 150, statementTimeoutMs: 250 },
  notifications: { lockTimeoutMs: 4500, statementTimeoutMs: 5000 },
  // Every process adds its sums to the same installation row of the month,
  // and no request waits for the write. A slow commit of another process
  // holds that row for longer than the standard lock wait.
  usageWrite: { lockTimeoutMs: 4500, statementTimeoutMs: 5000 },
  workspaceLock: {
    lockTimeoutMs: 4500,
    statementTimeoutMs: 5000,
    fallbackOnly: true,
  },
  changeset: {
    lockTimeoutMs: 4500,
    statementTimeoutMs: 5000,
    fallbackOnly: true,
  },
  bulkRead: {
    lockTimeoutMs: 9000,
    statementTimeoutMs: 10_000,
    fallbackOnly: true,
  },
  exportCursor: {
    lockTimeoutMs: 9000,
    statementTimeoutMs: exportCursorTimeoutMs,
  },
  oauth: { lockTimeoutMs: 2000, statementTimeoutMs: 5000 },
  oauthConsentLock: { lockTimeoutMs: 5000, statementTimeoutMs: 5500 },
  importStart: { lockTimeoutMs: 30_000, statementTimeoutMs: 32_000 },
  migrationLock: { lockTimeoutMs: 5000, statementTimeoutMs: 6000 },
} as const;

export type DatabaseWorkload = keyof typeof databaseWorkloads;

export function clientQueryDeadline(
  base: number,
  limits: ServerQueryLimits,
): number {
  const serverDeadline = Math.max(
    limits.statementTimeoutMs ?? 0,
    limits.lockTimeoutMs ?? 0,
  );
  return serverDeadline === 0
    ? base
    : Math.max(base, serverDeadline + queryTimeoutMarginMs);
}

export async function writeDatabaseTimeouts(
  client: pg.ClientBase,
  limits: ServerQueryLimits,
  local: boolean,
): Promise<void> {
  if (
    limits.lockTimeoutMs === undefined &&
    limits.statementTimeoutMs !== undefined
  ) {
    await client.query("select set_config('statement_timeout', $1, $2)", [
      `${String(limits.statementTimeoutMs)}ms`,
      local,
    ]);
    return;
  }
  await client.query(
    `select case when $1::text is not null then set_config('statement_timeout', $1, $3) end,
            case when $2::text is not null then set_config('lock_timeout', $2, $3) end`,
    [
      limits.statementTimeoutMs === undefined
        ? null
        : `${String(limits.statementTimeoutMs)}ms`,
      limits.lockTimeoutMs === undefined
        ? null
        : `${String(limits.lockTimeoutMs)}ms`,
      local,
    ],
  );
}

/** The same write for the current transaction, as text with no parameter. */
export function localTimeoutStatement(limits: ServerQueryLimits): string {
  const settings = [
    ['statement_timeout', limits.statementTimeoutMs],
    ['lock_timeout', limits.lockTimeoutMs],
  ] as const;
  return `select ${settings
    .flatMap(([name, milliseconds]) =>
      milliseconds === undefined
        ? []
        : [
            `set_config('${name}', '${String(Math.trunc(milliseconds))}ms', true)`,
          ],
    )
    .join(', ')}`;
}

export async function readDatabaseTimeouts(
  client: pg.ClientBase,
): Promise<Required<ServerQueryLimits>> {
  const { rows } = await client.query<{ name: string; milliseconds: number }>(
    `select name, setting::int as milliseconds from pg_settings
     where name in ('statement_timeout', 'lock_timeout')`,
  );
  return {
    statementTimeoutMs:
      rows.find((row) => row.name === 'statement_timeout')?.milliseconds ?? 0,
    lockTimeoutMs:
      rows.find((row) => row.name === 'lock_timeout')?.milliseconds ?? 0,
  };
}
