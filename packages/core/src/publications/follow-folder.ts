/**
 * A folder link follows its folder.
 *
 * A folder is no stored object, so a folder link holds a path, and a rename of
 * the folder arrives as new paths of its notes, in one or more changesets. This
 * rule runs in the transaction of each changeset, after the write.
 *
 * A link can never open more than it did before. It goes to a new folder only
 * when each note there was on the link a short time ago, which the history of
 * the notes tells. In each other case the link closes when the last note leaves
 * its folder, so a later folder with the old name is not on it.
 */
import { isBelowFolder } from '../files/path.ts';
import type { HeadState } from '../files/ports.ts';

/** One folder link that opens its folder, or that closed when the notes left. */
export type FolderLink = {
  readonly publicationId: string;
  readonly path: string;
  /** Whether the link closed because its last note left the folder. */
  readonly closed: boolean;
};

/** The reads and writes of the folder links in a workspace transaction. */
export type FolderLinkRepository = {
  /** Each folder link that is not revoked, taken down or past its end. */
  list(): Promise<readonly FolderLink[]>;
  /** Whether the folder has a live note that is not one of these files. */
  holdsOtherNotes(folder: string, except: readonly string[]): Promise<boolean>;
  /**
   * Takes an open link to the folder `to`, or closes it.
   *
   * The link moves only when each live note in `to` was on it at the same place
   * below its folder, and left there in the last 15 minutes with a change of
   * this account and device. The clock of the server decides.
   */
  follow(link: FolderLink, to: string | null, deviceId: string): Promise<void>;
  /**
   * Opens a closed link again, when each live note in its folder was on it in
   * the 15 minutes before it closed.
   */
  openAgain(link: FolderLink): Promise<void>;
  /**
   * Closes an open link when the first notes come into its empty folder, but
   * notes left the folder before, on a server that did not have this rule.
   */
  checkFilled(link: FolderLink): Promise<void>;
};

/** The new state of one file, as far as the links need it. */
type NewState = {
  readonly fileId: string;
  readonly path: string;
  readonly deleted: boolean;
};

const isIn = (folder: string, state: Omit<NewState, 'fileId'> | undefined) =>
  state !== undefined &&
  !state.deleted &&
  isBelowFolder(folder.split('/'), state.path.split('/'));

/** The one folder that took the place of `from` in each new path, or `null`. */
function newFolder(
  from: string,
  moves: readonly { readonly old: HeadState; readonly tip: NewState }[],
): string | null {
  const folders = new Set(
    moves.map(({ old, tip }) => {
      const rest = old.path.slice(from.length);
      return tip.path.endsWith(rest) ? tip.path.slice(0, -rest.length) : '';
    }),
  );
  const [folder = ''] = folders;
  return folders.size === 1 && folder !== '' ? folder : null;
}

/**
 * Moves, closes and opens the folder links after a change.
 *
 * `heads` holds the state of the files before the change. A save that only
 * changes the text of a note reads nothing.
 */
export async function followFolderLinks(
  tx: { folderLinks(): FolderLinkRepository },
  deviceId: string,
  heads: ReadonlyMap<string, HeadState>,
  revisions: readonly NewState[],
): Promise<void> {
  const tips = [...new Map(revisions.map((tip) => [tip.fileId, tip])).values()]
    .filter(({ path }) => path.endsWith('.md'))
    .map((tip) => ({ tip, old: heads.get(tip.fileId) }));
  const hasMove = tips.some(
    ({ tip, old }) => old?.path !== tip.path || old.deleted !== tip.deleted,
  );
  if (!hasMove) return;

  const links = tx.folderLinks();
  for (const link of await links.list()) {
    const { path: folder } = link;
    const arrived = tips.filter(
      ({ tip, old }) => isIn(folder, tip) && !isIn(folder, old),
    );
    if (link.closed) {
      if (arrived.some(({ old }) => old !== undefined))
        await links.openAgain(link);
      continue;
    }
    const left = tips.flatMap(({ tip, old }) =>
      old !== undefined && isIn(folder, old) && !isIn(folder, tip)
        ? [{ tip, old }]
        : [],
    );
    if (left.length + arrived.length === 0) continue;
    // Notes that come in with this change take the place of the ones that
    // leave, as in a swap of two names. They do not keep the link here.
    const newHere = arrived.map(({ tip }) => tip.fileId);
    if (await links.holdsOtherNotes(folder, newHere)) continue;
    if (left.length === 0) {
      await links.checkFilled(link);
      continue;
    }
    const moves = left.filter(({ tip }) => !tip.deleted);
    await links.follow(link, newFolder(folder, moves), deviceId);
  }
}
