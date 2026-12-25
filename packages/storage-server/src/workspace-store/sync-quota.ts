import type { AcceptedInput, Result } from '@tidynotebook/core';
import { fail, ok, OperationalError } from '@tidynotebook/core';
import type pg from 'pg';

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
 * minus this reserve, so the headroom cannot be consumed by new content.
 */
export const contentWriteReserveBytes = 1n << 20n;

/**
 * The bytes that `changesets` changesets of `revisions` new revisions and
 * `contentBytes` new content charge to the owner, by the rule of the write
 * below. An import reads it to check the room of the owner before its first
 * commit.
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

/** The bytes that one changeset adds, and what it does to its files. */
export type WriteCharge = {
  readonly contentBytes: bigint;
  readonly addedBytes: bigint;
  readonly attachmentBytes: bigint;
  /** Whether the server knew each file of the changeset, and none was deleted. */
  readonly everyFileLives: boolean;
};

/**
 * Charges the owner of the workspace for one changeset, or refuses it.
 *
 * The limit belongs to the account that owns the workspace, and the owner
 * pays for every workspace it owns. The read takes the lock of that account
 * after the workspace lock this transaction holds, so two writes to two
 * workspaces of one owner check the sum one after the other.
 */
export async function chargeOwner(
  client: pg.PoolClient,
  workspaceId: string,
  input: Pick<AcceptedInput, 'revisions' | 'tagRename'>,
  { contentBytes, addedBytes, attachmentBytes, everyFileLives }: WriteCharge,
): Promise<Result<void>> {
  const textBytes = addedBytes - attachmentBytes;
  const usageRows = await client.query(
    `select used_bytes, limit_bytes, text_bytes, text_limit_bytes, standing
       from notesapp_account_usage($1) /* not null: used_bytes, limit_bytes, text_bytes, standing */`,
    [workspaceId],
  );
  const usage = usageRows.rows[0];
  if (usage === undefined) {
    throw new OperationalError(
      'unexpected',
      'Tidy Notebook: the workspace has no owner account.',
    );
  }
  // A locked owner writes nothing, whoever sends the write, and the function
  // below refuses the same write again.
  if (usage.standing !== 'active') return fail('account_locked');
  // Only a changeset that deletes every file it touches and adds no content
  // byte may use the control reserve. A deletion that carried new content
  // would otherwise reach the reserved capacity through a disguised write, and
  // the reserve exists so that a full workspace can still be managed by
  // operations that add nothing. Reusing a stored digest is not enough on its
  // own either: the revision rows and the receipt still grow the retained
  // bytes, so a changeset that keeps a file alive must fit under the reserve
  // line like any other write.
  const control =
    contentBytes === 0n &&
    input.revisions.every((revision) => revision.deleted);
  const reserve = control ? 0n : contentWriteReserveBytes;
  const aboveQuota =
    BigInt(usage.used_bytes) + addedBytes >
      BigInt(usage.limit_bytes) - reserve ||
    (usage.text_limit_bytes !== null &&
      BigInt(usage.text_bytes) + textBytes >
        BigInt(usage.text_limit_bytes) - reserve);
  const { tagRename } = input;
  if (aboveQuota && tagRename?.action === 'undo') {
    const { rows } = await client.query(
      `select notesapp_use_undo_room($1, $2, $3::bigint) as used
         /* not null: used */`,
      [workspaceId, tagRename.renameId, textBytes.toString()],
    );
    return rows[0]?.used === true ? ok(undefined) : fail('tag_rename_storage');
  }
  let reclaiming = false;
  if (aboveQuota) {
    const check = await client.query(
      'select notesapp_allows_quota_cleanup($1) as enabled',
      [workspaceId],
    );
    const managed = check.rows[0]?.enabled === true;
    const files = new Set(input.revisions.map(({ fileId }) => fileId));
    reclaiming =
      managed &&
      control &&
      textBytes <= contentWriteReserveBytes &&
      everyFileLives &&
      input.revisions.length === files.size;
    if (!reclaiming) return fail(managed ? 'managed_quota' : 'quota');
  }
  // The runtime role holds no UPDATE right on the usage or the cursor record,
  // so both changes go through a membership checked function of the schema
  // owner. A member can therefore not raise its own quota or reset the commit
  // order.
  await client.query(
    reclaiming
      ? 'select notesapp_add_usage($1, $2::bigint, $3::bigint, true)'
      : 'select notesapp_add_usage($1, $2::bigint, $3::bigint)',
    [workspaceId, textBytes.toString(), attachmentBytes.toString()],
  );
  if (tagRename?.action === 'rename')
    await client.query('select notesapp_add_undo_room($1, $2, $3::bigint)', [
      workspaceId,
      tagRename.renameId,
      textBytes.toString(),
    ]);
  return ok(undefined);
}
