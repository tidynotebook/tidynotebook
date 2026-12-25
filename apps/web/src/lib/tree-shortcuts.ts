/** One row of the keyboard shortcuts dialog. */
export type ShortcutRow = {
  /** The key combination, written for a reader of both platforms. */
  readonly keys: string;
  /** The combination of an Apple keyboard, when it is not `keys`. */
  readonly apple?: string;
  /** What the combination does, in one short sentence. */
  readonly description: string;
};

/**
 * The keys of the tree, as the keyboard shortcuts dialog lists them.
 *
 * `tree-keys.test.ts` presses every key of this table and checks that the
 * rule above gives each intent, so the table and the rule cannot drift apart.
 */
export const treeShortcuts: readonly ShortcutRow[] = [
  {
    keys: 'Up arrow or Down arrow',
    description: 'Move between the rows of the sidebar',
  },
  { keys: 'Home or End', description: 'Go to the first or last sidebar row' },
  {
    keys: 'Right arrow or Left arrow',
    description: 'Open or close the folder in the sidebar',
  },
  { keys: 'Enter', description: 'Open the focused sidebar row' },
  { keys: 'F2', description: 'Rename the focused sidebar row' },
  {
    keys: 'Space',
    description: 'Add the focused row to the sidebar selection',
  },
  {
    keys: 'Shift + Up arrow or Shift + Down arrow',
    description: 'Extend the sidebar selection',
  },
  { keys: 'Cmd or Ctrl + A', description: 'Select every row of the sidebar' },
  { keys: 'Escape', description: 'Clear the sidebar selection' },
  {
    keys: 'Delete',
    // Cmd + Backspace is the move to Trash of a Mac, with no Ctrl form.
    apple: 'Delete or Cmd + Backspace',
    description: 'Move the selected sidebar rows to Trash',
  },
  {
    keys: 'Shift + F10 or Menu',
    description: 'Open the menu of the sidebar selection',
  },
];
