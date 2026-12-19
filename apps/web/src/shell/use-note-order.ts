import {
  type NoteOrder,
  parseNoteOrder,
  noteOrderStorageKey,
} from '../lib/note-order.ts';
import { useState, useCallback } from 'react';

/** Reads the order a person chose, without trusting the stored value. */
function readNoteOrder(): NoteOrder {
  try {
    return parseNoteOrder(window.localStorage.getItem(noteOrderStorageKey));
  } catch {
    return parseNoteOrder(null);
  }
}

/** The order of the notes in the tree, and how to change it. */
export type NoteOrderControl = {
  readonly order: NoteOrder;
  readonly setOrder: (order: NoteOrder) => void;
};

/**
 * Keeps the order of the notes in the tree across reloads (decision 0093).
 *
 * The order is a choice of this person on this device, like the open folders
 * and the width of the sidebar, so it lives in browser settings and never
 * reaches the account. It is one choice for every workspace.
 */
export function useNoteOrder(): NoteOrderControl {
  const [order, setOrderState] = useState<NoteOrder>(readNoteOrder);

  const setOrder = useCallback((next: NoteOrder): void => {
    setOrderState(next);
    try {
      window.localStorage.setItem(noteOrderStorageKey, next);
    } catch {
      // The tree still sorts when browser preference storage fails.
    }
  }, []);

  return { order, setOrder };
}
