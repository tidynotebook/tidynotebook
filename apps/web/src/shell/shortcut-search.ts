/**
 * The filter of the keyboard shortcuts dialog.
 *
 * A person searches by the action ("link") or by the keys they see on the cap
 * ("ctrl k", "⌘K", "Command"). So each row matches its description, the key
 * line of the table and the cap signs and key names of this device. Every
 * word of the query must match, in any order. Spaces around `+` do not
 * count, so "ctrl+k" and "Ctrl + K" find the same row.
 */
import { appleKeyboard, keyHintParts } from './modifier-key.ts';

/** One row of the shortcut table, as the filter reads it. */
export type SearchableShortcut = {
  readonly keys: string;
  readonly apple?: string | undefined;
  readonly description: string;
};

function normalized(text: string): string {
  return text.toLowerCase().replace(/\s*\+\s*/g, '+');
}

function searchText(shortcut: SearchableShortcut, apple: boolean): string {
  const line =
    apple && shortcut.apple !== undefined ? shortcut.apple : shortcut.keys;
  const caps = keyHintParts(line, apple).flatMap((part) =>
    part.kind === 'key' ? [part.cap] : [],
  );
  const signs = caps.map((cap) => cap.sign);
  const names = caps.map((cap) => cap.name);
  return normalized(
    [
      shortcut.description,
      shortcut.keys,
      shortcut.apple ?? '',
      names.join(' '),
      names.join('+'),
      signs.join(' '),
      signs.join('+'),
      signs.join(''),
    ].join('\n'),
  );
}

/** The rows that match the query, in table order. */
export function filterShortcuts<Row extends SearchableShortcut>(
  shortcuts: readonly Row[],
  query: string,
  apple: boolean = appleKeyboard,
): readonly Row[] {
  const words = normalized(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) return shortcuts;
  return shortcuts.filter((shortcut) => {
    const text = searchText(shortcut, apple);
    return words.every((word) => text.includes(word));
  });
}
