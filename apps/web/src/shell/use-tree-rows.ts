import { useMemo } from 'react';
import { useViewSwitch } from '../app/use-view-switch.ts';
import { folderCountsShown } from '../lib/folder-counts.ts';
import type { TreeNode } from '../lib/note-list.ts';
import {
  actionableKeys,
  isActionable,
  visibleTreeRows,
} from '../lib/tree-rows.ts';
import { useContentRowWindow } from './content-row-window.ts';

/** The rows a person can see, and the window of them that the page holds. */
export function useTreeRows(
  nodes: readonly TreeNode[],
  openFolders: ReadonlySet<string>,
  focusKey: string | null,
) {
  const withCounts = useViewSwitch(folderCountsShown);
  const rows = useMemo(
    () => visibleTreeRows(nodes, openFolders, withCounts),
    [nodes, openFolders, withCounts],
  );
  const order = useMemo(() => actionableKeys(rows), [rows]);
  const keys = useMemo(() => rows.map((row) => row.key), [rows]);
  const rowByKey = useMemo(
    () =>
      new Map(
        rows.flatMap((row) =>
          isActionable(row) ? [[row.key, row] as const] : [],
        ),
      ),
    [rows],
  );
  const indexByKey = useMemo(
    () => new Map(keys.map((key, index) => [key, index] as const)),
    [keys],
  );
  const inView = useContentRowWindow(
    keys,
    focusKey === null ? null : (indexByKey.get(focusKey) ?? null),
  );
  const rendered = inView.indexes.flatMap((index) => rows[index] ?? []);
  return { rows, order, rowByKey, indexByKey, inView, rendered };
}
