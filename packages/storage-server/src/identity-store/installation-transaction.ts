import type { InstallationTransaction } from '@tidynotebook/core';
import type pg from 'pg';
import { installationAccounts } from './installation-accounts.ts';
import { installationReports } from './installation-reports.ts';
import { installationSettings } from './installation-settings.ts';
import { installationInvitations } from './invitations.ts';

/** The administration of the installation. */
export function installationTransaction(
  client: pg.PoolClient,
): InstallationTransaction {
  return {
    ...installationAccounts(client),
    ...installationInvitations(client),
    ...installationReports(client),
    ...installationSettings(client),
  };
}
