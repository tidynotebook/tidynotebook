import type { RemovalCandidate, RemovalStore } from '@tidynotebook/core';
import { assertUuid, isoOf } from './stored-values.ts';
import type { IdentityTransactions } from './transactions.ts';

export type AccountRemoval = RemovalStore & {
  disableScheduledAccountRemoval(): Promise<void>;
  /** Persist expired trials without a session. Repeated runs change nothing. */
  expireTrials(): Promise<number>;
  /**
   * Ends each trial that expired, as `expireTrials` does, and answers the
   * accounts whose trial this call ended.
   */
  expireTrialAccounts(): Promise<readonly string[]>;
};

/** The end of a trial and the scheduled removal of an account. */
export function accountRemoval({
  asOperator,
}: IdentityTransactions): AccountRemoval {
  return {
    async disableScheduledAccountRemoval(): Promise<void> {
      await asOperator((client) =>
        client.query('select notesapp_disable_scheduled_account_removal()'),
      );
    },

    async expireTrials(): Promise<number> {
      return (await this.expireTrialAccounts()).length;
    },

    async expireTrialAccounts(): Promise<readonly string[]> {
      return asOperator(async (client) => {
        const result = await client.query<{ ended: string[] | null }>(
          'select notesapp_expire_account_trials_listed() as ended',
        );
        return result.rows[0]?.ended ?? [];
      });
    },

    async removalCandidates(
      horizon: Date,
    ): Promise<readonly RemovalCandidate[]> {
      return asOperator(async (client) => {
        const rows = await client.query<{
          account_id: string;
          email: string | null;
          removal_at: Date;
          removal_notices: number;
        }>(
          `select account_id, email, removal_at, removal_notices
             from notesapp_removal_candidates($1)`,
          [horizon],
        );
        return rows.rows.map((row) => ({
          accountId: row.account_id,
          email: row.email,
          removalAt: isoOf(row.removal_at),
          notices: row.removal_notices,
        }));
      });
    },

    async removeDueAccount(accountId: string): Promise<boolean> {
      assertUuid(accountId, 'the account');
      return asOperator(async (client) => {
        const rows = await client.query<{ removed: boolean }>(
          'select notesapp_remove_due_account($1) as removed',
          [accountId],
        );
        return rows.rows[0]?.removed ?? false;
      });
    },

    async claimRemovalNotice(
      accountId: string,
      notices: number,
      removalAt: string,
    ): Promise<boolean> {
      assertUuid(accountId, 'the account');
      return asOperator(async (client) => {
        const rows = await client.query<{ marked: boolean }>(
          'select notesapp_mark_removal_notice($1, $2, $3) as marked',
          [accountId, notices, removalAt],
        );
        return rows.rows[0]?.marked ?? false;
      });
    },

    async releaseRemovalNotice(
      accountId: string,
      notices: number,
      removalAt: string,
    ): Promise<boolean> {
      assertUuid(accountId, 'the account');
      return asOperator(async (client) => {
        const rows = await client.query<{ released: boolean }>(
          'select notesapp_release_removal_notice($1, $2, $3) as released',
          [accountId, notices, removalAt],
        );
        return rows.rows[0]?.released ?? false;
      });
    },
  };
}
