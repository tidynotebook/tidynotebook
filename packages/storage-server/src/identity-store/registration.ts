import {
  OperationalError,
  type EnvironmentPolicyStore,
  type RegistrationPolicy,
  type RegistrationStore,
} from '@tidynotebook/core';
import { assertUuid } from './stored-values.ts';
import type { IdentityTransactions } from './transactions.ts';

export type AccountRegistration = Omit<
  RegistrationStore,
  'registrationPolicy'
> &
  EnvironmentPolicyStore & {
    /** The account of a Better Auth user, or `null` when none is linked. */
    accountOf(authUserId: string): Promise<string | null>;
    /** Whether any application account exists. The bootstrap command uses it. */
    hasAccount(): Promise<boolean>;
    /**
     * Removes each identity user that nobody verified before `cutoff` and
     * that no account links, and answers how many (record 0114). The hourly
     * run calls it, so a pending sign-up that expired leaves nothing.
     */
    removePendingIdentities(cutoff: Date): Promise<number>;
    /**
     * Marks one challenge of the proof of work used, and answers whether this
     * call was the first use (record 0115).
     */
    useChallenge(digest: string, expiresAt: Date): Promise<boolean>;
    /** Removes the used challenges that expired before `cutoff`. */
    pruneChallenges(cutoff: Date): Promise<number>;
    /**
     * Removes an account that a sign-up attempt created and never used.
     *
     * The call is bound to that account: the database function refuses every
     * account that is not the identity of the transaction, so one account can
     * never remove another. It also refuses when any retained record still names
     * the account, when it belongs to a workspace that is not its own personal
     * one, or when that workspace holds anything at all. The answer is then
     * false rather than a failure.
     */
    discardAccount(authUserId: string): Promise<boolean>;
  };

/** How an account comes to exist, and how an unused sign-up goes away. */
export function accountRegistration({
  inTransaction,
  oneStatement,
}: IdentityTransactions): AccountRegistration {
  return {
    async register(request): Promise<string | null> {
      assertUuid(request.accountId, 'the account');
      assertUuid(request.workspaceId, 'the workspace');
      return inTransaction(null, null, async (client) => {
        const rows = await client.query<{ account: string | null }>(
          `select notesapp_register_account($1, $2, $3, $4, $5, $6, $7::bigint,
             $8::account_standing, $9::bigint, $10::bigint, $11::bigint, $12::bigint, $13::bigint, $14, $15, $16::jsonb) as account`,
          [
            request.authUserId,
            request.ground.kind,
            request.ground.kind === 'invitation'
              ? request.ground.tokenDigest
              : null,
            request.accountId,
            request.workspaceId,
            request.workspaceName,
            request.newAccount.limitBytes.toString(),
            request.newAccount.standing,
            request.newAccount.removeAfterSeconds === null
              ? null
              : String(request.newAccount.removeAfterSeconds),
            request.newAccount.trialSeconds ?? null,
            request.newAccount.textLimitBytes?.toString() ?? null,
            request.newAccount.publishedTransferLimitBytes?.toString() ?? null,
            request.newAccount.downloadLimitBytes?.toString() ?? null,
            request.newAccount.features?.teams ?? true,
            request.newAccount.features?.collaboration ?? true,
            request.newAccount.planLimits == null
              ? null
              : JSON.stringify(request.newAccount.planLimits),
          ],
        );
        return rows.rows[0]?.account ?? null;
      });
    },

    async invitationAddress(tokenDigest: string): Promise<string | null> {
      return inTransaction(null, null, async (client) => {
        const rows = await client.query<{ email: string | null }>(
          `select coalesce(notesapp_invitation_address($1),
            (select email from notesapp_workspace_invite_details($1))) as email`,
          [tokenDigest],
        );
        return rows.rows[0]?.email ?? null;
      });
    },

    async applyRegistrationPolicy(policy: RegistrationPolicy): Promise<void> {
      // The start has no session, so the transaction names no actor
      // (record 0206).
      await inTransaction(null, null, async (client) => {
        await client.query(
          'select notesapp_apply_registration_policy($1::registration_policy)',
          [policy],
        );
      });
    },

    async accountOf(authUserId: string): Promise<string | null> {
      return inTransaction(null, null, async (client) => {
        const rows = await client.query<{ account: string | null }>(
          'select notesapp_account_of($1) as account',
          [authUserId],
        );
        return rows.rows[0]?.account ?? null;
      });
    },

    async hasAccount(): Promise<boolean> {
      const [row] = await oneStatement<{ present: boolean }>(
        'select notesapp_has_account() as present',
      );
      return row?.present ?? false;
    },

    async removePendingIdentities(cutoff: Date): Promise<number> {
      return inTransaction(null, null, async (client) => {
        const rows = await client.query<{ removed: number }>(
          'select notesapp_remove_pending_identities($1) as removed',
          [cutoff],
        );
        return rows.rows[0]?.removed ?? 0;
      });
    },

    async useChallenge(digest: string, expiresAt: Date): Promise<boolean> {
      if (!/^[0-9a-f]{64}$/.test(digest))
        throw new OperationalError(
          'unexpected',
          'Tidy Notebook: a used challenge is stored as a digest.',
        );
      return inTransaction(null, null, async (client) => {
        const rows = await client.query<{ first: boolean }>(
          'select notesapp_use_challenge($1, $2) as first',
          [digest, expiresAt],
        );
        return rows.rows[0]?.first ?? false;
      });
    },

    async pruneChallenges(cutoff: Date): Promise<number> {
      return inTransaction(null, null, async (client) => {
        const rows = await client.query<{ removed: number }>(
          'select notesapp_prune_challenges($1) as removed',
          [cutoff],
        );
        return rows.rows[0]?.removed ?? 0;
      });
    },

    async discardAccount(authUserId: string): Promise<boolean> {
      // The function is bound to the account of the transaction, so the
      // identity is set to the account that is being removed. An identity free
      // call would be refused, which is what stops one account from removing
      // another.
      const accountId = await this.accountOf(authUserId);
      if (accountId === null) return false;
      return inTransaction(accountId, null, async (client) => {
        const rows = await client.query<{ discarded: boolean }>(
          'select notesapp_discard_account($1) as discarded',
          [authUserId],
        );
        return rows.rows[0]?.discarded ?? false;
      });
    },
  };
}
