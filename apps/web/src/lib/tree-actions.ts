/**
 * The menu of a row of the tree and of a selection.
 *
 * The action button of a row, a right click, Shift + F10 and the Menu key
 * open one menu, and this module decides its rows. A note row reads the rows
 * of the note menu from `note-menu.ts`, the same table the header reads, so
 * a word cannot drift between the two. A folder row has the actions of a
 * folder. A selection of several rows has the two actions that mean the same
 * thing for each row: Move to folder and Move to Trash. Move to Trash is the
 * pinned row of each menu, under the separator, away from the row a person
 * reaches for by mistake.
 *
 * Each row is an operation that exists: a move and a move to Trash are one
 * operation of the local store, Duplicate makes a note, and Copy link writes to
 * the clipboard. The module is pure, so `tree-actions.test.ts` holds every row.
 */
import type { Favorite } from '@tidynotebook/core';
import type { DragItem } from './folder-moves.ts';
import { displayNoteName } from './note-name.ts';
import {
  favouriteLabel,
  type FrameMenuRow,
  noteMenuRows,
  noteTrashRow,
  type NoteMenuAction,
} from './note-menu.ts';
import { noteCount } from './note-count.ts';
import type { ActionableRow } from './tree-rows.ts';

/** One row of the tree that an action can start from. */
export type TreeTarget =
  | {
      readonly kind: 'note';
      readonly fileId: string;
      readonly path: string;
    }
  | { readonly kind: 'folder'; readonly path: string };

/** The target of an action that one row starts. */
export function treeTargetOf(row: ActionableRow): TreeTarget {
  return row.kind === 'note'
    ? { kind: 'note', fileId: row.note.fileId, path: row.note.path }
    : { kind: 'folder', path: row.path };
}

/** What a drag or a move of one target carries. */
export function dragItemOf(target: TreeTarget): DragItem {
  return target.kind === 'note'
    ? { kind: 'note', fileId: target.fileId, path: target.path }
    : { kind: 'folder', folder: target.path };
}

/** The favourite that one target can be. */
export function favouriteOf(target: TreeTarget): Favorite {
  return target.kind === 'note'
    ? { kind: 'note', fileId: target.fileId }
    : { kind: 'folder', path: target.path };
}

/** What one row of a tree menu runs. */
export type TreeAction =
  | NoteMenuAction
  | 'new-note'
  | 'new-folder'
  | 'app-access'
  | 'export-folder'
  | 'move-to-trash';

/** One row of a tree menu, before the screen gives it a glyph and a handler. */
export type TreeActionRow = Omit<FrameMenuRow, 'id'> & {
  readonly id: TreeAction;
};

/** The rows of one tree menu and the name of the menu. */
export type TreeMenu = {
  /** The accessible name of the menu. */
  readonly label: string;
  readonly rows: readonly TreeActionRow[];
  /** The rows under the separator. */
  readonly pinned: readonly TreeActionRow[];
};

const favouriteRow = (favourite: boolean): TreeActionRow => ({
  id: 'favourite',
  label: favouriteLabel(favourite),
  icon: 'favourite',
});

/** The rows of the menu of one folder, in the order a person reads them. */
const folderRows = (favourite: boolean): readonly TreeActionRow[] => [
  { id: 'new-note', label: 'New note in this folder', icon: 'new-note' },
  { id: 'new-folder', label: 'New folder in this folder', icon: 'new-folder' },
  favouriteRow(favourite),
  { id: 'rename', label: 'Rename', icon: 'rename' },
  { id: 'move', label: 'Move to folder', icon: 'move' },
  { id: 'publish', label: 'Publish', icon: 'publish' },
  { id: 'app-access', label: 'Access for AI apps', icon: 'app-access' },
  { id: 'export-folder', label: 'Export as ZIP', icon: 'export' },
];

/** The rows of the menu of a selection of several rows. */
const selectionRows = (favourite: boolean): readonly TreeActionRow[] => [
  favouriteRow(favourite),
  { id: 'move', label: 'Move to folder', icon: 'move' },
];

/** The last segment of a folder path. */
function folderName(path: string): string {
  return path.split('/').at(-1) ?? path;
}

