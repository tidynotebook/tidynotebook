import { startTransition, useEffect, useMemo, useRef, useState } from 'react';
import { favoriteKey, type Favorite } from '@tidynotebook/core';
import type { MenuAnchor } from '@tidynotebook/ui';
import {
  favouriteRows,
  moveToPlace,
  type FavouriteRow,
} from '../lib/favourites.ts';
import type { DragItem } from '../lib/folder-moves.ts';
import { useFavourites } from './favourites-context.ts';
import type { TreeDrag } from './tree-drag.ts';
import type { ShellFrameModel } from './use-shell-frame.ts';

type OpenMenu = {
  readonly key: string;
  readonly anchor: MenuAnchor;
  readonly keyboard: boolean;
};

/** A row that a pointer drags, and the place that it would take now. */
type Reorder = { readonly key: string; readonly to: number };

export type FavouriteList = ReturnType<typeof useSidebarFavourites>;

function favouriteOfDrag(item: DragItem): Favorite {
  return item.kind === 'note'
    ? { kind: 'note', fileId: item.fileId }
    : { kind: 'folder', path: item.folder };
}

function placeOf(rows: readonly FavouriteRow[], key: string | undefined) {
  return rows.findIndex((row) => favoriteKey(row.item) === key);
}

/** The rows in the order that the drop would give them. */
function placed(
  rows: readonly FavouriteRow[],
  reorder: Reorder | null,
): readonly FavouriteRow[] {
  const from = placeOf(rows, reorder?.key);
  const row = rows[from];
  return reorder === null || row === undefined
    ? rows
    : rows.toSpliced(from, 1).toSpliced(reorder.to, 0, row);
}

/** What the rows of the favourites show and do. */
export function useSidebarFavourites(
  { files, folders, folderCreation }: ShellFrameModel,
  drag: TreeDrag,
) {
  const favourites = useFavourites();
  const { list, change } = favourites;
  const rows = useMemo(
    () => favouriteRows(list, files.notes, folders.known),
    [list, files.notes, folders.known],
  );
  const [menu, setMenu] = useState<OpenMenu | null>(null);
  const [reorder, setReorder] = useState<Reorder | null>(null);
  const [status, setStatus] = useState('');
  const section = useRef<HTMLElement>(null);
  const controls = useRef(new Map<string, HTMLElement>());
  const focusNext = useRef<string | null>(null);
  const focusRow = (key: string): void => controls.current.get(key)?.focus();

  // A row that changes its place loses the focus in the document.
  useEffect(() => {
    if (focusNext.current === null) return;
    controls.current.get(focusNext.current)?.focus();
    focusNext.current = null;
  }, [rows]);

  function move(from: number, to: number, keepFocus: boolean): void {
    const row = rows[from];
    const moved = moveToPlace(rows, from, to);
    if (row === undefined || moved === null) return;
    if (keepFocus) focusNext.current = favoriteKey(row.item);
    change([moved]);
    setStatus(`${row.name}, ${String(to + 1)} of ${String(rows.length)}`);
  }

  return {
    rows: placed(rows, reorder),
    problem: favourites.problem,
    status,
    section,
    menu,
    menuPlace: placeOf(rows, menu?.key),
    openMenu: setMenu,
    closeMenu(restoreFocus: boolean): void {
      setMenu(null);
      if (restoreFocus && menu !== null) focusRow(menu.key);
    },
    register(key: string, element: HTMLElement | null): void {
      if (element === null) controls.current.delete(key);
      else controls.current.set(key, element);
    },
    move,
    remove(at: number): void {
      const row = rows[at];
      if (row === undefined) return;
      const next = rows[at + 1] ?? rows[at - 1];
      if (next === undefined)
        section.current?.nextElementSibling?.querySelector('a')?.focus();
      else focusNext.current = favoriteKey(next.item);
      change([{ type: 'remove', item: row.item }]);
      setStatus(`${row.name} is not a favourite now.`);
    },
    showFolder(path: string): void {
      void import('../features/folders/created-folder-reveal.ts').then(
        (module) => folderCreation.reveal(path, module.createFolderReveal),
        () => folders.select(path),
      );
    },
    dragged: reorder?.key ?? null,
    dragStart: (key: string, at: number) => setReorder({ key, to: at }),
    dragOver(at: number): void {
      if (reorder !== null && reorder.to !== at)
        setReorder({ ...reorder, to: at });
    },
    dragEnd(dropped: boolean): void {
      if (dropped && reorder !== null)
        move(placeOf(rows, reorder.key), reorder.to, false);
      // The new order comes in a transition. The row stays at its new place
      // until then.
      startTransition(() => setReorder(null));
    },
    /** Takes the rows that a person drags from the tree. */
    dropFromTree(): void {
      const added = (drag.items ?? []).map(favouriteOfDrag);
      if (!favourites.holds(added)) favourites.toggle(added);
      drag.end();
    },
  };
}
