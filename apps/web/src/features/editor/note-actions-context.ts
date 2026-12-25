import type { PaletteAction } from '../../lib/palette-items.ts';
import type { FoldAction, FormatActionId } from '@tidynotebook/editor';
import type { FormatPaletteRow } from '../../lib/format-toolbar.ts';
import { createContext, useContext, useEffect } from 'react';

/** What the open note screen can do on request. */
export type NoteScreenActions = {
  readonly fileId: string;
  readonly headingLinkAction: PaletteAction;
  /** Deletes the open note, tells the person, and leaves for the note list. */
  readonly deleteAndLeave: (() => void) | null;
  /** Opens the Move to folder dialog of the open note. */
  readonly moveToFolder: (() => void) | null;
  /** Copies the open note into a new note beside it. */
  readonly duplicate: (() => void) | null;
  /** Makes a task from the line at the cursor, or from the selected lines. */
  readonly makeTask: (() => void) | null;
  /** Opens the image chooser of the open editor. */
  readonly attachImage: (() => void) | null;
  /** Saves the open note as one Markdown file on this device. */
  readonly exportMarkdown: (() => void) | null;
  /** Saves the open note as one HTML file on this device. */
  readonly exportHtml: () => void;
  readonly printNote: () => void;
  /** Copies the whole Markdown text of the open editor to the clipboard. */
  readonly copyMarkdown: (() => void) | null;
  /** Opens the dialog that gives the open note to another app. */
  readonly share: (() => void) | null;
  /** Opens the dialog that publishes the open note as a read-only link. */
  readonly publish: (() => void) | null;
  /**
   * Runs one format action on the open editor, as a tool of the row does.
   */
  readonly format: ((id: FormatActionId) => void) | null;
  /**
   * The formatting rows of the palette for where the caret stands now. The
   * open note gives them, so the frame loads no editor code.
   */
  readonly formatRows: () => readonly FormatPaletteRow[];
  /** The palette rows for the block at the cursor, read as `formatRows`. */
  readonly blockRows: () => readonly PaletteAction[];
  /** Folds the sections of the open note on this device, or opens them. */
  readonly fold: (action: FoldAction) => void;
  /** The folds that change something now, read as `formatRows`. */
  readonly foldActions: () => readonly FoldAction[];
  /**
   * Fills one template note and writes it over the selection of the open
   * editor.
   */
  readonly insertTemplate: ((templateFileId: string) => void) | null;
};

export type NoteActionsChannel = {
  readonly actions: NoteScreenActions | null;
  readonly register: (actions: NoteScreenActions | null) => void;
};

export const NoteActionsContext = createContext<NoteActionsChannel>({
  actions: null,
  register: () => {},
});

/** Reads what the open note screen can do, or `null` on another screen. */
export function useNoteActions(): NoteScreenActions | null {
  return useContext(NoteActionsContext).actions;
}

/**
 * Registers the actions of the open note screen while it is mounted.
 *
 * The note screen passes one stable object, so a keystroke that only changes
 * the buffer does not re-register. The shell reads the object and offers each
 * action in the command palette.
 */
export function useRegisterNoteActions(actions: NoteScreenActions): void {
  const { register } = useContext(NoteActionsContext);
  useEffect(() => {
    register(actions);
    return () => {
      register(null);
    };
  }, [register, actions]);
}
