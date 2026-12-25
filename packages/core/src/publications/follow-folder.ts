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
  /**
   * Whether the folder of the link still has a note, apart from these files.
   * After the first part of a rename, a note that comes to the old name is not
   * a note of the renamed folder.
   */
  keepsNotes(link: FolderLink, except: readonly string[]): Promise<boolean>;
  /**
   * Takes an open link to the folder `to`, or closes it.
   *
   * The link moves only when each live note in `to` was on it, and left its
   * folder in the last 15 minutes with a change of this account and device. The
   * clock of the server decides. The link closes when `to` has a note in Trash,
   * or when it is above the old folder.
   */
  follow(link: FolderLink, to: string | null, deviceId: string): Promise<void>;
  /**
   * Opens a closed link again, when each live note in its folder was on it in
   * the 15 minutes before it closed, and the workspace is below its limit of
   * links.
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
  /** The content, which tells the kind of a file with no state before. */
  readonly content?: { readonly kind: 'markdown' | 'attachment' };
};

const isIn = (
  folder: string,
  state: Pick<NewState, 'path' | 'deleted'> | undefined,
) =>
  state !== undefined &&
  !state.deleted &&
  isBelowFolder(folder.split('/'), state.path.split('/'));

/** The one folder that took the place of `from` in each new path, or `null`. */
function newFolder(
  from: string,
  moves: readonly { readonly last: string; readonly tip: NewState }[],
): string | null {
  const folders = new Set(
    moves.map(({ last, tip }) => {
      const rest = last.slice(from.length);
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
  // The name of an attachment can end with `.md` too, so only the kind tells.
  const notes = revisions.filter(({ fileId, content }) => {
    const head = heads.get(fileId);
    return head ? head.kind === 'note' : content?.kind === 'markdown';
  });
  const tips = [...new Map(notes.map((tip) => [tip.fileId, tip])).values()].map(
    (tip) => ({ tip, old: heads.get(tip.fileId) }),
  );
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
    if (await links.keepsNotes(link, newHere)) continue;
    if (left.length === 0) {
      await links.checkFilled(link);
      continue;
    }
    const moves = left.flatMap(({ tip, old }) => {
      if (tip.deleted) return [];
      // A device without a connection can give a note a new name, and then the
      // folder, in one change.
      const last = notes.findLast(
        (step) => step.fileId === tip.fileId && isIn(folder, step),
      );
      return [{ tip, last: last?.path ?? old.path }];
    });
    await links.follow(link, newFolder(folder, moves), deviceId);
  }
}
