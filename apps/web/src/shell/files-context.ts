import type { NoteSummary, NameInUse } from '../lib/note-list.ts';
import { createContext, useContext } from 'react';
import type { NoteChoice } from '@tidynotebook/editor';

/** What every screen reads about the notes of the open area. */
export type FilesValue = {
  readonly notes: readonly NoteSummary[];
  /**
   * Every name that a new or a renamed note avoids: the listed notes and the
   * paths that the server holds or may hold besides. Each check of a free name
   * reads this list, never `notes` alone.
   */
  readonly namesInUse: readonly NameInUse[];
  /** The path of each note: the same array until a path changes. */
  readonly paths: readonly string[];
  /** The server has not answered yet, so a note can be missing from `notes`. */
  readonly loading: boolean;
  /**
   * The rows can be drawn: the server answered, or this device holds the
   * workspace. Code that needs the complete list reads `loading`.
   */
  readonly shown: boolean;
  /**
   * The server answered, failed or took more than 5 seconds, and the notes of
   * this device are read or its storage did not open. A name that is not in
   * the list before that can still be in use.
   */
  readonly complete: boolean;
  readonly listUnavailable: boolean;
  /** Every folder that the note paths imply, sorted by path. */
  readonly folders: readonly string[];
  /**
   * Folders that a person made and that hold no note yet.
   *
   * A folder is only a part of a note path, so the server cannot describe an
   * empty one. This device remembers a folder until the person deletes it,
   * and no placeholder note is created.
   */
  readonly emptyFolders: readonly string[];
  /** Remembers one more folder on this device. */
  readonly addEmptyFolder: (folder: string) => void;
  /** Follows a folder rename or move with the remembered empty folders. */
  readonly moveEmptyFolders: (fromFolder: string, toFolder: string) => void;
  /** Forgets a folder and everything below it after a folder left the tree. */
  readonly removeEmptyFolders: (folder: string) => void;
  /**
   * What the person reads when the area holds more notes than the list.
   *
   * The value is `null` while the list holds every note. The tree shows the
   * sentence as it is, so a person always knows when the list is shorter than
   * the area, and how to reach a note that is not in it.
   */
  readonly limitNotice: string | null;
  /** Reads the server list again, for example after a restore. */
  readonly reload: () => void;
};

export const FilesContext = createContext<FilesValue>({
  notes: [],
  namesInUse: [],
  paths: [],
  loading: true,
  shown: false,
  complete: false,
  listUnavailable: false,
  folders: [],
  emptyFolders: [],
  addEmptyFolder: () => {},
  moveEmptyFolders: () => {},
  removeEmptyFolders: () => {},
  limitNotice: null,
  reload: () => {},
});

export const LocalLinkNotes = createContext<readonly NoteChoice[]>([]);

export function useLocalLinkNotes(): readonly NoteChoice[] {
  return useContext(LocalLinkNotes);
}

/** Reads the notes of the open area. */
export function useFiles(): FilesValue {
  return useContext(FilesContext);
}
