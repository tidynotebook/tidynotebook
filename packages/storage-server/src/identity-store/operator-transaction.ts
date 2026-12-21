import {
  OperationalError,
  type AccountEvent,
  type AccountEventKind,
  type OperatorAccountRecord,
  type OperatorRemoval,
  type OperatorTotals,
  type OperatorTransaction,
} from '@tidynotebook/core';
import type pg from 'pg';
import { postgresFailure } from '../workspace-store/errors.ts';
import { readAccountControls, writeControls } from './account-controls.ts';
import { hostedPlanWrites } from './hosted-plan.ts';
import { assertUuid, isoOf } from './stored-values.ts';

/** The kinds of an account event, in the order of the enum. */
const eventKinds: readonly AccountEventKind[] = [
  'made',
  'verified',
  'removed',
  'workspace_member_added',
  'workspace_member_removed',
];

/** Narrows a stored event kind. An unexpected value is a defect. */
function asEventKind(value: string): AccountEventKind {
  const known = eventKinds.find((kind) => kind === value);
  if (known === undefined)
    throw new OperationalError(
      'unexpected',
      'Tidy Notebook: an account event holds an unknown kind.',
    );
  return known;
}

/** The reads and writes of the operator API (record 0190). */
export function operatorTransaction(
  client: pg.PoolClient,
): OperatorTransaction {
  return {
    ...hostedPlanWrites(client),
    async findAccount(email: string): Promise<string | null> {
      const rows = await client.query<{ account: string | null }>(
        'select notesapp_operator_find_account($1) as account',
        [email],
      );
      return rows.rows[0]?.account ?? null;
    },

    async account(
      accountId: string,
      month: string,
    ): Promise<OperatorAccountRecord | null> {
      assertUuid(accountId, 'the account');
      return readAccountControls(client, accountId, month);
    },

    async setControls(accountId, revision, controls) {
      assertUuid(accountId, 'the account');
      return writeControls(client, accountId, revision, controls);
    },

    async remove(accountId: string): Promise<OperatorRemoval> {
      assertUuid(accountId, 'the account');
      // The refusal of the last administrator and of an unknown account
      // are answers, so the statement runs in a savepoint and the
      // transaction stays usable after it.
      await client.query('savepoint operator_removal');
      try {
        await client.query('select notesapp_remove_account($1)', [accountId]);
        await client.query('release savepoint operator_removal');
        return 'removed';
      } catch (error: unknown) {
        await client.query('rollback to savepoint operator_removal');
        const failure = postgresFailure(error);
        if (failure?.code === 'NA002') return 'last_administrator';
        if (failure?.code === 'P0002') return 'missing';
        throw error;
      }
    },

    async totals(month: string): Promise<OperatorTotals> {
      const rows = await client.query<{
        published_transfer_bytes: string;
        download_bytes: string;
        object_writes: string;
        object_reads: string;
      }>(
        `select published_transfer_bytes::text as published_transfer_bytes,
                  download_bytes::text as download_bytes,
                  object_writes::text as object_writes,
                  object_reads::text as object_reads
             from notesapp_operator_totals($1::date)`,
        [`${month}-01`],
      );
      const row = rows.rows[0];
      return {
        month,
        publishedTransferBytes: BigInt(row?.published_transfer_bytes ?? '0'),
        downloadBytes: BigInt(row?.download_bytes ?? '0'),
        objectWrites: BigInt(row?.object_writes ?? '0'),
        objectReads: BigInt(row?.object_reads ?? '0'),
      };
    },

    async events(
      after: number,
      limit: number,
    ): Promise<readonly AccountEvent[]> {
      const rows = await client.query<{
        cursor: string;
        account_id: string;
        kind: string;
        occurred_at: Date;
        owner_account_id: string | null;
        member_account_id: string | null;
        workspace_id: string | null;
        owner_workspace_memberships: number | null;
      }>(
        `select cursor::text as cursor, account_id, kind, occurred_at,
              owner_account_id, member_account_id, workspace_id, owner_workspace_memberships
             from notesapp_operator_account_events($1::bigint, $2)`,
        [String(after), limit],
      );
      return rows.rows.map((row) => ({
        cursor: Number(row.cursor),
        accountId: row.account_id,
        kind: asEventKind(row.kind),
        occurredAt: isoOf(row.occurred_at),
        ...(row.owner_account_id === null ||
        row.member_account_id === null ||
        row.workspace_id === null ||
        row.owner_workspace_memberships === null
          ? {}
          : {
              ownerAccountId: row.owner_account_id,
              memberAccountId: row.member_account_id,
              workspaceId: row.workspace_id,
              ownerWorkspaceMemberships: row.owner_workspace_memberships,
            }),
      }));
    },

    async redeemHandoff(tokenDigest: string) {
      const rows = await client.query<{
        account_id: string;
        email: string | null;
      }>('select account_id, email from notesapp_redeem_handoff($1)', [
        tokenDigest,
      ]);
      const row = rows.rows[0];
      return row === undefined
        ? null
        : { accountId: row.account_id, email: row.email };
    },
  };
}
