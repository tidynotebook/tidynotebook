/** The keys that the frame reads on every page. */

/** The key line that opens the shortcut list. */
export const shortcutsKeys = 'Cmd or Ctrl + /';

export type FrameKeyCommand =
  | 'loadPalette'
  | 'openPalette'
  | 'toggleSidePanel'
  | 'toggleSidebar'
  | 'openSettings';

type KeyPress = Pick<
  KeyboardEvent,
  'key' | 'code' | 'metaKey' | 'ctrlKey' | 'shiftKey' | 'altKey'
> & { readonly isComposing: boolean };

/** What one key press does, or `null` for a key of the page. */
export function frameKeyCommand(
  press: Omit<KeyPress, 'altKey' | 'isComposing'>,
): FrameKeyCommand | null {
  if (!press.metaKey && !press.ctrlKey) return null;
  if (press.shiftKey && press.code === 'Backslash') return 'toggleSidePanel';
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
