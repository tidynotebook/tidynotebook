/**
 * The rows of the note menu, in the order a person reads them.
 *
 * The note route puts one control in the frame header, and that control is
 * this menu. History and Publish are rows of it, so the header never spends a
 * button of its own on either one and a phone keeps that width for the name of
 * the note.
 *
 * The groups open the note or its history, change the note, or share its
 * content. Move to Trash stays in the pinned region under the separator.
 *
 * Each row names a glyph of `lib/palette-items.ts`, so the menu, the palette
 * and the sidebar cannot show three marks for one action.
 *
 * The move to Trash has one name on every surface: the note menu, a row of
 * the tree, a folder row, a selection and the command palette (issue 245).
 * In Trash, Delete removes a note for good, so a move to Trash never reads
 * Delete. This module is the one place that writes those words, and
 * `note-menu.test.ts` refuses any other source that draws the glyph of the
 * move or writes a Delete label for it.
 *
 * This module is pure, so a unit test holds the order and the rows.
 */
import type { ActionIconName, FrameIconName } from './palette-items.ts';

/**
 * What one row of the note menu can run.
 *
 * `move-to-trash` is in the list because it is a row of the menu, and it is
 * not in {@link noteMenuRows} because it is the pinned row below the
 * separator.
 */
export type NoteMenuAction =
  | 'open'
  | 'previous-day'
  | 'next-day'
  | 'history'
  | 'favourite'
  | 'share'
  | 'publish'
  | 'rename'
  | 'move'
  | 'duplicate'
  | 'copy-link'
  | 'copy-markdown'
  | 'attach-image'
  | 'export'
  | 'export-html'
  | 'print'
  | 'move-to-trash';

/** One row of the note menu, before a screen gives it a glyph and a handler. */
export type NoteMenuRow = {
  readonly id: NoteMenuAction;
  readonly label: string;
  readonly icon: ActionIconName;
  readonly group?: 'view' | 'edit' | 'share' | undefined;
};

/** A row that the tree can show, so its glyph is in the start. */
export type FrameMenuRow = NoteMenuRow & { readonly icon: FrameIconName };

/**
 * Where a note menu stands.
 *
 * `header` is the menu of the open note in the frame header. `tree` is the menu
 * of a note row of the tree, which the action button, a right click and the
 * keys open. The tree menu acts on a note that may not be open, so it offers
 * Open. Copy as Markdown and Attach an image need the editor of the open note.
 */
export type NoteMenuSurface = 'header' | 'tree';

/** Which of the rows the open note offers right now. */
export type NoteMenuOffer = {
  /** False when the screen holds no Move to folder dialog. */
  readonly canMove: boolean;
  /** False when the screen holds no Publish dialog. */
  readonly canPublish: boolean;
  /** False where the browser has no share window. */
  readonly canShare?: boolean | undefined;
  /** True when the note is a favourite, so the row removes it. */
  readonly favourite?: boolean | undefined;
  /** The daily note has an earlier one, or a later one, to open. */
  readonly hasPreviousDay?: boolean | undefined;
  readonly hasNextDay?: boolean | undefined;
  /** The menu the rows are for. The header is the default. */
  readonly surface?: NoteMenuSurface | undefined;
};

/** The steps between daily notes, in the note menu and in the palette. */
export const previousDayLabel = 'Previous daily note';
export const nextDayLabel = 'Next daily note';

