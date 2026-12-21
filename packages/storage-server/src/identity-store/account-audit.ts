import { randomUUID } from 'node:crypto';
import type pg from 'pg';

/** Appends one content free record to the audit trail of one account. */
export async function writeAccountAudit(
  client: pg.PoolClient,
  accountId: string,
  input: {
    readonly action: string;
    readonly targetKind: string;
    readonly targetId: string | null;
  },
): Promise<void> {
  await client.query(
    `insert into account_audit_events
         (id, account_id, action, target_kind, target_id)
       values ($1, $2, $3, $4, $5)`,
    [randomUUID(), accountId, input.action, input.targetKind, input.targetId],
  );
}
