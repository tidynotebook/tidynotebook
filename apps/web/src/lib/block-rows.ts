/** The palette rows and the messages for the block at the cursor of a note. */
import type { BlockNoun } from '@tidynotebook/editor';
import { deleteBlockLabel, deleteGlyph } from './delete-label.ts';
import type { PaletteAction } from './palette-items.ts';

const keywords = 'block paragraph section item part selection';

/** The rows of one block. A person who only reads can copy it. */
export function blockRows(
  block: { readonly noun: BlockNoun; readonly canDuplicate: boolean },
  readOnly: boolean,
  run: Readonly<Record<'copy' | 'duplicate' | 'move' | 'delete', () => void>>,
): readonly PaletteAction[] {
  const { noun, canDuplicate } = block;
  const rows: PaletteAction[] = [
    {
      id: 'copy-block',
      label: `Copy ${noun}`,
      keywords: `${keywords} clipboard markdown`,
      icon: 'copy-markdown',
      run: run.copy,
    },
  ];
  if (readOnly) return rows;
  if (canDuplicate)
    rows.push({
      id: 'duplicate-block',
      label: `Duplicate ${noun}`,
      keywords: `${keywords} copy again repeat`,
      icon: 'duplicate',
      run: run.duplicate,
    });
  rows.push({
    id: 'move-block',
    label: `Move ${noun} to a new note`,
    keywords: `${keywords} selected text extract split separate page`,
    icon: 'new-note',
    run: run.move,
  });
  rows.push({
    id: 'delete-block',
    label: deleteBlockLabel(noun),
    keywords: `${keywords} remove erase`,
    careful: true,
    icon: deleteGlyph,
    run: run.delete,
  });
  return rows;
}

/** The row for a table that shows as text, because its dash line is wrong. */
export const repairTableRow = (run: () => void): PaletteAction => ({
  id: 'repair-table',
  label: 'Repair this table',
  keywords: 'fix broken grid columns rows dashes pipes text markdown',
  icon: 'table',
  run,
});

const isMany = (noun: BlockNoun): boolean =>
  noun === 'items' || noun === 'blocks';

export function blockCopyMessage(noun: BlockNoun, copied: boolean): string {
  return copied
    ? `The ${noun} ${isMany(noun) ? 'are' : 'is'} on the clipboard.`
    : `This browser could not copy the ${noun}.`;
}

export function blockDeletedMessage(noun: BlockNoun): string {
  return `${noun.charAt(0).toUpperCase()}${noun.slice(1)} deleted.`;
}

export const movedMessage = (name: string): string =>
  `Moved to "${name}". A link is in its place. If you undo, the text comes back and the new note stays.`;

/** The message when the note changed before its text could leave. */
export const copiedOutMessage = (name: string): string =>
  `"${name}" has the text. This note changed at that moment, so the text is still here too.`;

export const notReadMessage =
  'The app still reads this note, so nothing moved. Try again.';

export function notMovedMessage(isFull: boolean): string {
  return isFull
    ? 'This device is full, so nothing moved. Free space and try again.'
    : 'The new note could not be saved on this device, so nothing moved. Try again.';
}
