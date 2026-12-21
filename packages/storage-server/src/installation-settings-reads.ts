/**
 * The settings row of the installation, as the server reads it with no
 * session, and the switches of its operator.
 */
import {
  featureSwitches,
  OperationalError,
  registrationPolicies,
  type DisabledFeatures,
  type FeatureSwitchStore,
  type InstallationSettingsReader,
  type RegistrationPolicy,
  type RegistrationStore,
  type StoredInstallationSettings,
} from '@tidynotebook/core';
import type pg from 'pg';
import {
  installationSettingsOf,
  type InstallationSettingsRow,
} from './installation-settings-row.ts';

type Run = <T>(run: (client: pg.PoolClient) => Promise<T>) => Promise<T>;

/** The one read of the settings row (record 0148). */
export async function readInstallationSettings(
  client: pg.PoolClient,
): Promise<StoredInstallationSettings> {
  const rows = await client.query<InstallationSettingsRow>(
    'select * from notesapp_installation_settings()',
  );
  const row = rows.rows[0];
  if (row === undefined)
    throw new OperationalError(
      'unexpected',
      'Tidy Notebook: the installation has no settings row.',
    );
  return installationSettingsOf(row);
}

/** Narrows a stored registration policy. An unexpected value is a defect. */
export function asRegistrationPolicy(value: string): RegistrationPolicy {
  const known = registrationPolicies.find((policy) => policy === value);
  if (known === undefined)
    throw new OperationalError(
      'unexpected',
      'Tidy Notebook: the settings hold an unknown registration policy.',
    );
  return known;
}

export function installationSettingsReads(
  withClient: Run,
  asOperator: Run,
): FeatureSwitchStore &
  InstallationSettingsReader &
  Pick<RegistrationStore, 'registrationPolicy'> {
  return {
    installationSettings: () => withClient(readInstallationSettings),

    registrationPolicy: () =>
      withClient(async (client) => {
        const { rows } = await client.query<{ policy: string }>(
          'select notesapp_registration_policy()::text as policy',
        );
        return asRegistrationPolicy(rows[0]?.policy ?? '');
      }),

    disabledFeatures: () =>
      withClient(async (client): Promise<DisabledFeatures> => {
        const { rows } = await client.query<{
          feature: string;
          reason: string;
          at: Date;
        }>(
          'select feature, reason, disabled_at as at from notesapp_disabled_features()',
        );
        return new Map(
          featureSwitches.flatMap((feature) =>
            rows
              .filter((row) => row.feature === feature)
              .map(({ reason, at }) => [feature, { reason, at }] as const),
          ),
        );
      }),

    operatorSwitchFeature: (feature, reason) =>
      asOperator(async (client) => {
        await client.query('select notesapp_switch_feature($1, $2)', [
          feature,
          reason,
        ]);
      }),
  };
}
