import type { EditorShortcut } from './keymaps.ts';

/** The keys of the focused row in a task list. */
export const taskShortcuts: readonly EditorShortcut[] = [
  { keys: 'F2', description: 'Edit the focused task in the list' },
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
];
