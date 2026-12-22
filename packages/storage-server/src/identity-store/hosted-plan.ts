/** The hosted plan of an account and the one writer that may set it. */
import {
  OperationalError,
  type HostedPlanStore,
  type HostedPlanUsage,
  type OperatorTransaction,
} from '@tidynotebook/core';
import type pg from 'pg';
import {
  accountControlsColumns,
  accountControlsOf,
  controlsParameters,
  type AccountControlsRow,
} from '../account-controls-row.ts';
import { collaborationTransaction } from '../collaboration-store.ts';
import { asInstallationRole, assertUuid } from './stored-values.ts';
import type { IdentityTransactions } from './transactions.ts';

async function readHostedPlanUsage(
  client: pg.PoolClient,
  accountId: string,
): Promise<HostedPlanUsage | null> {
  const { rows } = await client.query<
    AccountControlsRow & {
      installation_role: string;
      plan: unknown;
      owned_workspaces: number;
      first_workspace: string | null;
      used_bytes: string;
      text_bytes: string;
    }
  >(
    `select ${accountControlsColumns}, a.installation_role,
              case when a.hosted_plan->>'controlsRevision' = a.controls_revision::text
                   then a.hosted_plan->'plan' end as plan,
              owned.count as owned_workspaces, owned.first_workspace,
              owned.used_bytes, owned.text_bytes
         from accounts a
         cross join lateral (
           select count(*)::integer as count, min(m.workspace_id::text) as first_workspace,
                  coalesce(sum(u.bytes_used), 0)::text as used_bytes,
                  coalesce(sum(u.text_bytes), 0)::text as text_bytes
             from memberships m left join workspace_usage u using (workspace_id)
             where m.account_id = a.id and m.role = 'owner'
         ) owned
         where a.id = $1 and a.removed_at is null and a.state = 'enabled'`,
    [accountId],
  );
  const row = rows[0];
  if (row === undefined) return null;
  const controls = accountControlsOf(row);
  const seats =
    row.first_workspace !== null && controls.memberLimit !== null
      ? (
          await collaborationTransaction(
            client,
            row.first_workspace,
          ).seatPreview([], false)
        ).seats
      : null;
  return {
    role: asInstallationRole(row.installation_role),
    plan: row.plan,
    controls,
    usedBytes: BigInt(row.used_bytes),
    textBytes: BigInt(row.text_bytes),
    ownedWorkspaces: row.owned_workspaces,
    seats,
  };
}

/** The writes of the hosted plan, for the operator API. */
export function hostedPlanWrites(
  client: pg.PoolClient,
): Pick<
  OperatorTransaction,
  | 'readHostedPlanWriter'
  | 'claimHostedPlanWriter'
  | 'releaseHostedPlanWriter'
  | 'acceptsHostedPlanWriter'
  | 'setHostedPlan'
> {
  return {
    async readHostedPlanWriter() {
      const { rows } = await client.query(
        'select active, writer_epoch::text as epoch from public.notesapp_operator_hosted_plan_writer() /* not null: active */',
      );
      const state = rows[0];
      if (state === undefined) return null;
      return {
        active: state.active,
        writerEpoch: state.epoch === null ? null : Number(state.epoch),
      };
    },

    async claimHostedPlanWriter() {
      const { rows } = await client.query(
        'select public.notesapp_claim_hosted_plan_writer()::text as epoch',
      );
      const epoch = Number(rows[0]?.epoch);
      if (!Number.isSafeInteger(epoch) || epoch < 1)
        throw new OperationalError(
          'unexpected',
          'Tidy Notebook: the hosted plan writer returned an invalid epoch.',
        );
      return epoch;
    },

    async releaseHostedPlanWriter(writerEpoch, reason) {
      const { rows } = await client.query(
        'select public.notesapp_release_hosted_plan_writer($1, $2) as released',
        [writerEpoch, reason],
      );
      return rows[0]?.released === true;
    },

    async acceptsHostedPlanWriter(writerEpoch) {
      const { rows } = await client.query(
        'select public.notesapp_accepts_hosted_plan_writer($1) as accepted /* not null: accepted */',
        [writerEpoch ?? null],
      );
      return rows[0]?.accepted === true;
    },

    async setHostedPlan(accountId, revision, display, controls) {
      assertUuid(accountId, 'the account');
      const parameters =
        controls === null
          ? ([
              revision,
              null,
              null,
              null,
              null,
              null,
              null,
              null,
              null,
              null,
              null,
            ] as const)
          : controlsParameters(revision, controls);
      const { rows } = await client.query(
        `select notesapp_set_hosted_plan($1, $2::bigint, $3::account_standing,
            $4::timestamptz, $5::bigint, $6::bigint, $7::bigint, $8::bigint,
            $9, $10, $11::integer, $12::jsonb, $13::bigint, $14::jsonb, $15::bigint) as outcome /* not null: outcome */`,
        [
          accountId,
          ...parameters,
          display.sourceRevision,
          JSON.stringify(display.plan),
          display.writerEpoch ?? null,
        ],
      );
      const outcome = rows[0]?.outcome;
      if (
        outcome === 'written' ||
        outcome === 'changed' ||
        outcome === 'writer_fenced' ||
        outcome === 'missing' ||
        outcome === 'scheduled_removal_disabled'
      )
        return outcome;
      throw new OperationalError(
        'unexpected',
        'Tidy Notebook: the hosted plan write answered no known outcome.',
      );
    },
  };
}

/** The reads of the hosted plan, for the account that holds it. */
export function hostedPlanStore({
  inTransaction,
}: IdentityTransactions): HostedPlanStore {
  return {
    hostedPlan(actor, revision) {
      return inTransaction(
        actor.accountId,
        null,
        async (client) => {
          const { rows } = await client.query<{ plan: unknown }>(
            `select hosted_plan->'plan' as plan from accounts
            where id = $1 and controls_revision = $2
              and hosted_plan->>'controlsRevision' = controls_revision::text
              and removed_at is null and state = 'enabled' and installation_role = 'member'`,
            [actor.accountId, revision],
          );
          return rows[0]?.plan ?? null;
        },
        'read',
      );
    },

    hostedPlanUsage(actor) {
      return inTransaction(
        actor.accountId,
        null,
        (client) => readHostedPlanUsage(client, actor.accountId),
        'read',
      );
    },
  };
}
