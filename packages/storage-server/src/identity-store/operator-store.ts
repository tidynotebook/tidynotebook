import type {
  InvitationRecord,
  NewInvitation,
  OperatorStore,
  OperatorTransaction,
} from '@tidynotebook/core';
import { readOperatorSeatUsage } from '../operator-seats.ts';
import { writeInvitation } from './invitations.ts';
import { operatorTransaction } from './operator-transaction.ts';
import { assertUuid } from './stored-values.ts';
import type { IdentityTransactions } from './transactions.ts';

export type OperatorAccess = OperatorStore & {
  /**
   * Stores one invitation of the operator command `pnpm account:invite`.
   * Answers `null` when an account already signs in with the address.
   */
  operatorInvite(invitation: NewInvitation): Promise<InvitationRecord | null>;
  /**
   * Makes the account of one address an enabled administrator, for the
   * operator command `pnpm account:promote` (record 0110). Answers the
   * account, or `null` when no account signs in with the address.
   */
  operatorPromote(email: string): Promise<string | null>;
};

/** The operator API and the operator commands. */
export function operatorAccess({
  asOperator,
  inTransaction,
}: IdentityTransactions): OperatorAccess {
  return {
    operator<T>(run: (tx: OperatorTransaction) => Promise<T>): Promise<T> {
      return asOperator((client) => run(operatorTransaction(client)));
    },

    operatorSeatUsage(accountId) {
      assertUuid(accountId, 'the account');
      return inTransaction(
        accountId,
        null,
        (client) => readOperatorSeatUsage(client, accountId),
        'read',
      );
    },

    operatorInvite(
      invitation: NewInvitation,
    ): Promise<InvitationRecord | null> {
      return asOperator((client) => writeInvitation(client, invitation));
    },

    operatorPromote(email: string): Promise<string | null> {
      return asOperator(async (client) => {
        const rows = await client.query<{ account: string | null }>(
          'select notesapp_operator_promote($1) as account',
          [email],
        );
        return rows.rows[0]?.account ?? null;
      });
    },
  };
}
