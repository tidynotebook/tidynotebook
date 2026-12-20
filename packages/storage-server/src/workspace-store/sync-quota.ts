import type pg from 'pg';
import { OperationalError } from '@tidynotebook/core';

/**
 * Bytes charged for the metadata of one accepted revision.
 *
 * The charge covers the revision row, its parent rows, its incremental sync
 * record, and its entry in the stored mutation receipt, which repeats the
 * accepted record so a retry can be answered without a read.
 */
const revisionOverheadBytes = 1024n;

/** Bytes charged for one retained mutation receipt. */
const receiptOverheadBytes = 512n;

/**
 * Quota headroom that only a control operation may use.
 *
 * A changeset that adds no new content is a control operation: a deletion, a
 * rename, or a restore of content that the workspace already holds. Such an
 * operation may use the whole limit of the owner account, so a full account
 * stays manageable. A changeset that adds content must fit below the limit
 * minus this reserve, so the headroom cannot be consumed by new content
 * (record 0112).
 */
export const contentWriteReserveBytes = 1n << 20n;

/**
 * The bytes that `changesets` changesets of `revisions` new revisions and
 * `contentBytes` new content charge to the owner, by the rule of the write
 * below. An import reads it to check the room of the owner before its first
 * commit (record 0170).
 */
export function writeChargeBytes(
  contentBytes: bigint,
  revisions: number,
  changesets: number,
): bigint {
  return (
    contentBytes +
    BigInt(revisions) * revisionOverheadBytes +
    BigInt(changesets) * receiptOverheadBytes
  );
}

/** The room of the account that owns the workspace, in bytes. */
export type OwnerUsage = {
  readonly active: boolean;
  readonly bytesUsed: bigint;
  readonly limitBytes: bigint;
  readonly textBytes: bigint;
  readonly textLimitBytes: bigint | null;
};

/**
 * Reads the usage of the owner.
 *
 * The limit belongs to the account that owns the workspace, and the owner
 * pays for every workspace it owns (record 0112). The read takes the lock of
 * that account after the workspace lock this transaction holds, so two writes
 * to two workspaces of one owner check the sum one after the other.
 */
export async function ownerUsage(
  client: pg.PoolClient,
  workspaceId: string,
): Promise<OwnerUsage> {
  const rows = await client.query<{
    used_bytes: string;
    limit_bytes: string;
    text_bytes: string;
    text_limit_bytes: string | null;
    standing: string;
  }>(
    `select used_bytes, limit_bytes, text_bytes, text_limit_bytes, standing
       from notesapp_account_usage($1)`,
    [workspaceId],
  );
  const row = rows.rows[0];
  if (row === undefined) {
    throw new OperationalError(
      'unexpected',
      'Tidy Notebook: the workspace has no owner account.',
    );
  }
  return {
    active: row.standing === 'active',
    bytesUsed: BigInt(row.used_bytes),
    limitBytes: BigInt(row.limit_bytes),
    textBytes: BigInt(row.text_bytes),
    textLimitBytes:
      row.text_limit_bytes === null ? null : BigInt(row.text_limit_bytes),
  };
}

/** Whether a write passes the limits of the owner, less `reserve`. */
export function passesLimit(
  usage: OwnerUsage,
  addedBytes: bigint,
  textBytes: bigint,
  reserve: bigint,
): boolean {
  return (
    usage.bytesUsed + addedBytes > usage.limitBytes - reserve ||
    (usage.textLimitBytes !== null &&
      usage.textBytes + textBytes > usage.textLimitBytes - reserve)
  );
}
