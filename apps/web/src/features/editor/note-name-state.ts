/**
 * The path of the open note and the words in its name field.
 *
 * The field holds words that the person is still typing. Only a commit moves
 * the path (`lib/note-name-commit.ts`), so a half-typed name is never written.
 * The path belongs to the store: a move, a tree drag and a rename in the tree
 * write it through `LocalStore.moveFiles`, and the editor adopts it from the
 * save snapshot (record 0032). While the store is the older statement of the
 * name, the editor does not adopt it and the typed words survive.
 */
import { createFactStore, sameMembers } from '../../lib/fact-store.ts';
import type { FactStore } from '../../lib/fact-store.ts';
import { baseNameOf, displayNoteName, folderOf } from '../../lib/note-name.ts';
import {
  commitNoteName,
  nameStillPending,
} from '../../lib/note-name-commit.ts';

/** A note that can hold a name already. */
export type NamedNote = { readonly fileId: string; readonly path: string };

/** What the name field shows. */
export type NoteNameView = {
  readonly name: string;
  /** Why the name cannot be kept, or an empty text. */
  readonly problem: string;
};

export type NoteNameState = {
  readonly view: FactStore<NoteNameView>;
  readonly path: { readonly current: string };
  /** Whether the field holds words that are not the name of the note yet. */
  readonly typing: () => boolean;
  /** Changes the words in the field and nothing else. */
  readonly type: (words: string) => void;
  /** Gives the field back the name that the note has. */
  readonly revert: () => void;
  /** Keeps the typed name, or states why it cannot be kept. */
  readonly commit: (
    notes: readonly NamedNote[],
    fileId: string,
  ) => 'kept' | 'renamed' | 'refused';
  /** Takes the path of the store. Answers whether the path changed. */
  readonly adopt: (path: string | null) => boolean;
  /** Takes a path that this editor chose, which the store lacks. */
  readonly rename: (path: string) => void;
  readonly refuse: (problem: string) => void;
  /** States the path that a write of this editor put in the store. */
  readonly stored: (path: string) => void;
};

const shownName = (path: string): string => displayNoteName(baseNameOf(path));

/** Holds the name of the note that opened with `initialPath`. */
export function createNoteNameState(initialPath: string): NoteNameState {
  const path = { current: initialPath };
  const view = createFactStore<NoteNameView>(
    { name: shownName(initialPath), problem: '' },
    sameMembers,
  );
  let typing = false;
  let pending = false;
  return {
    view,
    path,
    typing: () => typing,
    type: (words) => {
      typing = true;
      view.set({ name: words, problem: '' });
    },
    revert: () => {
      typing = false;
      view.set({ name: shownName(path.current), problem: '' });
    },
    commit: (notes, fileId) => {
      // The blur that follows Enter and Escape lands here with nothing typed.
      if (!typing) return 'kept';
      const outcome = commitNoteName({
        typed: view.get().name,
        folder: folderOf(path.current),
        currentPath: path.current,
        notes,
        fileId,
      });
      if (outcome.kind === 'refused') {
        view.set({ ...view.get(), problem: outcome.problem });
        return 'refused';
      }
      typing = false;
      view.set({ name: outcome.name, problem: '' });
      if (outcome.kind === 'unchanged') return 'kept';
      path.current = outcome.path;
      pending = true;
      return 'renamed';
    },
    adopt: (next) => {
      if (next === null || next === path.current || typing || pending)
        return false;
      path.current = next;
      view.set({ name: shownName(next), problem: '' });
      return true;
    },
    rename: (next) => {
      path.current = next;
      pending = true;
      view.set({ ...view.get(), name: shownName(next) });
    },
    refuse: (problem) => view.set({ ...view.get(), problem }),
    stored: (saved) => {
      // A newer name, such as the name of a heading that a version gave while
      // the write ran, stays pending, so a later read of the store cannot put
      // the older path back.
      pending = nameStillPending(saved, path);
    },
  };
}
