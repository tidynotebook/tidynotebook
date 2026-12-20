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
