import { useRef, useState } from 'react';
import type { PathMove } from '../lib/folder-moves.ts';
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
import { nameWriteOf } from '../lib/tree-name-writes.ts';
import type { FilesValue } from './files-context.ts';
import type { useNameWrites } from './use-name-writes.ts';

/** The row that a rename in place edits, and its field. */
type Renaming = {
  readonly target: RenameTarget;
  readonly field: RenameField;
};

/** The one name of the tree that is a field, and the write that keeps it. */
export function useTreeRename({
  files,
  knownFolders,
  names,
  write,
  folderMoved,
  say,
  focusRow,
  focusWhenShown,
}: {
  readonly files: FilesValue;
  /** Every folder the tree can show, which a rename must not take. */
  readonly knownFolders: readonly string[];
  /** The names that the tree shows until the list has them. */
  readonly names: Pick<ReturnType<typeof useNameWrites>, 'begin' | 'failed'>;
  /** Gives back why the write stopped, or `null`. */
  readonly write: (moves: readonly PathMove[]) => Promise<string | null>;
  readonly folderMoved: (from: string, to: string) => void;
  readonly say: (problem: string | null) => void;
  readonly focusRow: (key: string) => void;
  readonly focusWhenShown: (key: string) => void;
}) {
  const [renaming, setRenaming] = useState<Renaming | null>(null);
  // The field lives in a reference as well, because one gesture sends several
  // events before React renders again: Escape gives the focus back, and the
  // blur that follows must read the field that Escape closed.
  const newest = useRef<Renaming | null>(null);
  function show(next: Renaming | null): void {
    newest.current = next;
    setRenaming(next);
  }
  function step(current: Renaming, event: RenameEvent) {
    const { field, effect } = renameStep(current.field, event);
    show(field.phase === 'closed' ? null : { ...current, field });
    return { field, effect };
  }

  /** Writes the name that the field keeps, and reports how the keep ended. */
  async function keep(target: RenameTarget, field: RenameField): Promise<void> {
    const report = (event: RenameEvent): RenameEffect => {
      // A keep reports to its own field. A rename that a person started on
      // another row while this one wrote is not this field.
      const current = newest.current;
      return current?.field.key === field.key
        ? step(current, event).effect
        : 'none';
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
    const plan = renamePlan(target, field.value, files, knownFolders);
    if (plan.kind === 'refused') {
      refuse(plan.problem);
      return;
    }
    if (plan.kind === 'unchanged') {
      kept(field.key);
      return;
    }
    say(null);
    const name = nameWriteOf(
      target,
      plan.moves,
      plan.folder?.to ?? null,
      files.notes,
    );
    if (name !== null) {
      names.begin(name);
      kept(field.key);
    }
    if (plan.moves.length > 0) {
      const problem = await write(plan.moves);
      if (problem !== null) {
        if (name !== null) names.failed(name);
        refuse(problem);
        return;
      }
    }
    if (plan.folder) folderMoved(plan.folder.from, plan.folder.to);
    say(null);
    kept(plan.folder ? folderRowKey(plan.folder.to) : field.key);
  }

  return {
    field: renaming?.field ?? null,
    start: (key: string, target: RenameTarget): void => {
      say(null);
      show({ target, field: openRename(key, renameStartName(target)) });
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
      } else if (effect === 'keep') void keep(current.target, field);
      else if (event.kind === 'type') say(null);
    },
  };
}
