/**
 * Dragging a row of the sidebar tree onto a folder.
 *
 * The pointer path and the keyboard path do the same work: a drop runs the
 * rewrite of `plan-move.ts`, exactly as the Move to dialog and the Rename
 * folder dialog do. Nothing is written unless every new path is free, and a
 * refused drop states one cause.
 *
 * The rules are pure and live in `plan-move.ts`. This hook holds only the
 * state that a pointer gesture needs, so the row handlers stay thin.
 */
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type DragEvent as ReactDragEvent,
} from 'react';
import type { LocalStore } from '@tidynotebook/sync';
import type { DragItem, MoveArea } from '../lib/folder-moves.ts';
import { waitsForList } from '../lib/tree-actions.ts';
import { applyMoves } from '../features/folders/apply-moves.ts';

/** The media type of one dragged row. It stays inside this application. */
const dragMediaType = 'application/x-tidynotebook-tree';

/** The rules of a drop. They load at the first press, before a drag. */
let rules: typeof import('../lib/plan-move.ts') | null = null;

async function loadRules(): Promise<void> {
  rules = await import('../lib/plan-move.ts');
}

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
  readonly begin: (event: ReactDragEvent, items: readonly DragItem[]) => void;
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
  const dragged = useRef<readonly DragItem[] | null>(null);

  useEffect(() => {
    const load = (): void => void loadRules().catch(() => {});
    window.addEventListener('pointerdown', load, { once: true });
    return () => window.removeEventListener('pointerdown', load);
  }, []);

  const begin = useCallback(
    (event: ReactDragEvent, next: readonly DragItem[]): void => {
      dragged.current = next;
      setItems(next);
      setProblem(null);
      event.dataTransfer.effectAllowed = 'move';
      event.dataTransfer.setData(dragMediaType, JSON.stringify(next));
      void loadRules().catch(() =>
        setProblem('Rows cannot move now. Reload the page.'),
      );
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
      if (
        rules === null ||
        current === null ||
        waitsForList('move', current, complete)
      )
        return false;
      const outcome = rules.planMove(current, folder, area, emptyFolders);
      return outcome.plan !== null;
    },
    [area, complete, emptyFolders],
  );

  const drop = useCallback(
    (folder: string): void => {
      const current = dragged.current;
      end();
      if (rules === null || current === null) return;
      const outcome = rules.planMove(current, folder, area, emptyFolders);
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
        const failure = await applyMoves(
          store,
          accountId,
          workspaceId,
          plan.moves,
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
