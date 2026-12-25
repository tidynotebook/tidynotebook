import { keyHintParts, appleKeyboard } from '../../shell/modifier-key.ts';
import { slashMenuCommands, keySignsText } from '../../lib/format-toolbar.ts';

/** The key caps of one key line on this device. */
export function signsOf(keys: string | null): readonly string[] {
  return keys === null
    ? []
    : keyHintParts(keys).flatMap((part) =>
        part.kind === 'key' ? [part.cap.sign] : [],
      );
}

/**
 * The blocks of the slash menu, with the keys of this device (issue 259).
 * A touch screen shows no keys, as `KeyHint` does. The platform cannot change
 * while the page is open, so they are built once.
 */
export const toolSlashCommands = slashMenuCommands((keys) =>
  window.matchMedia('(pointer: coarse)').matches
    ? null
    : keySignsText(signsOf(keys), appleKeyboard),
);
