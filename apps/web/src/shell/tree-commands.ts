/**
 * The changes that the sidebar tree writes to this device. Each one is one
 * operation of the local store, and gives back the sentence that states why it
 * stopped.
 *
 * The device is injected, so a unit test drives it.
 */
import type { DeleteOutcome } from '../features/editor/note-delete.ts';
import type {
  ChosenMoves,
  MoveResult,
} from '../features/folders/apply-moves.ts';
import { baseNameOf, displayNoteName } from '../lib/note-name.ts';
import type { TreeTarget } from '../lib/tree-actions.ts';
import { trashPlan, type TrashItem } from '../lib/tree-trash.ts';
import type { FilesValue } from './files-context.ts';

/** The writes of the open workspace. */
export type TreeDevice = {
  readonly trash: (items: readonly TrashItem[]) => Promise<DeleteOutcome>;
  readonly move: (chosen: ChosenMoves) => Promise<MoveResult>;
  /** The text of a note, or `null` while the device does not hold it. */
  readonly read: (fileId: string) => Promise<string | null>;
  /** Writes a copy beside a note and gives back its identifier. */
  readonly copy: (
    path: string,
    text: string,
    takenPaths: readonly string[],
  ) => Promise<string>;
};

export type TreeCommandPorts = {
  /** `null` while no store or no account is open. */
  readonly device: TreeDevice | null;
  readonly files: Pick<
    FilesValue,
    | 'notes'
    | 'namesInUse'
    | 'emptyFolders'
    | 'addEmptyFolder'
    | 'removeEmptyFolders'
  >;
};

type Stopped = { readonly problem: string };

export function createTreeCommands({ device, files }: TreeCommandPorts) {
  return {
    /** Moves the notes of some rows to Trash, as one store operation. */
    async trash(
      targets: readonly TreeTarget[],
    ): Promise<
      Stopped | { readonly problem: null; readonly items: readonly TrashItem[] }
    > {
      const { items, keepFolders, dropFolders } = trashPlan(
        targets,
        files.notes,
      );
      if (items.length > 0) {
        if (!device)
          return {
            problem: 'Local storage is unavailable, so nothing moved to Trash.',
          };
        // The folder of a note that leaves stays on this device, so the tree
        // still shows it. Remember it before the tombstone publishes its
        // change.
        for (const folder of keepFolders) files.addEmptyFolder(folder);
        const outcome = await device.trash(items);
        if (!outcome.ok) return { problem: outcome.message };
      }
      for (const folder of dropFolders) files.removeEmptyFolders(folder);
      return { problem: null, items };
    },

    /** Writes the paths of a rename. */
    rename: async (
      chosen: Omit<ChosenMoves, 'emptyFolders'>,
    ): Promise<MoveResult> =>
      device
        ? device.move({ ...chosen, emptyFolders: files.emptyFolders })
        : {
            problem:
              'Local storage is unavailable, so the name did not change.',
            folders: [],
          },

    /** Copies one note into a new note beside it. */
    async duplicate(
      fileId: string,
      path: string,
    ): Promise<Stopped | { readonly problem: null; readonly fileId: string }> {
      if (!device)
        return {
          problem: 'Local storage is unavailable, so the note was not copied.',
        };
      const name = displayNoteName(baseNameOf(path));
      const text = await device.read(fileId).catch(() => null);
      if (text === null)
        return {
          problem: `${name} is not on this device yet. Try again in a moment.`,
        };
      try {
        const takenPaths = files.namesInUse.map((note) => note.path);
        const copy = await device.copy(path, text, takenPaths);
        return { problem: null, fileId: copy };
      } catch {
        return {
          problem: `${name} was not copied on this device. Try again.`,
        };
      }
    },
  };
}
