import type pg from 'pg';

export const queryTimeoutMarginMs = 150;

export type ServerQueryLimits = {
  readonly statementTimeoutMs?: number;
  readonly lockTimeoutMs?: number;
};

export const databaseWorkloads = {
  standard: { lockTimeoutMs: 0, statementTimeoutMs: 850 },
  readiness: { lockTimeoutMs: 0, statementTimeoutMs: 250 },
  notifications: { lockTimeoutMs: 0, statementTimeoutMs: 5000 },
  workspaceLock: {
    lockTimeoutMs: 4500,
    statementTimeoutMs: 5000,
    fallbackOnly: true,
  },
  changeset: { lockTimeoutMs: 0, statementTimeoutMs: 5000, fallbackOnly: true },
  bulkRead: {
    lockTimeoutMs: 0,
    statementTimeoutMs: 10_000,
    fallbackOnly: true,
  },
  oauth: { lockTimeoutMs: 2000, statementTimeoutMs: 5000 },
  oauthConsentLock: { lockTimeoutMs: 5000, statementTimeoutMs: 5500 },
  importStart: { lockTimeoutMs: 30_000, statementTimeoutMs: 32_000 },
  migration: { lockTimeoutMs: 250, statementTimeoutMs: 120_000 },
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
