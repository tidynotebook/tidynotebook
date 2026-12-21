import type { AnalyticsConsent } from '@tidynotebook/core';
import type pg from 'pg';
import { setQueryDeadline, withSignalClient } from '../pool.ts';
import { operational } from '../workspace-store/errors.ts';
import { assertUuid } from './stored-values.ts';
import type { IdentityTransactions } from './transactions.ts';

export type UsageAnalyticsConsent = {
  /**
   * Whether an account allows product analytics now. A removed or unknown
   * account allows nothing.
   */
  usageAnalyticsAllowed(accountId: string): Promise<boolean>;
  /**
   * The accounts of the given list that allow product analytics now, read
   * in one query, each with its current consent period. A removed or
   * unknown account is left out. The database cancels the query after
   * `timeoutMs`, so a caller with a deadline gets its connection back.
   */
  usageAnalyticsAllowedAccounts(
    accountIds: readonly string[],
    options?: { readonly timeoutMs?: number },
  ): Promise<ReadonlyMap<string, AnalyticsConsent>>;
};

/** The accounts that allow product analytics. */
export function usageAnalyticsConsent(
  pool: pg.Pool,
  { inTransaction }: IdentityTransactions,
): UsageAnalyticsConsent {
  return {
    async usageAnalyticsAllowed(accountId: string): Promise<boolean> {
      assertUuid(accountId, 'the account');
      return inTransaction(null, null, async (client) => {
        const rows = await client.query<{ allowed: boolean | null }>(
          'select notesapp_usage_analytics_allowed($1) as allowed',
          [accountId],
        );
        return rows.rows[0]?.allowed === true;
      });
    },

    async usageAnalyticsAllowedAccounts(
      accountIds: readonly string[],
      options: { readonly timeoutMs?: number } = {},
    ): Promise<ReadonlyMap<string, AnalyticsConsent>> {
      for (const accountId of accountIds) assertUuid(accountId, 'the account');
      if (accountIds.length === 0) return new Map();
      const timeoutMs = Math.max(
        1,
        Math.min(60_000, Math.round(options.timeoutMs ?? 10_000)),
      );
      // The budget covers the checkout and the query. At its end the client
      // is destroyed, so the database stops the query and the pool gets the
      // slot back.
      const expiresAt = performance.now() + timeoutMs;
      try {
        return await withSignalClient(
          pool,
          async (client) => {
            // Read committed: the deadline statement must not fix the
            // snapshot, so the consent query sees an opt-out that commits
            // before it starts.
            await client.query(
              'begin isolation level read committed read only',
            );
            await setQueryDeadline(client, expiresAt);
            const rows = await client.query<{
              id: string;
              since: Date | null;
              period: string;
            }>(
              'select id, since, period from notesapp_usage_analytics_allowed_accounts($1::uuid[])',
              [[...accountIds]],
            );
            await client.query('commit');
            return new Map(
              rows.rows.map((row) => [
                row.id,
                { since: row.since?.getTime() ?? null, period: row.period },
              ]),
            );
          },
          AbortSignal.timeout(timeoutMs),
        );
      } catch (error) {
        throw operational(error);
      }
    },
  };
}
