import type { KeyboardEvent, MouseEvent, RefObject } from 'react';
import {
  hasVisibleFocus,
  showFocusRing,
  type MenuAnchor,
} from '@tidynotebook/ui';
import type { TreeAction } from '../lib/tree-actions.ts';
import { treeKeyIntent, type TreeKey } from '../lib/tree-keys.ts';
import { isFieldKey, rowKeyOf, treeKeyAction } from '../lib/tree-navigation.ts';
import {
  folderRowKey,
  type ActionableRow,
  type TreeRowEntry,
} from '../lib/tree-rows.ts';
import { isRowSelected } from '../lib/tree-selection.ts';
import type { TreeEvent, TreeState } from '../lib/tree-state.ts';
import { anchorOf } from './tree-anchor.ts';

type TreeKeyPress = TreeKey &
  Pick<KeyboardEvent, 'target' | 'preventDefault' | 'stopPropagation'>;

/** Turns the clicks and the keys on the rows into the acts of the tree. */
export function treeGestures({
  rows,
  order,
  state: { selection, focusKey },
  send,
  openKey,
  selectedFolder,
  elements,
  focusRow,
  openNote,
  selectFolder,
  toggleFolder,
  openMenu,
  run,
  keysFor,
}: {
  readonly rows: readonly TreeRowEntry[];
  readonly order: readonly string[];
  readonly state: TreeState;
  readonly send: (event: TreeEvent) => void;
  /** The row of the open note, or `null` while the tree does not show it. */
  readonly openKey: string | null;
  readonly selectedFolder: string;
  readonly elements: RefObject<Map<string, HTMLElement>>;
  readonly focusRow: (key: string) => void;
  readonly openNote: (fileId: string) => void;
  readonly selectFolder: (path: string) => void;
  readonly toggleFolder: (path: string) => void;
  readonly openMenu: (
    key: string,
    anchor: MenuAnchor,
    keyboard?: boolean,
  ) => void;
  readonly run: (action: TreeAction, keys: readonly string[]) => void;
  /** The rows an action started from one row acts on. */
  readonly keysFor: (key: string) => readonly string[];
}) {
  function click(event: MouseEvent, row: ActionableRow): void {
    const { key } = row;
    if (event.metaKey || event.ctrlKey) {
      event.preventDefault();
      send({ kind: 'toggle', key, current: openKey });
    } else if (event.shiftKey) {
      event.preventDefault();
      send({ kind: 'range', key, from: focusKey ?? openKey, order });
    } else {
      send({ kind: 'focus', key });
      if (row.kind === 'note') openNote(row.note.fileId);
      else selectFolder(row.path);
    }
  }

  /**
   * Runs an action of a key on a row that a person sees marked: open, selected
   * or with the focus ring. The focus can stay on a row with no mark, for
   * example after its menu closed. The first press then only shows the ring.
   */
  function runOnMarked(
    action: TreeAction,
    key: string,
    keys: readonly string[],
  ): void {
    const element = elements.current.get(key);
    const marked =
      key === openKey ||
      key === folderRowKey(selectedFolder) ||
      isRowSelected(selection, key) ||
      (element !== undefined && hasVisibleFocus(element));
    if (marked) run(action, keys);
    else showFocusRing();
  }

  /** The keys of the tree, from the row of the element that has the focus. */
  function onKeyDown(event: TreeKeyPress): void {
    const target = event.target instanceof Element ? event.target : null;
    // The name field of a rename takes its own keys, and every other row
    // still takes the keys of the tree.
    if (isFieldKey(target)) return;
    const intent = treeKeyIntent(event);
    if (intent === null) return;
    const key = rowKeyOf(target) ?? focusKey ?? order[0];
    if (key === undefined) return;
    const selecting = selection.keys.size > 0;
    const action = treeKeyAction(intent, { rows, order, key, selecting });
    if (action.kind === 'none') return;
    event.preventDefault();
    if (action.kind === 'clear') event.stopPropagation();
    switch (action.kind) {
      case 'focus':
        focusRow(action.key);
        return;
      case 'extend':
        send({ kind: 'range', key: action.to, from: action.from, order });
        focusRow(action.to);
        return;
      case 'toggle-folder':
        send({ kind: 'focus', key });
        toggleFolder(action.path);
        return;
      case 'open-note':
        openNote(action.fileId);
        return;
      case 'select-folder':
        selectFolder(action.path);
        return;
      case 'toggle-select':
        send({ kind: 'toggle', key: action.key });
        return;
      case 'select-all':
        send({ kind: 'all', order });
        return;
      case 'clear':
        send({ kind: 'clear' });
        return;
      case 'rename':
        runOnMarked('rename', action.key, [action.key]);
        return;
      case 'menu': {
        const element = elements.current.get(action.key);
        if (element !== undefined)
          openMenu(action.key, anchorOf(element), true);
        return;
      }
      case 'trash':
        runOnMarked('move-to-trash', action.key, keysFor(action.key));
        return;
    }
  }

  return { click, onKeyDown };
}
