/**
 * What the palette can do with a note of its list without opening it.
 *
 * Tab, or the button of a row, lists these actions in the same palette. The
 * module is pure, so a unit test holds which rows a person can use.
 */
import type { PaletteAction } from './palette-items.ts';
import type { NoteMenuAction } from './note-menu.ts';

export type PaletteNoteAction =
  | Extract<
      NoteMenuAction,
      'open' | 'copy-link' | 'rename' | 'move' | 'history'
    >
  | 'open-tab';

/** The key that opens the marked note in a new tab. */
export const openTabKeys = 'Cmd or Ctrl + Enter';

export function paletteNoteActions(
  readOnly: boolean,
  run: (action: PaletteNoteAction) => void,
): readonly PaletteAction[] {
  const row = (
    id: PaletteNoteAction,
    action: Pick<PaletteAction, 'label' | 'icon' | 'keywords' | 'keys'>,
  ): PaletteAction => ({ ...action, id, run: () => run(id) });
  return [
    row('open', { label: 'Open', icon: 'open' }),
    row('open-tab', {
      label: 'Open in a new tab',
      icon: 'open',
      keywords: 'window beside',
      keys: openTabKeys,
    }),
    row('copy-link', {
      label: 'Copy link',
      icon: 'copy-link',
      keywords: 'address url clipboard',
    }),
    ...(readOnly
      ? []
      : [
          row('rename', {
            label: 'Rename',
            icon: 'rename',
            keywords: 'name title',
          }),
          row('move', {
            label: 'Move to folder',
            icon: 'move',
            keywords: 'organize relocate',
          }),
        ]),
    row('history', {
      label: 'Version history',
      icon: 'history',
      keywords: 'versions revisions',
    }),
  ];
}
