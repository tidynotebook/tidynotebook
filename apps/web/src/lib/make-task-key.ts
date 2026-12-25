import type { ShortcutRow } from './tree-shortcuts.ts';

/** The key that makes a task from a line, as the shortcut list shows it. */
export const makeTaskShortcut: ShortcutRow = {
  keys: 'Cmd or Ctrl + Shift + Enter',
  description: 'Make a task from the line of a note',
};

export function isMakeTaskKey(
  press: Pick<
    KeyboardEvent,
    | 'key'
    | 'shiftKey'
    | 'altKey'
    | 'metaKey'
    | 'ctrlKey'
    | 'isComposing'
    | 'repeat'
  >,
): boolean {
  return (
    press.key === 'Enter' &&
    press.shiftKey &&
    !press.altKey &&
    press.metaKey !== press.ctrlKey &&
    !press.isComposing &&
    !press.repeat
  );
}
