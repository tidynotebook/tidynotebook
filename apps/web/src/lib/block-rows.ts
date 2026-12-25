/** The palette rows and the messages for the block at the cursor of a note. */
import type { BlockNoun } from '@tidynotebook/editor';
import { deleteBlockLabel, deleteGlyph } from './delete-label.ts';
import type { PaletteAction } from './palette-items.ts';

const keywords = 'block paragraph section item part selection';

/** The rows of one block. A person who only reads can copy it. */
export function blockRows(
  block: { readonly noun: BlockNoun; readonly canDuplicate: boolean },
  readOnly: boolean,
  run: Readonly<Record<'copy' | 'duplicate' | 'delete', () => void>>,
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
    id: 'delete-block',
    label: deleteBlockLabel(noun),
    keywords: `${keywords} remove erase`,
    careful: true,
    icon: deleteGlyph,
    run: run.delete,
  });
  return rows;
}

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
