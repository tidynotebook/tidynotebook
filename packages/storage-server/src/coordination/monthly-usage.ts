import { monthFirstDay, type MonthlyUsageStore } from '@tidynotebook/core';
import type pg from 'pg';
import { setQueryWorkload } from '../pool.ts';
import { storedUsageOf, usageArrays, usageSubjectOf } from '../usage-rows.ts';
import { operational } from '../workspace-store/errors.ts';
import type { CoordinationQuery } from './queries.ts';

/** The counts of each month (record 0193). */
export function monthlyUsage(
  pool: pg.Pool,
  query: CoordinationQuery,
): MonthlyUsageStore {
  return {
    async addUsage(entries) {
      if (entries.length === 0) return;
      const client = await pool.connect().catch((error: unknown) => {
        throw operational(error);
      });
      let discard = false;
      try {
        await client.query('begin');
        await setQueryWorkload(client, 'usageWrite');
        await client.query(
          `select notesapp_add_monthly_usage($1::date[], $2::uuid[],
            $3::bigint[], $4::bigint[], $5::bigint[], $6::bigint[])`,
          [...usageArrays(entries)],
        );
        await client.query('commit');
      } catch (error) {
        await client.query('rollback').catch(() => {
          discard = true;
        });
        throw operational(error);
      } finally {
        client.release(discard);
      }
    },

    async usageSubject(key) {
      const result = await query<Record<string, unknown>>(
        `select account_id, published_transfer_limit_bytes::text
            as published_transfer_limit_bytes,
          download_limit_bytes::text as download_limit_bytes
          from notesapp_usage_subject($1, $2)`,
        'accountId' in key ? [key.accountId, null] : [null, key.workspaceId],
      );
      return usageSubjectOf(result.rows[0]);
    },

    async storedUsage(month, accountId) {
      const result = await query<Record<string, unknown>>(
        `select account_published_transfer_bytes::text
            as account_published_transfer_bytes,
          account_download_bytes::text as account_download_bytes,
          account_object_writes::text as account_object_writes,
          account_object_reads::text as account_object_reads,
          installation_published_transfer_bytes::text
            as installation_published_transfer_bytes,
          installation_download_bytes::text as installation_download_bytes,
          installation_object_writes::text as installation_object_writes,
          installation_object_reads::text as installation_object_reads
          from notesapp_stored_usage($1::date, $2)`,
        [monthFirstDay(month), accountId],
      );
      return storedUsageOf(result.rows[0]);
    },
  };
}
