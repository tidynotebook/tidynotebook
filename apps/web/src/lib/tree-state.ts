/**
 * The state of the sidebar tree between two gestures: the selection, the place
 * of the keys, the open menu and the one line under the rows (record 0164).
 *
 * The rows themselves come from the notes of the workspace, so each event that
 * needs their order carries it.
 */
import {
  actionTargets,
  emptySelection,
  isRowSelected,
  keepVisible,
  selectAll,
  selectRange,
  toggleRow,
  type TreeSelection,
} from './tree-selection.ts';

/** The one line under the tree: a result or the reason an action stopped. */
export type TreeMessage = {
  readonly tone: 'status' | 'problem';
  readonly text: string;
};

/** The place on the screen that a menu opens beside. */
type Anchor = {
  readonly top: number;
  readonly left: number;
  readonly width: number;
  readonly height: number;
};

/** The menu that is open, the place it opens at and the rows it acts on. */
export type OpenTreeMenu = {
  readonly anchor: Anchor;
  readonly keys: readonly string[];
  /** The row that takes the focus back when a key closes the menu. */
  readonly returnKey: string;
  readonly keyboard: boolean;
};

export type TreeState = {
  readonly selection: TreeSelection;
  /** The row that had the focus last, or `null` before the first one. */
  readonly focusKey: string | null;
  readonly menu: OpenTreeMenu | null;
  readonly message: TreeMessage | null;
};

export type TreeEvent =
  | { readonly kind: 'focus'; readonly key: string | null }
  /** The rows changed. A row that left the screen leaves the selection. */
  | { readonly kind: 'rows'; readonly order: readonly string[] }
  /** `current` is the row that the first pick of a set takes along. */
  | {
      readonly kind: 'toggle';
      readonly key: string;
      readonly current?: string | null;
    }
  | {
      readonly kind: 'range';
      readonly key: string;
      readonly from: string | null;
      readonly order: readonly string[];
    }
  | { readonly kind: 'all'; readonly order: readonly string[] }
  | { readonly kind: 'clear' }
  | {
      readonly kind: 'openMenu';
      readonly key: string;
      readonly order: readonly string[];
      readonly anchor: Anchor;
      readonly keyboard: boolean;
    }
  | { readonly kind: 'closeMenu' }
  | { readonly kind: 'message'; readonly message: TreeMessage | null };

export const initialTreeState: TreeState = {
  selection: emptySelection,
  focusKey: null,
  menu: null,
  message: null,
};

export function treeStateReducer(
  state: TreeState,
  event: TreeEvent,
): TreeState {
  const { selection } = state;
  switch (event.kind) {
    case 'focus':
      return state.focusKey === event.key
        ? state
        : { ...state, focusKey: event.key };
    case 'rows': {
      const kept = keepVisible(selection, event.order);
      return kept === selection ? state : { ...state, selection: kept };
    }
    case 'toggle':
      return {
        ...state,
        selection: toggleRow(selection, event.key, event.current),
        focusKey: event.key,
      };
    case 'range':
      return {
        ...state,
        selection: selectRange(selection, event.order, event.key, event.from),
        focusKey: event.key,
      };
    case 'all':
      return { ...state, selection: selectAll(event.order) };
    case 'clear':
      return selection === emptySelection
        ? state
        : { ...state, selection: emptySelection };
    case 'openMenu':
      return {
        ...state,
        // A row outside the selection acts for itself alone, and the selection
        // gives way to it, as a file manager does on a right click.
        selection: isRowSelected(selection, event.key)
          ? selection
          : emptySelection,
        focusKey: event.key,
        menu: {
          anchor: event.anchor,
          keys: actionTargets(selection, event.order, event.key),
          returnKey: event.key,
          keyboard: event.keyboard,
        },
      };
    case 'closeMenu':
      return { ...state, menu: null };
    case 'message':
      return state.message === event.message
        ? state
        : { ...state, message: event.message };
  }
}

/**
 * The one row in the tab order: the row with the focus, else the open note,
 * else the first row of the window, so Tab always reaches the tree.
 */
export function treeTabStop(
  rendered: readonly string[],
  focusKey: string | null,
  openKey: string | null,
): string | null {
  for (const key of [focusKey, openKey])
    if (key !== null && rendered.includes(key)) return key;
  return rendered[0] ?? null;
}
