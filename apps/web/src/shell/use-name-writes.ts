import { useEffect, useMemo, useState } from 'react';
import type { NoteSummary, TreeNode } from '../lib/note-list.ts';
import type { TreeAction, TreeTarget } from '../lib/tree-actions.ts';
import {
  keyAfterWrite,
  shownNameWrites,
  waitsForName,
  withoutNewPlaces,
  writtenName,
  type NameWrite,
} from '../lib/tree-name-writes.ts';
import type { ActionableRow } from '../lib/tree-rows.ts';

/** The renames of the tree that the list of notes does not show yet. */
export function useNameWrites(
  notes: readonly NoteSummary[],
  nodes: readonly TreeNode[],
) {
  const [writes, setWrites] = useState<readonly NameWrite[]>([]);
  const shown = useMemo(() => shownNameWrites(writes, notes), [writes, notes]);
  // A write that the list shows must go. A later rename back to the old path
  // would else show its name again.
  useEffect(() => setWrites(shown), [shown]);
  return {
    nodes: useMemo(() => withoutNewPlaces(nodes, shown), [nodes, shown]),
    begin: (write: NameWrite): void =>
      setWrites((current) => [...current, write]),
    /** Takes the new name back, because nothing was written. */
    failed: (write: NameWrite): void =>
      setWrites((current) =>
        current.filter(({ target }) => target !== write.target),
      ),
    nameOf: (row: Pick<ActionableRow, 'key' | 'name'>): string =>
      writtenName(shown, row.key) ?? row.name,
    /**
     * The key that a row gets from a rename. The render that shows the new
     * rows still needs it, so it reads every write.
     */
    keyAfter: (key: string) => keyAfterWrite(writes, key),
    waits: (action: TreeAction, targets: readonly TreeTarget[]): boolean =>
      waitsForName(shown, action, targets),
  };
}
