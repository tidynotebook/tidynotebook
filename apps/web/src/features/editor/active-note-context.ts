import type { EditorView } from '@tidynotebook/editor';
import { createContext, useContext } from 'react';
import type { ActiveNote } from '../../lib/active-note.ts';

/** How the open note screen tells the panels about its editor. */
export type ActiveNoteControl = {
  /** Registers the view of the open note. Pass null when it closes. */
  readonly register: (view: EditorView | null) => void;
  /** Reports that the text of the open note changed. */
  readonly announce: () => void;
  readonly selectText: (read: (() => string) | null) => void;
};

export const ActiveNoteContext = createContext<ActiveNote<EditorView> | null>(
  null,
);

export const ActiveNoteControlContext = createContext<ActiveNoteControl | null>(
  null,
);

export const SelectedNoteTextContext = createContext<string | null>(null);

/** Reads the editor of the open note. A panel outside the scope fails here. */
export function useActiveNote(): ActiveNote<EditorView> {
  const note = useContext(ActiveNoteContext);
  if (note === null)
    throw new Error('A panel of the open note needs an active note scope.');
  return note;
}

export function useSelectedNoteText(): string | null {
  return useContext(SelectedNoteTextContext);
}

/** Takes the channel of the open note. A screen outside the scope fails here. */
export function useActiveNoteControl(): ActiveNoteControl {
  const control = useContext(ActiveNoteControlContext);
  if (control === null)
    throw new Error('The note screen needs an active note scope.');
  return control;
}
