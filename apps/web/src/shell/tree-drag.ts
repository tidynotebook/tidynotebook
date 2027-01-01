/**
 * Dragging a row of the sidebar tree onto a folder.
 *
 * The pointer path and the keyboard path do the same work: a drop runs the
 * rewrite of `folder-moves.ts`, exactly as the Move to dialog and the Rename
 * folder dialog do. Nothing is written unless every new path is free, and a
 * refused drop states one cause.
 *
 * The rules are pure and live in `folder-moves.ts`. This hook holds only the
 * state that a pointer gesture needs, so the row handlers stay thin.
 */
import {
  useCallback,
  useRef,
  useState,
  type DragEvent as ReactDragEvent,
} from 'react';
import type { LocalStore } from '@tidynotebook/sync';
import type { DragItem, MoveArea } from '../lib/folder-moves.ts';
import type { TreeDragMoves } from './tree-drag-moves.ts';

/** The media type of one dragged row. It stays inside this application. */
const dragMediaType = 'application/x-tidynotebook-tree';

/** What every row of the tree needs to take part in a drag. */
export type TreeDrag = {
  /**
   * The rows that are being dragged, or `null` when no drag is running. A row
   * of a selection drags the whole selection.
   */
  readonly items: readonly DragItem[] | null;
  /** The folder under the pointer, where the empty string is the root. */
  readonly over: string | null;
  /** Starts a drag and puts the rows on the data transfer. */
  readonly begin: (
    event: ReactDragEvent,
    items: readonly DragItem[],
    moves: TreeDragMoves,
  ) => void;
  /** Ends a drag, whether it dropped or not. */
  readonly end: () => void;
  /** Marks the folder under the pointer, or clears the mark with `null`. */
  readonly hover: (folder: string | null) => void;
  /** Runs the drop on one folder. The empty string is the root. */
  readonly drop: (folder: string) => void;
  /** Whether a drop on this folder would do something. */
  readonly accepts: (folder: string) => boolean;
  /** The one sentence that states why the last drop was refused. */
  readonly problem: string | null;
  /** Clears that sentence. */
  readonly dismissProblem: () => void;
};

/** Holds the drag state of the tree and performs the drop. */
export function useTreeDrag({
  store,
  accountId,
  workspaceId,
  area,
  complete,
  emptyFolders,
  moveEmptyFolders,
  openFolder,
}: {
  readonly store: LocalStore | null;
  readonly accountId: string | null;
  readonly workspaceId: string;
  /** The notes and the names in use of the area. */
  readonly area: MoveArea;
  /** The area names every note, so a folder can move. */
  readonly complete: boolean;
  readonly emptyFolders: readonly string[];
  readonly moveEmptyFolders: (fromFolder: string, toFolder: string) => void;
  readonly openFolder: (folder: string) => void;
}): TreeDrag {
  const [items, setItems] = useState<readonly DragItem[] | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  // The drop reads the row from a ref: `dataTransfer` is not readable while
  // the pointer only moves over a target, so the highlight needs its own copy.
  const dragged = useRef<{
    readonly items: readonly DragItem[];
    readonly moves: TreeDragMoves;
  } | null>(null);

  const begin = useCallback(
    (
      event: ReactDragEvent,
      next: readonly DragItem[],
      moves: TreeDragMoves,
    ): void => {
      dragged.current = { items: next, moves };
      setItems(next);
      setProblem(null);
      event.dataTransfer.effectAllowed = 'move';
      event.dataTransfer.setData(dragMediaType, JSON.stringify(next));
    },
    [],
  );

  const end = useCallback((): void => {
    dragged.current = null;
    setItems(null);
    setOver(null);
  }, []);

  const accepts = useCallback(
    (folder: string): boolean => {
      const current = dragged.current;
      if (current === null) return false;
      const { items, moves } = current;
      if (moves.waitsForList('move', items, complete)) return false;
      const outcome = moves.planMove(items, folder, area, emptyFolders);
      return outcome.plan !== null;
    },
    [area, complete, emptyFolders],
  );

  const drop = useCallback(
    (folder: string): void => {
      const current = dragged.current;
      end();
      if (current === null) return;
      const { items, moves } = current;
      const outcome = moves.planMove(items, folder, area, emptyFolders);
      if (outcome.problem !== null) {
        setProblem(outcome.problem);
        return;
      }
      const plan = outcome.plan;
      if (plan === null) return;
      setProblem(null);
      const moveFolders = (): void => {
        for (const rewrite of plan.folderMoves)
          moveEmptyFolders(rewrite.from, rewrite.to);
      };
      if (folder !== '') openFolder(folder);
      if (plan.moves.length === 0) {
        moveFolders();
        return;
      }
      if (store === null || accountId === null) {
        setProblem('Local storage is unavailable, so nothing moved.');
        return;
      }
      void (async (): Promise<void> => {
        const failure = await moves.applyMoves(
          store,
          accountId,
          workspaceId,
          plan.moves,
          area.namesInUse,
        );
        if (failure === null) moveFolders();
        else setProblem(failure);
      })();
    },
    [
      end,
      area,
      emptyFolders,
      moveEmptyFolders,
      openFolder,
      store,
      accountId,
      workspaceId,
    ],
  );

  return {
    items,
    over,
    begin,
    end,
    hover: setOver,
    drop,
    accepts,
    problem,
    dismissProblem: useCallback(() => setProblem(null), []),
  };
}
