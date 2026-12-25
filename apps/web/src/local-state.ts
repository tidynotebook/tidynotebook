import type { WorkspaceFileSummary } from '@tidynotebook/api-client';
import type { LocalFileSummary } from '@tidynotebook/sync';

/** Merges remote accepted metadata with newer local working state. */
export function mergeFileSummaries(
  remote: readonly WorkspaceFileSummary[],
  local: readonly LocalFileSummary[],
): readonly WorkspaceFileSummary[] {
  const merged = new Map<string, WorkspaceFileSummary>(
    remote.map((file) => [file.fileId, file]),
  );
  for (const file of local) {
    if (file.deleted) {
      merged.delete(file.fileId);
      continue;
    }
    const accepted = merged.get(file.fileId);
    // The listing and this device describe the same accepted revision, and
    // nothing of this device waits to be sent. The listing then states when
    // that revision was saved, while the local row states only when this
    // device received it, which a snapshot sets to one instant for every
    // note. The saved instant is the one a person reads.
    if (
      accepted !== undefined &&
      !file.localOnly &&
      file.localHeadRevisionId === file.acceptedHeadRevisionId &&
      file.acceptedHeadRevisionId === accepted.headRevisionId
    )
      continue;
    const localTimestamp = Date.parse(file.updatedAt);
    const remoteTimestamp =
      accepted === undefined
        ? Number.NEGATIVE_INFINITY
        : Date.parse(accepted.updatedAt);
    const localIsNewer =
      file.localOnly ||
      file.localHeadRevisionId !== file.acceptedHeadRevisionId ||
      accepted === undefined ||
      localTimestamp > remoteTimestamp;
    merged.set(file.fileId, {
      fileId: file.fileId,
      path: localIsNewer ? file.path : (accepted?.path ?? file.path),
      kind: file.kind,
      headRevisionId: accepted?.headRevisionId ?? file.acceptedHeadRevisionId,
      // The server owns the creation instant. A file that the server does
      // not know yet was created on this device, so its earliest known
      // instant is the local one.
      createdAt: accepted?.createdAt ?? file.updatedAt,
      updatedAt:
        localIsNewer || accepted === undefined
          ? file.updatedAt
          : accepted.updatedAt,
    });
  }
  return [...merged.values()].sort((left, right) =>
    left.path < right.path ? -1 : left.path > right.path ? 1 : 0,
  );
}
