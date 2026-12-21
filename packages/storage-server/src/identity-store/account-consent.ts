import type {
  AccountTransaction,
  ConsentRecord,
  ConsentVersions,
} from '@tidynotebook/core';
import type pg from 'pg';
import { isoOf } from './stored-values.ts';

type ConsentRow = {
  terms_version: string;
  privacy_version: string;
  accepted_at: Date;
};

/** The query takes its account as `$1` or as a literal of `uuidLiteral`. */
export const consentQuery = (account: string): string =>
  `select terms_version, privacy_version, accepted_at
     from account_consents where account_id = ${account}`;

export function consentOf(row: ConsentRow | undefined): ConsentRecord | null {
  return row === undefined
    ? null
    : {
        termsVersion: row.terms_version,
        privacyVersion: row.privacy_version,
        acceptedAt: isoOf(row.accepted_at),
      };
}

/** The legal documents that the account accepted. */
export function accountConsent(
  client: pg.PoolClient,
  accountId: string,
): Pick<
  AccountTransaction,
  'consent' | 'recordConsent' | 'lockConsent' | 'replaceConsent'
> {
  return {
    async consent(): Promise<ConsentRecord | null> {
      const rows = await client.query<ConsentRow>(consentQuery('$1'), [
        accountId,
      ]);
      return consentOf(rows.rows[0]);
    },

    async recordConsent(versions: ConsentVersions): Promise<void> {
      await client.query(
        `insert into account_consents
             (account_id, terms_version, privacy_version, accepted_at)
             values ($1, $2, $3, now())
           on conflict (account_id)
             do update set terms_version = excluded.terms_version,
                           privacy_version = excluded.privacy_version,
                           accepted_at = now()`,
        [accountId, versions.termsVersion, versions.privacyVersion],
      );
    },

    async lockConsent(): Promise<ConsentRecord | null> {
      const rows = await client.query<{
        terms_version: string;
        privacy_version: string;
        accepted_at: Date;
      }>(
        `select terms_version, privacy_version, accepted_at
             from account_consents where account_id = $1 for update`,
        [accountId],
      );
      const row = rows.rows[0];
      return row === undefined
        ? null
        : {
            termsVersion: row.terms_version,
            privacyVersion: row.privacy_version,
            acceptedAt: isoOf(row.accepted_at),
          };
    },

    async replaceConsent(
      expected: ConsentVersions | null,
      versions: ConsentVersions,
    ): Promise<boolean> {
      const rows =
        expected === null
          ? await client.query(
              `insert into account_consents
                   (account_id, terms_version, privacy_version, accepted_at)
                   values ($1, $2, $3, now())
                 on conflict (account_id) do nothing
                 returning account_id`,
              [accountId, versions.termsVersion, versions.privacyVersion],
            )
          : await client.query(
              `update account_consents
                    set terms_version = $2, privacy_version = $3,
                        accepted_at = now()
                  where account_id = $1 and terms_version = $4
                    and privacy_version = $5
                  returning account_id`,
              [
                accountId,
                versions.termsVersion,
                versions.privacyVersion,
                expected.termsVersion,
                expected.privacyVersion,
              ],
            );
      return rows.rows.length === 1;
    },
  };
}
