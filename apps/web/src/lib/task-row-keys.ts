/**
 * What a key does on the focused row of a task list.
 *
 * The rule is pure, so `task-row-keys.test.ts` states each key.
 */
import type { Task } from '@tidynotebook/core';

/** One key press, as the rule reads it. */
export type TaskRowKey = {
  readonly key: string;
  readonly ctrlKey: boolean;
  readonly metaKey: boolean;
  readonly altKey: boolean;
  /** Whether the key is held down. */
  readonly repeat: boolean;
};

export type TaskRowKeyIntent =
  | 'next'
  | 'previous'
  | 'complete'
  | 'open'
  | 'edit'
  | 'reschedule'
  | 'trash'
  | { readonly priority: Task['priority'] };

/** The intent of one key press, or `null` for a key the row leaves alone. */
export function taskRowKeyIntent(press: TaskRowKey): TaskRowKeyIntent | null {
  if (press.altKey || press.ctrlKey) return null;
  // Cmd + Backspace is the move to Trash of a Mac.
  if (press.metaKey)
    return press.key === 'Backspace' && !press.repeat ? 'trash' : null;
  if (press.key === 'ArrowDown') return 'next';
  if (press.key === 'ArrowUp') return 'previous';
  // A held key would change one row after the other.
  if (press.repeat) return null;
  switch (press.key) {
    case ' ':
      return 'complete';
    case 'Enter':
      return 'open';
    case 'F2':
      return 'edit';
    case 't':
    case 'T':
      return 'reschedule';
    case 'Delete':
      return 'trash';
    case '1':
      return { priority: 1 };
    case '2':
      return { priority: 2 };
    case '3':
      return { priority: 3 };
    case '4':
      return { priority: 4 };
    default:
      return null;
  }
}
