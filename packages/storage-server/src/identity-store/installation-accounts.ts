import type {
  AccountRecord,
  AccountStanding,
  AccountState,
  InstallationRole,
  InstallationTransaction,
} from '@tidynotebook/core';
import type pg from 'pg';
import {
  accountControlsOf,
  type AccountControlsRow,
} from '../account-controls-row.ts';
import { writeControls } from './account-controls.ts';
import {
  asAccountState,
  asInstallationRole,
  assertUuid,
  isoOf,
} from './stored-values.ts';

/** The accounts of the installation, for an administrator. */
export function installationAccounts(
  client: pg.PoolClient,
): Pick<
  InstallationTransaction,
  | 'standing'
  | 'enabledAdministrators'
  | 'accounts'
  | 'setRole'
  | 'setState'
  | 'setLimit'
  | 'setControls'
  | 'remove'
> {
  return {
    async standing(accountId: string): Promise<AccountStanding | null> {
      assertUuid(accountId, 'the account');
      const rows = await client.query<{
        installation_role: string;
        state: string;
      }>('select installation_role, state from notesapp_account_standing($1)', [
        accountId,
      ]);
      const row = rows.rows[0];
      return row === undefined
        ? null
        : {
            accountId,
            role: asInstallationRole(row.installation_role),
            state: asAccountState(row.state),
          };
    },

    async enabledAdministrators(): Promise<number> {
      const rows = await client.query<{ held: number }>(
        'select notesapp_enabled_administrators() as held',
      );
      return rows.rows[0]?.held ?? 0;
    },

    async accounts(): Promise<readonly AccountRecord[]> {
      const rows = await client.query<
        AccountControlsRow & {
          account_id: string;
          email: string | null;
          name: string | null;
          installation_role: string;
          state: string;
          created_at: Date;
          last_active_at: Date | null;
          used_bytes: string;
        }
      >(
        `select account_id, email, name, installation_role, state,
                  created_at, last_active_at, used_bytes::text as used_bytes,
                  limit_bytes::text as limit_bytes, standing, removal_at, trial_ends_at, trial_ended_at, trial_state,
                  text_limit_bytes::text as text_limit_bytes,
                  published_transfer_limit_bytes::text
                    as published_transfer_limit_bytes,
                  download_limit_bytes::text as download_limit_bytes,
                  teams, collaboration, notesapp_account_member_limit(account_id) as member_limit,
                  notesapp_account_plan_limits(account_id) as plan_limits,
                  controls_revision::text as controls_revision
             from notesapp_list_accounts()`,
      );
      return rows.rows.map((row) => ({
        accountId: row.account_id,
        email: row.email,
        name: row.name,
        role: asInstallationRole(row.installation_role),
        state: asAccountState(row.state),
        createdAt: isoOf(row.created_at),
        lastActiveAt:
          row.last_active_at === null ? null : isoOf(row.last_active_at),
        usedBytes: BigInt(row.used_bytes),
        limitBytes: BigInt(row.limit_bytes),
        controls: accountControlsOf(row),
      }));
    },

    async setRole(accountId: string, role: InstallationRole): Promise<void> {
      assertUuid(accountId, 'the account');
      await client.query(
        'select notesapp_set_installation_role($1, $2::installation_role)',
        [accountId, role],
      );
    },

    async setState(accountId: string, state: AccountState): Promise<void> {
      assertUuid(accountId, 'the account');
      await client.query(
        'select notesapp_set_account_state($1, $2::account_state)',
        [accountId, state],
      );
    },

    async setLimit(accountId: string, limitBytes: bigint): Promise<void> {
      assertUuid(accountId, 'the account');
      await client.query('select notesapp_set_account_limit($1, $2::bigint)', [
        accountId,
        limitBytes.toString(),
      ]);
    },

    async setControls(accountId, revision, controls) {
      assertUuid(accountId, 'the account');
      return writeControls(client, accountId, revision, controls);
    },

    async remove(accountId: string): Promise<void> {
      assertUuid(accountId, 'the account');
      await client.query('select notesapp_remove_account($1)', [accountId]);
    },
  };
}
