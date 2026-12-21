import type {
  AccountTransaction,
  StoredInstallationSettings,
} from '@tidynotebook/core';
import type pg from 'pg';
import { accountChannels } from '../account-channels.ts';
import { accountConsent } from './account-consent.ts';
import { accountCredentials } from './account-credentials.ts';
import { accountOverview } from './account-overview.ts';
import { accountSettings, type TaskTimeZones } from './account-settings.ts';
import { accountWorkspaces } from './account-workspaces.ts';
import { readInstallationSettings } from './installation-settings.ts';

/** The reads and writes of one account. */
export function accountTransaction(
  client: pg.PoolClient,
  accountId: string,
  taskTimeZones: TaskTimeZones,
): AccountTransaction {
  return {
    ...accountCredentials(client),
    ...accountWorkspaces(client, accountId),
    ...accountOverview(client, accountId),
    ...accountSettings(client, accountId, taskTimeZones),
    ...accountConsent(client, accountId),
    channels: () => accountChannels(client, accountId),

    async setProfileName(name) {
      await client.query('select notesapp_set_profile_name($1)', [name]);
    },

    installationSettings(): Promise<StoredInstallationSettings> {
      return readInstallationSettings(client);
    },
  };
}
