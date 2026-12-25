/**
 * The refresh of the note list when a person comes back to the page.
 *
 * The full list of a large workspace is many requests. The feed already brings
 * each change to this device, so a list that is on the screen needs only the
 * dates of the changed notes, which the feed does not carry.
 *
 * The refresh answers `null` when it cannot prove that its list is the list of
 * the server. The caller then reads the full list.
 */
import type { WorkspaceFileSummary } from '@tidynotebook/api-client';
import type { LocalFileSummary } from '@tidynotebook/sync';
import type { FilePageResult } from './file-load.ts';

/** How long the refresh waits for the feed. */
export const feedWaitMs = 4000;

/** How often the refresh asks whether the feed answered. */
const feedPollMs = 250;

/** The most changed notes that the refresh reads. The full list reads more. */
const maxChangedNotes = 400;

/** A list of the server, and the position of the feed that it includes. */
export type RefreshedList = {
  readonly files: readonly WorkspaceFileSummary[];
  /** `null` when the position is not known. */
  readonly cursor: string | null;
};

export type ListRefreshPorts = {
  /** When the last read of the feed that found no more changes started. */
  readonly readCurrentAt: () => Promise<string | null>;
  readonly readCursor: () => Promise<string | null>;
  readonly readDevice: () => Promise<readonly LocalFileSummary[]>;
  /** Reads the files that changed last, the newest first. */
  readonly readNewest: (
    limit: number,
  ) => Promise<FilePageResult<WorkspaceFileSummary>>;
  /** Asks the tab that reads the feed for a pass. */
  readonly requestPull: () => void;
  readonly wait: (ms: number) => Promise<void>;
};

/** Whether a read of the feed that started after `since` found no more. */
async function feedIsCurrent(
  since: number,
  ports: ListRefreshPorts,
): Promise<boolean> {
  for (let waited = 0; ; waited += feedPollMs) {
    const currentAt = await ports.readCurrentAt();
    if (currentAt !== null && Date.parse(currentAt) >= since) return true;
    if (waited >= feedWaitMs) return false;
    // The engine of this tab hears the return too. Another tab can read the
    // feed for this one, and it does not know that a person came back here.
    if (waited === feedPollMs) ports.requestPull();
    await ports.wait(feedPollMs);
  }
}

/**
 * The list with the changes since it was read, or `null` when only the full
 * list can tell. `since` is the instant of the return to the page.
 */
export async function refreshList(
  list: RefreshedList,
  since: number,
  ports: ListRefreshPorts,
): Promise<RefreshedList | null> {
  if (!(await feedIsCurrent(since, ports))) return null;
  // The position is read before the files, so a change between the two reads
  // is read again after the next return.
  const cursor = await ports.readCursor();
  if (cursor === null) return null;
  if (cursor === list.cursor) return list;

  const held = new Map(
    (await ports.readDevice()).map((file) => [file.fileId, file]),
  );
  // This device holds every file of the workspace now. A file that it does not
  // hold was removed for good, or a restore of the server took it away.
  const files = new Map(
    list.files
      .filter((file) => held.has(file.fileId))
      .map((file) => [file.fileId, file]),
  );
  // A file with work that waits on this device shows the time of that work, and
  // the server can still count it as deleted. It changes again when it is sent.
  const changed = new Set<string>();
  for (const file of held.values())
    if (
      !file.deleted &&
      file.acceptedHeadRevisionId !== null &&
      file.acceptedHeadRevisionId === file.localHeadRevisionId &&
      file.acceptedHeadRevisionId !== files.get(file.fileId)?.headRevisionId
    )
      changed.add(file.fileId);
  if (changed.size > maxChangedNotes) return null;
  if (changed.size > 0) {
    const newest = await ports.readNewest(changed.size + 50);
    for (const file of newest.files) {
      files.set(file.fileId, file);
      changed.delete(file.fileId);
    }
    // The date of a change is the start of its transaction, so a note can be a
    // little lower than its commit. A note that is not here at all is a case
    // for the full list.
    if (changed.size > 0) return null;
  }
  return { files: [...files.values()], cursor };
}
