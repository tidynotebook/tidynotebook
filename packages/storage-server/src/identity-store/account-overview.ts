import {
  OperationalError,
  type AccountOwnStanding,
  type AccountTransaction,
} from '@tidynotebook/core';
import type pg from 'pg';
import {
  accountControlsColumns,
  accountControlsOf,
  type AccountControlsRow,
} from '../account-controls-row.ts';
import { queryBatch } from '../pool.ts';
import { uuidLiteral } from '../workspace-store/errors.ts';
import { consentOf, consentQuery } from './account-consent.ts';
import { accountSettingsOf, settingsQuery } from './account-settings-row.ts';
import { asInstallationRole } from './stored-values.ts';

type StandingRow = AccountControlsRow & {
  installation_role: string;
  used_bytes: string;
};

/** The query takes its account as `$1` or as a literal of `uuidLiteral`. */
const standingQuery = (account: string): string =>
  `select a.installation_role::text as installation_role,
          ${accountControlsColumns},
          coalesce((select sum(u.bytes_used)
                      from workspace_usage u
                      join memberships m on m.workspace_id = u.workspace_id
                     where m.account_id = a.id and m.role = 'owner'),
                   0)::text as used_bytes
     from accounts a where a.id = ${account}`;

function ownStandingOf(row: StandingRow | undefined): AccountOwnStanding {
  if (row === undefined)
    throw new OperationalError(
      'unexpected',
      'Tidy Notebook: the account of the transaction has no row.',
    );
  return {
    role: asInstallationRole(row.installation_role),
    usedBytes: BigInt(row.used_bytes),
    limitBytes: BigInt(row.limit_bytes),
    controls: accountControlsOf(row),
  };
}

/** The standing of the account, alone and with its settings and its consent. */
export function accountOverview(
  client: pg.PoolClient,
  accountId: string,
): Pick<AccountTransaction, 'standing' | 'overview'> {
  return {
    async standing(): Promise<AccountOwnStanding> {
      const rows = await client.query<StandingRow>(standingQuery('$1'), [
        accountId,
      ]);
      return ownStandingOf(rows.rows[0]);
    },

    async overview() {
      const account = uuidLiteral(accountId, 'the account');
      const [settings, standing, consent] = await queryBatch(client, [
        settingsQuery(`${account}::uuid`),
        standingQuery(account),
        consentQuery(account),
      ]);
      return {
        settings: accountSettingsOf(settings?.rows[0], accountId),
        standing: ownStandingOf(standing?.rows[0]),
        consent: consentOf(consent?.rows[0]),
      };
    },
  };
}