/** `1 item` or `3 items`. */
function itemCount(count: number): string {
  return count === 1 ? '1 item' : `${String(count)} items`;
}

/** What the role of the person allows in the tree. */
export type TreeAccess = {
  readonly readOnly: boolean;
  readonly canPublish: boolean;
};

/** Whether a person can run an action of the tree. */
export function treeActionAllowed(
  action: TreeAction,
  { readOnly, canPublish }: TreeAccess,
): boolean {
  if (readOnly)
    return (
      action === 'open' ||
      action === 'history' ||
      action === 'favourite' ||
      action === 'export-folder'
    );
  return action !== 'publish' || canPublish;
}

/** What the tree says when a folder must wait for the complete list. */
export const folderWaitsText =
  'The notes of this folder are still loading. Try again in a moment.';

/**
 * Whether an action must wait for the complete list. A rename, a move, a move
 * to Trash and an export of a folder act on each note that the list names in
 * it, so a note that the list does not have yet would stay behind.
 */
export function waitsForList(
  action: TreeAction,
  targets: readonly Pick<TreeTarget, 'kind'>[],
  complete: boolean,
): boolean {
  if (complete) return false;
  if (
    action !== 'rename' &&
    action !== 'move' &&
    action !== 'move-to-trash' &&
    action !== 'export-folder'
  )
    return false;
  return targets.some((target) => target.kind === 'folder');
}

/**
 * The menu that an action started from one or more rows opens. `favourite` is
 * true when each target is a favourite.
 */
export function treeMenu(
  targets: readonly TreeTarget[],
  favourite: boolean,
): TreeMenu {
  const pinned = [noteTrashRow];
  const only = targets.length === 1 ? targets[0] : undefined;
  if (only === undefined)
    return {
      label: `Actions for ${itemCount(targets.length)}`,
      rows: selectionRows(favourite),
      pinned,
    };
  if (only.kind === 'folder')
    return {
      label: `Actions for the folder ${folderName(only.path)}`,
      rows: folderRows(favourite),
      pinned,
    };
  return {
    label: `Actions for the note ${displayNoteName(only.path.split('/').at(-1) ?? only.path)}`,
    rows: noteMenuRows({
      canMove: true,
      canPublish: true,
      favourite,
      surface: 'tree',
    }),
    pinned,
  };
}

/**
 * The words that tell the person what a move to Trash moved.
 *
 * A folder and a note are both items of the tree, so a selection names its
 * count of items, and the bar after the move names its count of notes.
 */
export function selectionLabel(count: number): string {
  return `${itemCount(count)} selected`;
}

/** The names that one row of the tree and its two controls state. */
export type TreeRowControls = {
  /** The name of the treeitem: the name of the row and its one fact. */
  readonly label: string;
  /** The name of the chevron of a folder, or `null` for a note. */
  readonly toggle: string | null;
  /** The name of the action button, which opens the menu of the row. */
  readonly actions: string;
};

/**
 * The accessible names of one row and of its chevron and action button.
 *
 * A screen reader on a touch screen has no Shift + F10 and no Menu key, and
 * a double tap on a folder row selects the folder and does not close it. It
 * reaches the menu and the chevron by a swipe, so both controls are in the
 * accessibility tree with these names, out of the tab order of the keys.
 * The treeitem states its own name, so the names of the two controls do not
 * become a part of the name of the row.
 */
export function treeRowControls(row: {
  readonly kind: 'note' | 'folder';
  readonly name: string;
  readonly expanded?: boolean | undefined;
  /** The note is on this device only. */
  readonly local?: boolean | undefined;
  /** How many notes a folder shows that it holds. */
  readonly notes?: number | null | undefined;
}): TreeRowControls {
  const label =
    row.local === true
      ? `${row.name}, on this device only`
      : typeof row.notes === 'number'
        ? `${row.name}, ${noteCount(row.notes)}`
        : row.name;
  if (row.kind === 'note')
    return { label, toggle: null, actions: `Actions for the note ${row.name}` };
  return {
    label,
    toggle: `${row.expanded === true ? 'Collapse' : 'Expand'} folder ${row.name}`,
    actions: `Actions for the folder ${row.name}`,
  };
}
