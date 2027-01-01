import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { onFolderMoved } from '../features/folders/move-signal.ts';
import type {
  ChosenMoves,
  MoveResult,
} from '../features/folders/apply-moves.ts';
import { followFolder, presentPath } from '../lib/folder-moves.ts';
import {
  openRename,
  renameStep,
  type RenameEffect,
  type RenameEvent,
  type RenameField,
} from '../lib/tree-rename-field.ts';
import {
  renamePlan,
  renameStartName,
  type RenameTarget,
} from '../lib/tree-rename.ts';
import { folderRowKey } from '../lib/tree-rows.ts';
import type { FilesValue } from './files-context.ts';

/** The row that a rename in place edits, and its field. */
type Renaming = {
  /** Two renames of one row have one key, so each rename has its own number. */
  readonly id: number;
  /** The folder of the row, or `null` for the row of a note. */
  readonly rowFolder: string | null;
  readonly target: RenameTarget;
  readonly field: RenameField;
  /** The person read where the note is now, so the next try starts there. */
  readonly toldPlace: boolean;
};

/** The one name of the tree that is a field, and the write that keeps it. */
export function useTreeRename({
  files,
  knownFolders,
  write,
  folderMoved,
  holdFolder,
  say,
  focusRow,
  focusWhenShown,
}: {
  readonly files: FilesValue;
  /** Every folder the tree can show, which a rename must not take. */
  readonly knownFolders: readonly string[];
  readonly write: (
    chosen: Omit<ChosenMoves, 'emptyFolders'>,
  ) => Promise<MoveResult>;
  readonly folderMoved: (from: string, to: string) => void;
  /** Keeps the row of this folder in the tree while its name is a field. */
  readonly holdFolder: (folder: string | null) => void;
  readonly say: (problem: string | null) => void;
  readonly focusRow: (key: string) => void;
  readonly focusWhenShown: (key: string) => void;
}) {
  const [renaming, setRenaming] = useState<Renaming | null>(null);
  // The field lives in a reference as well, because one gesture sends several
  // events before React renders again: Escape gives the focus back, and the
  // blur that follows must read the field that Escape closed.
  const newest = useRef<Renaming | null>(null);
  const lastId = useRef(0);
  function show(next: Renaming | null): void {
    newest.current = next;
    setRenaming(next);
  }
  useEffect(
    () =>
      // An earlier move of this person can end while the field is open.
      onFolderMoved(({ folder }) => {
        const current = newest.current;
        if (current?.target.kind !== 'folder') return;
        const path = followFolder(current.target.path, folder);
        newest.current = { ...current, target: { kind: 'folder', path } };
        setRenaming(newest.current);
      }),
    [],
  );
  // While the name is written, the row has the notes of the folder or the
  // folder has its new row, so a held row would show the folder two times.
  const held = renaming?.field.phase === 'editing' ? renaming.rowFolder : null;
  useLayoutEffect(() => holdFolder(held), [held, holdFolder]);
  function step(current: Renaming, event: RenameEvent) {
    const { field, effect } = renameStep(current.field, event);
    show(field.phase === 'closed' ? null : { ...current, field });
    return { field, effect };
  }

  const placeOf = ({ target, toldPlace }: Renaming): RenameTarget =>
    toldPlace && target.kind === 'note'
      ? { ...target, path: presentPath(files.notes, target) }
      : target;

  /** Writes the name that the field keeps, and reports how the keep ended. */
  async function keep(started: Renaming, field: RenameField): Promise<void> {
    const report = (event: RenameEvent): RenameEffect => {
      // A keep reports to its own field. A rename that a person started on
      // this row or another one while this one wrote is not this field.
      const current = newest.current;
      return current?.id === started.id ? step(current, event).effect : 'none';
    };
    const refuse = (problem: string): void => {
      say(problem);
      report({ kind: 'refused' });
    };
    // The row takes the focus back only when the focus is still in the
    // field, as after Enter. A person who moved away keeps the focus where
    // it went (lib/tree-rename-field.ts). The row of a renamed folder has a
    // new key, so it takes the focus once the tree renders it.
    const kept = (key: string): void => {
      if (report({ kind: 'kept' }) === 'give-back') focusWhenShown(key);
    };
    const plan = renamePlan(placeOf(started), field.value, files, knownFolders);
    if (plan.kind === 'refused') {
      refuse(plan.problem);
      return;
    }
    if (plan.kind === 'unchanged') {
      kept(field.key);
      return;
    }
    const { moves, folder } = plan;
    const done = await write({ moves, folders: folder ? [folder] : [] });
    if (done.problem !== null) {
      refuse(done.problem);
      const current = newest.current;
      if (current?.id === started.id) show({ ...current, toldPlace: true });
      return;
    }
    for (const { from, to } of done.folders) folderMoved(from, to);
    say(null);
    const [moved] = done.folders;
    kept(moved ? folderRowKey(moved.to) : field.key);
  }

  return {
    field: renaming?.field ?? null,
    start: (key: string, target: RenameTarget): void => {
      say(null);
      lastId.current += 1;
      show({
        id: lastId.current,
        rowFolder: target.kind === 'folder' ? target.path : null,
        target,
        field: openRename(key, renameStartName(target)),
        toldPlace: false,
      });
    },
    /**
     * Sends one event to the field. Each event acts once, so the blur that
     * follows Escape or Enter keeps nothing (lib/tree-rename-field.ts).
     */
    send: (event: RenameEvent): void => {
      const current = newest.current;
      if (current === null) return;
      const { field, effect } = step(current, event);
      if (effect === 'give-back') {
        say(null);
        focusRow(field.key);
      } else if (effect === 'keep') void keep(current, field);
      else if (event.kind === 'type') say(null);
    },
  };
}
