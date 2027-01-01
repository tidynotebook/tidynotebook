/**
 * A folder link follows its folder.
 *
 * A folder is no stored object, so a folder link holds a path, and a rename of
 * the folder arrives as new paths of its notes, in one or more changesets. This
 * rule runs in the transaction of each changeset, after the write.
 *
 * A folder with no notes left can get other notes under the same name, and they
 * are not for the readers of the link. So the link goes to a new folder only
 * when each note there was on the link a short time ago, which the history of
 * the notes tells. In each other case it stays, and shows nothing while the
 * folder has no notes. The first other note that comes then closes it for good.
 */
import { isBelowFolder } from '../files/path.ts';
import type { HeadState } from '../files/ports.ts';

/** One open folder link. */
export type FolderLink = {
  readonly publicationId: string;
  readonly path: string;
};

/** What one change did with the notes in the folder of a link. */
export type FolderChange = {
  /**
   * The one folder that all the notes that left went to, or `null`. It is `null`
   * too when a note came into the folder before the last one left.
   */
  readonly to: string | null;
  /** The notes that came into the folder. */
  readonly arrived: readonly string[];
  readonly deviceId: string;
};

/** The reads and writes of the folder links in a workspace transaction. */
export type FolderLinkRepository = {
  /** Each folder link that is open. */
  list(): Promise<readonly FolderLink[]>;
  /**
   * Moves the link to the folder `to`, closes it, or leaves it as it is.
   *
   * The link moves only when each live note in `to` was on it, and left its
   * folder in the last 15 minutes with a change of this account and device. The
   * clock of the server decides. It does not move while its folder has a note
   * that came before the last of them left, when `to` has a note in Trash, or
   * when `to` is above the old folder.
   *
   * The link closes when notes come into its empty folder and one of them was
   * never on it. The first notes of a folder that had none yet do not close it.
   */
  follow(link: FolderLink, change: FolderChange): Promise<void>;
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

/** Whether a note came into the folder before the last of `left` went out. */
function isStillUsed(
  folder: string,
  steps: readonly NewState[],
  arrived: readonly string[],
  left: readonly { readonly tip: NewState }[],
): boolean {
  const cameAt = steps.findIndex(
    (step) => arrived.includes(step.fileId) && isIn(folder, step),
  );
  if (cameAt < 0) return false;
  return left.some(({ tip }) => {
    const inside = steps.findLastIndex(
      (step) => step.fileId === tip.fileId && isIn(folder, step),
    );
    const leftAt = steps.findIndex(
      (step, index) => index > inside && step.fileId === tip.fileId,
    );
    return cameAt < leftAt;
  });
}

/**
 * Moves or closes the folder links after a change.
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
    const arrived = tips.flatMap(({ tip, old }) =>
      isIn(folder, tip) && !isIn(folder, old) ? [tip.fileId] : [],
    );
    const left = tips.flatMap(({ tip, old }) =>
      old !== undefined && isIn(folder, old) && !isIn(folder, tip)
        ? [{ tip, old }]
        : [],
    );
    if (left.length + arrived.length === 0) continue;
    const moves = left.flatMap(({ tip, old }) => {
      if (tip.deleted) return [];
      // A device without a connection can give a note a new name, and then the
      // folder, in one change.
      const last = notes.findLast(
        (step) => step.fileId === tip.fileId && isIn(folder, step),
      );
      return [{ tip, last: last?.path ?? old.path }];
    });
    await links.follow(link, {
      to: isStillUsed(folder, notes, arrived, left)
        ? null
        : newFolder(folder, moves),
      arrived,
      deviceId,
    });
  }
}
