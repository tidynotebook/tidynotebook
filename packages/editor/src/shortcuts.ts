/** One row of the shortcut table that the shell renders. */
export type EditorShortcut = {
  /** The key combination, written for a reader of both platforms. */
  readonly keys: string;
  /** The combination of an Apple keyboard, when it is not `keys`. */
  readonly apple?: string;
  /** What the combination does, in one short sentence. */
  readonly description: string;
};

/**
 * The shortcuts of the note surface, in the order the dialog shows them.
 *
 * One table, one truth. The shell renders it; nothing in the dialog is
 * written a second time by hand.
 */
export const shortcuts: readonly EditorShortcut[] = [
  { keys: 'Cmd or Ctrl + S', description: 'Save the note' },
  {
    keys: 'Cmd or Ctrl + K',
    description: 'Insert a link in the note',
  },
  { keys: 'Cmd or Ctrl + P', description: 'Open the command palette' },
  { keys: 'Cmd or Ctrl + \\', description: 'Show or hide the sidebar' },
  {
    keys: 'Cmd or Ctrl + Shift + \\',
    description: 'Show or hide the side panel',
  },
  { keys: 'Cmd or Ctrl + ,', description: 'Open Settings' },
  { keys: 'Cmd or Ctrl + /', description: 'Show keyboard shortcuts' },
  { keys: 'Cmd or Ctrl + O', description: 'Open a note by name' },
  { keys: 'Cmd or Ctrl + F', description: 'Find in this note' },
  {
    keys: 'Cmd or Ctrl + H',
    // Cmd and H hides the application on a Mac.
    apple: 'Cmd or Ctrl + Alt + F',
    description: 'Find and replace in this note',
  },
  { keys: 'Escape', description: 'Close the find panel or the dialog' },
  { keys: 'F2', description: 'Edit the focused task in the list' },
  {
    keys: 'X or Shift + Up or Down',
    description: 'Select more than one task in the list',
  },
  { keys: 'T', description: 'Reschedule the focused task in the list' },
  {
    keys: '1 to 4',
    description: 'Set the priority of the focused task in the list',
  },
  {
    keys: 'Delete',
    // Cmd + Backspace is the move to Trash of a Mac, with no Ctrl form.
    apple: 'Delete or Cmd + Backspace',
    description: 'Move the focused task in the list to Trash',
  },
  { keys: 'Cmd or Ctrl + B', description: 'Bold' },
  { keys: 'Cmd or Ctrl + I', description: 'Italic' },
  { keys: 'Cmd or Ctrl + E', description: 'Inline code' },
  { keys: 'Cmd or Ctrl + Shift + X', description: 'Strike through' },
  { keys: 'Cmd or Ctrl + Shift + H', description: 'Highlight' },
  { keys: 'Cmd or Ctrl + 1 to 6', description: 'Heading level 1 to 6' },
  { keys: 'Cmd or Ctrl + Shift + 7', description: 'Ordered list' },
  { keys: 'Cmd or Ctrl + Shift + 8', description: 'Bullet list' },
  { keys: 'Cmd or Ctrl + Shift + 9', description: 'Task list' },
  { keys: 'Cmd or Ctrl + Shift + .', description: 'Block quote' },
  {
    keys: '/',
    description: 'Open the menu of all that you can insert',
  },
  { keys: 'Tab or Cmd or Ctrl + ]', description: 'Indent the list item' },
  {
    keys: 'Shift + Tab or Cmd or Ctrl + [',
    description: 'Outdent the list item',
  },
  { keys: 'Alt + Up arrow', description: 'Move the item, block or section up' },
  {
    keys: 'Alt + Down arrow',
    description: 'Move the item, block or section down',
  },
  {
    keys: 'Ctrl + Shift + [',
    apple: 'Cmd + Alt + [',
    description: 'Fold the section of the cursor',
  },
  {
    keys: 'Ctrl + Shift + ]',
    apple: 'Cmd + Alt + ]',
    description: 'Open the folded section on this line',
  },
  { keys: 'Shift + Enter', description: 'Start a new line in the same item' },
  {
    keys: 'Home',
    description: 'Go to the start of the text, then to the start of the line',
  },
  { keys: 'Tab', description: 'Move to the next cell of a table' },
  { keys: 'Shift + Tab', description: 'Move to the previous cell of a table' },
  {
    keys: 'Enter',
    description: 'Move to the cell below in a table, or add a row',
  },
  { keys: 'Enter', description: 'Leave a table from its empty last row' },
  { keys: 'Cmd or Ctrl + Enter', description: 'Toggle the task box' },
  { keys: 'Alt + Enter', description: 'Open the link or tag at the cursor' },
  { keys: 'Alt + Shift + Enter', description: 'Preview the linked note' },
];