/** Every row of the note menu, in order, with the menus that show it. */
const allRows: readonly (
  | (NoteMenuRow & { readonly surfaces: readonly ['header'] })
  | (FrameMenuRow & { readonly surfaces: readonly NoteMenuSurface[] })
)[] = [
  {
    id: 'open',
    label: 'Open',
    icon: 'open',
    group: 'view',
    surfaces: ['tree'],
  },
  {
    id: 'previous-day',
    label: previousDayLabel,
    icon: 'previous-day',
    group: 'view',
    surfaces: ['header'],
  },
  {
    id: 'next-day',
    label: nextDayLabel,
    icon: 'next-day',
    group: 'view',
    surfaces: ['header'],
  },
  {
    id: 'history',
    label: 'Version history',
    icon: 'history',
    group: 'view',
    surfaces: ['header', 'tree'],
  },
  {
    id: 'favourite',
    label: 'Add to favourites',
    icon: 'favourite',
    group: 'view',
    surfaces: ['header', 'tree'],
  },
  {
    id: 'rename',
    label: 'Rename',
    icon: 'rename',
    group: 'edit',
    surfaces: ['header', 'tree'],
  },
  {
    id: 'move',
    label: 'Move to folder',
    icon: 'move',
    group: 'edit',
    surfaces: ['header', 'tree'],
  },
  {
    id: 'duplicate',
    label: 'Make a copy',
    icon: 'duplicate',
    group: 'edit',
    surfaces: ['header', 'tree'],
  },
  {
    id: 'attach-image',
    label: 'Attach an image',
    icon: 'image',
    group: 'edit',
    surfaces: ['header'],
  },
  {
    id: 'share',
    label: 'Share…',
    icon: 'share',
    group: 'share',
    surfaces: ['header'],
  },
  {
    id: 'publish',
    label: 'Publish',
    icon: 'publish',
    group: 'share',
    surfaces: ['header', 'tree'],
  },
  {
    id: 'copy-link',
    label: 'Copy link',
    icon: 'copy-link',
    group: 'share',
    surfaces: ['header', 'tree'],
  },
  {
    id: 'copy-markdown',
    label: 'Copy as Markdown',
    icon: 'copy-markdown',
    group: 'share',
    surfaces: ['header'],
  },
  {
    id: 'export',
    label: 'Export as Markdown',
    icon: 'export',
    group: 'share',
    surfaces: ['header', 'tree'],
  },
  {
    id: 'export-html',
    label: 'Export as HTML',
    icon: 'export',
    group: 'share',
    surfaces: ['header'],
  },
  {
    id: 'print',
    label: 'Print note',
    icon: 'print',
    group: 'share',
    surfaces: ['header'],
  },
];

/** The name of the action that adds or removes a favourite. */
export function favouriteLabel(favourite: boolean): string {
  return favourite ? 'Remove from favourites' : 'Add to favourites';
}

/** The one name of the action that moves a note or a folder to Trash. */
export const moveToTrashLabel = 'Move to Trash';

/** The same action as a row of the command palette, which names its object. */
export const moveNoteToTrashPaletteLabel = 'Move this note to Trash';

/** The pinned row that moves the note to Trash. */
export const noteTrashRow: FrameMenuRow = {
  id: 'move-to-trash',
  label: moveToTrashLabel,
  icon: 'move-to-trash',
};

/**
 * The rows the note menu shows for one note.
 *
 * A row whose dialog the screen does not hold is absent, because a row that
 * does nothing is worse than no row at all.
 */
export function noteMenuRows(
  offer: NoteMenuOffer & { readonly surface: 'tree' },
): readonly FrameMenuRow[];
export function noteMenuRows(offer: NoteMenuOffer): readonly NoteMenuRow[];
export function noteMenuRows(offer: NoteMenuOffer): readonly NoteMenuRow[] {
  const surface = offer.surface ?? 'header';
  return allRows
    .filter(
      (row) =>
        row.surfaces.some((one) => one === surface) &&
        (row.id !== 'previous-day' || offer.hasPreviousDay === true) &&
        (row.id !== 'next-day' || offer.hasNextDay === true) &&
        (row.id !== 'move' || offer.canMove) &&
        (row.id !== 'publish' || offer.canPublish) &&
        (row.id !== 'share' || offer.canShare === true),
    )
    .map(({ id, label, icon, group }) => ({
      id,
      label:
        id === 'favourite' ? favouriteLabel(offer.favourite === true) : label,
      icon,
      group,
    }));
}
