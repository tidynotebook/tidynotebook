/**
 * The deleted notes that the Trash screen shows.
 *
 * The server list and the local tombstones are two statements of one Trash.
 * The local statement keeps an offline deletion visible, and the server
 * statement wins when both sources know the note.
 */
import { pageListClassName } from '@tidynotebook/ui';

/** One deleted note as the Trash screen shows it. */
export type TrashItem = {
  readonly fileId: string;
  readonly path: string;
  /** The instant of the deletion, or `null` when only this device knows it. */
  readonly deletedAt: string | null;
  /** True while the deletion has not reached the server. */
  readonly pending: boolean;
};

/** The server statement of one deleted note. */
export type RemoteTrashFile = {
  readonly fileId: string;
  readonly path: string;
  readonly deletedAt: string;
};

/** The local statement of one file. */
export type LocalTrashFile = {
  readonly fileId: string;
  readonly path: string;
  readonly deleted: boolean;
  readonly updatedAt: string;
  readonly acceptedHeadRevisionId: string | null;
  readonly localHeadRevisionId: string | null;
};

/** What **Empty Trash** deletes. */
export function emptyTrashText(notes: number, tasks: number): string {
  const parts = [
    notes === 0
      ? ''
      : notes === 1
        ? '1 note with its versions'
        : `${String(notes)} notes with their versions`,
    tasks === 0 ? '' : tasks === 1 ? '1 task' : `${String(tasks)} tasks`,
  ].filter((part) => part !== '');
  return `This deletes ${parts.join(' and ')}. You cannot undo this.`;
}

/**
 * The list of deleted notes, which is the list of every page: its rows line up
 * with the page and stand apart by the distance of that list.
 */
export const trashListClassName = pageListClassName();

/**
 * The place of one destructive action and its confirmation.
 *
 * The action and the confirmation share one grid cell and both stay in it,
 * the one not in use unseen. The slot is therefore always as wide as the
 * wider of the two, so neither state moves anything beside it.
 * A fixed width did the same job, until the action was wider than the width
 * and reached over the Restore button next to it.
 */
export function trashActionSlotClassName(place: 'row' | 'header'): string {
  // A row holds its actions at its end. The actions of a page header wrap
  // under the title below the small width and line up with its start there,
  // so the slot holds its action where the header puts it.
  return place === 'row'
    ? 'grid shrink-0 items-center justify-items-end'
    : 'grid shrink-0 items-center justify-items-start sm:justify-items-end';
}

/** One layer of the action slot. A hidden layer keeps its size and its place. */
export function trashActionLayerClassName(hidden: boolean): string {
  return hidden
    ? 'col-start-1 row-start-1 invisible'
    : 'col-start-1 row-start-1';
}

/**
 * Merges the server Trash with the deleted notes only this device knows.
 *
 * A note that this device deleted while offline has no place in the server
 * list yet. A note that another device deleted can be absent from the local
 * cache. Both belong in Trash, so the two lists join on the file identifier.
 *
 * A note that is live on this device is not in Trash here. Its restore can
 * still wait, or the server can refuse it, and the server lists the note until
 * then. To empty Trash must not delete that note and its new words.
 */
export function mergeTrash(
  remote: readonly RemoteTrashFile[],
  local: readonly LocalTrashFile[],
  removedFileIds: ReadonlySet<string> = new Set(),
): readonly TrashItem[] {
  const merged = new Map<string, TrashItem>();
  const live = new Set<string>();
  for (const file of local) {
    if (!file.deleted) {
      live.add(file.fileId);
      continue;
    }
    merged.set(file.fileId, {
      fileId: file.fileId,
      path: file.path,
      deletedAt: file.updatedAt,
      pending:
        file.acceptedHeadRevisionId === null ||
        file.localHeadRevisionId !== file.acceptedHeadRevisionId,
    });
  }
  for (const file of remote)
    if (!live.has(file.fileId))
      merged.set(file.fileId, {
        fileId: file.fileId,
        path: file.path,
        deletedAt: file.deletedAt,
        pending: false,
      });
  return [...merged.values()]
    .filter((file) => !removedFileIds.has(file.fileId))
    .sort((left, right) => {
      const leftAt = Date.parse(left.deletedAt ?? '');
      const rightAt = Date.parse(right.deletedAt ?? '');
      if (
        Number.isFinite(leftAt) &&
        Number.isFinite(rightAt) &&
        leftAt !== rightAt
      )
        return rightAt - leftAt;
      return left.path < right.path ? -1 : left.path > right.path ? 1 : 0;
    });
}
