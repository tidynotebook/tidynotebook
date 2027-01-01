/** The keys that the frame reads on every page. */
import type { SearchableShortcut } from './shortcut-search.ts';

/** The key line that opens the shortcut list. */
export const shortcutsKeys = 'Cmd or Ctrl + /';
export const settingsKeys = 'Cmd or Ctrl + ,';
export const newNoteKeys = 'Cmd or Ctrl + Alt + N';
export const sidePanelKeys = 'Cmd or Ctrl + Shift + \\';

/** The rows of the shortcut list that the editor table does not hold. */
export const frameShortcuts: readonly SearchableShortcut[] = [
  { keys: newNoteKeys, description: 'New note' },
];

export type FrameKeyCommand =
  | 'loadPalette'
  | 'openPalette'
  | 'newNote'
  | 'toggleSidePanel'
  | 'toggleSidebar'
  | 'openSettings';

type KeyPress = Pick<
  KeyboardEvent,
  'key' | 'code' | 'metaKey' | 'ctrlKey' | 'shiftKey' | 'altKey'
> & { readonly isComposing: boolean };

/** What one key press does, or `null` for a key of the page. */
export function frameKeyCommand(
  press: Omit<KeyPress, 'isComposing'>,
): FrameKeyCommand | null {
  if (!press.metaKey && !press.ctrlKey) return null;
  if (press.shiftKey && press.code === 'Backslash') return 'toggleSidePanel';
  // AltGr reports Ctrl and Alt on Windows and types a letter such as `ń`, so
  // the letter must be the plain one there. Option changes the letter on a
  // Mac, where the key itself decides.
  if (press.altKey && !press.shiftKey) {
    const plain = press.key.toLowerCase() === 'n';
    if (plain || (press.metaKey && press.code === 'KeyN')) return 'newNote';
  }
  switch (press.key.toLowerCase()) {
    // The modifier goes down before the letter, so the palette code loads
    // while the person reaches for P and the first open does not wait.
    case 'control':
    case 'meta':
      return 'loadPalette';
    case 'p':
    case 'o':
      return 'openPalette';
    case '\\':
      return 'toggleSidebar';
    case ',':
      return 'openSettings';
    default:
      return null;
  }
}

/** Whether a key press asks for the list of keyboard shortcuts. */
export function isShortcutsKey(press: KeyPress) {
  return (
    press.key === '/' &&
    (press.metaKey || press.ctrlKey) &&
    !press.altKey &&
    !press.isComposing
  );
}
