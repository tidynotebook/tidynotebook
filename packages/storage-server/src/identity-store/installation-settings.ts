/**
 * The settings row of the installation: the reads of the server with no
 * session, the switches of its operator, and the writes of an administrator.
 */
import {
  featureSwitches,
  OperationalError,
  registrationPolicies,
  type DisabledFeatures,
  type FeatureSwitchStore,
  type InstallationSettingsReader,
  type InstallationTransaction,
  type RegistrationPolicy,
  type RegistrationStore,
  type StoredInstallationSettings,
  type StoredLegalDocument,
  type StoredMailSettings,
} from '@tidynotebook/core';
import type pg from 'pg';
import {
  installationSettingsOf,
  type InstallationSettingsRow,
} from '../installation-settings-row.ts';
import type { IdentityTransactions } from './transactions.ts';

export type InstallationSettingsReads = FeatureSwitchStore &
  InstallationSettingsReader &
  Pick<RegistrationStore, 'registrationPolicy'>;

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
function asRegistrationPolicy(value: string): RegistrationPolicy {
  const known = registrationPolicies.find((policy) => policy === value);
  if (known === undefined)
    throw new OperationalError(
      'unexpected',
      'Tidy Notebook: the settings hold an unknown registration policy.',
    );
  return known;
}

export function installationSettingsReads({
  withClient,
  asOperator,
}: IdentityTransactions): InstallationSettingsReads {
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

/** The settings of the installation, for an administrator. */
export function installationSettings(
  client: pg.PoolClient,
): Pick<
  InstallationTransaction,
  | 'registrationPolicy'
  | 'setRegistrationPolicy'
  | 'settings'
  | 'setMailSettings'
  | 'setLegalDocument'
> {
  return {
    async registrationPolicy(): Promise<RegistrationPolicy> {
      const rows = await client.query<{ policy: string }>(
        'select notesapp_registration_policy()::text as policy',
      );
      return asRegistrationPolicy(rows.rows[0]?.policy ?? 'invitation');
    },

    async setRegistrationPolicy(policy: RegistrationPolicy): Promise<void> {
      await client.query(
        'select notesapp_set_registration_policy($1::registration_policy)',
        [policy],
      );
    },

    settings(): Promise<StoredInstallationSettings> {
      return readInstallationSettings(client);
    },

    async setMailSettings(mail: StoredMailSettings | null): Promise<void> {
      await client.query(
        'select notesapp_set_mail_settings($1, $2, $3::mail_security, $4, $5, $6)',
        [
          mail?.host ?? null,
          mail?.port ?? null,
          mail?.security ?? null,
          mail?.username ?? null,
          mail?.passwordSealed ?? null,
          mail?.sender ?? null,
        ],
      );
    },

    async setLegalDocument(
      name: 'terms' | 'privacy',
      document: StoredLegalDocument | null,
    ): Promise<void> {
      await client.query(
        'select notesapp_set_legal_document($1, $2::legal_document_kind, $3, $4, $5)',
        [
          name,
          document?.kind ?? null,
          document?.kind === 'text' ? document.text : null,
          document?.kind === 'address' ? document.url : null,
          document?.version ?? null,
        ],
      );
    },
  };
}
