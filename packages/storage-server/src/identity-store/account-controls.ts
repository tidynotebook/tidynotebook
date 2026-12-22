import {
  OperationalError,
  type AccountControls,
  type ControlsWrite,
  type OperatorAccountRecord,
} from '@tidynotebook/core';
import type pg from 'pg';
import {
  accountControlsOf,
  controlsParameters,
  type AccountControlsRow,
} from '../account-controls-row.ts';
import { asAccountState, asInstallationRole, isoOf } from './stored-values.ts';

/**
 * One account with its controls and its usage of one month, for an
 * administrator or the operator, or `null`.
 */
export async function readAccountControls(
  client: pg.PoolClient,
  accountId: string,
  month: string,
): Promise<OperatorAccountRecord | null> {
  const rows = await client.query<
    AccountControlsRow & {
      account_id: string;
      email: string | null;
      installation_role: string;
      state: string;
      created_at: Date;
      hosted_plan_controls_source_revision: string | null;
      used_bytes: string;
      text_bytes: string;
      published_transfer_bytes: string;
      download_bytes: string;
    }
  >(
    `select c.account_id, c.email, c.installation_role, c.state,
              public.notesapp_operator_hosted_plan_controls_source_revision(c.account_id)::text
                as hosted_plan_controls_source_revision,
              c.created_at, c.standing, c.trial_ends_at, c.trial_ended_at, c.trial_state,
              c.removal_at, c.limit_bytes::text as limit_bytes,
              c.text_limit_bytes::text as text_limit_bytes,
              c.published_transfer_limit_bytes::text
                as published_transfer_limit_bytes,
              c.download_limit_bytes::text as download_limit_bytes,
              c.teams, c.collaboration, notesapp_account_member_limit(c.account_id) as member_limit,
              notesapp_account_plan_limits(c.account_id) as plan_limits,
              c.controls_revision::text as controls_revision,
              c.used_bytes::text as used_bytes,
              c.text_bytes::text as text_bytes,
              c.published_transfer_bytes::text as published_transfer_bytes,
              c.download_bytes::text as download_bytes
         from notesapp_account_controls($1, $2::date) c`,
    [accountId, `${month}-01`],
  );
  const row = rows.rows[0];
  if (row === undefined) return null;
  return {
    accountId: row.account_id,
    email: row.email,
    role: asInstallationRole(row.installation_role),
    state: asAccountState(row.state),
    createdAt: isoOf(row.created_at),
    controls: accountControlsOf(row),
    ...(row.hosted_plan_controls_source_revision === null
      ? {}
      : {
          hostedPlanControlsSourceRevision: Number(
            row.hosted_plan_controls_source_revision,
          ),
        }),
    usage: {
      usedBytes: BigInt(row.used_bytes),
      textBytes: BigInt(row.text_bytes),
      month,
      publishedTransferBytes: BigInt(row.published_transfer_bytes),
      downloadBytes: BigInt(row.download_bytes),
    },
  };
}

/**
 * Writes every control of one account with the revision that the writer
 * read. The function refuses a caller that is neither an administrator nor
 * the operator.
 */
export async function writeControls(
  client: pg.PoolClient,
  accountId: string,
  revision: number,
  controls: AccountControls,
): Promise<ControlsWrite> {
  const rows = await client.query(
    `select notesapp_set_account_controls($1, $2::bigint,
         $3::account_standing, $4::timestamptz, $5::bigint, $6::bigint,
         $7::bigint, $8::bigint, $9, $10, $11::integer, $12::jsonb) as outcome /* not null: outcome */`,
    [accountId, ...controlsParameters(revision, controls)],
  );
  const outcome = rows.rows[0]?.outcome;
  if (
    outcome === 'written' ||
    outcome === 'changed' ||
    outcome === 'missing' ||
    outcome === 'scheduled_removal_disabled'
  )
    return outcome;
  throw new OperationalError(
    'unexpected',
    'Tidy Notebook: the write of the controls answered no known outcome.',
  );
}
