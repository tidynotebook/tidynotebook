import { useCallback, useLayoutEffect, useRef, type RefObject } from 'react';
import { placeAfterChange } from '../lib/tree-navigation.ts';

/** The focus of the tree, which stays in it when a row leaves. */
export function useTreeFocus({
  order,
  indexByKey,
  elements,
  reveal,
  focusKey,
  keyAfter,
  place,
}: {
  readonly order: readonly string[];
  readonly indexByKey: ReadonlyMap<string, number>;
  readonly elements: RefObject<Map<string, HTMLElement>>;
  readonly reveal: (index: number) => void;
  /** The row that had the focus last. */
  readonly focusKey: string | null;
  /** The key that a row gets from a rename of its folder. */
  readonly keyAfter: (key: string) => string | undefined;
  readonly place: (key: string | null) => void;
}) {
  const waiting = useRef<{
    readonly key: string;
    /** The tree is scrolled to the place of the row already. */
    readonly revealed: boolean;
  } | null>(null);
  // The row element that has the focus, so the commit that removes it knows
  // that the focus fell to the page with it, and the order of the rows that
  // the last commit showed, so the place of the tree can follow a row that
  // left (lib/tree-navigation.ts).
  const focused = useRef<HTMLElement | null>(null);
  const previousOrder = useRef(order);

  // A row that took the focus while it was outside the window takes it once
  // the window renders it. The first render keeps such a row next to the old
  // window and not at its place, so a scroll to the element would go back.
  useLayoutEffect(() => {
    if (waiting.current === null) return;
    const { key, revealed } = waiting.current;
    const element = elements.current.get(key);
    if (element === undefined) return;
    waiting.current = null;
    element.focus({ preventScroll: revealed });
  });

  /** Moves the focus to one row, and brings it into the window first. */
  function focusRow(key: string): void {
    place(key);
    const element = elements.current.get(key);
    if (element !== undefined) {
      element.focus();
      return;
    }
    const index = indexByKey.get(key);
    if (index === undefined) return;
    waiting.current = { key, revealed: true };
    reveal(index);
  }

  // A row that leaves the tree gives its place to the next row that stays,
  // and that row takes the focus when the focus fell to the page with the row
  // that left. Every way a row leaves runs through here: a move to Trash from
  // the keys or from a menu, a move, a rename of a folder, a drag and a change
  // from another device.
  useLayoutEffect(() => {
    const previous = previousOrder.current;
    previousOrder.current = order;
    const element = focused.current;
    const active = document.activeElement;
    const focusFell =
      element !== null &&
      !element.isConnected &&
      (active === null || active === document.body);
    if (previous === order && !focusFell) return;
    if (focusFell) focused.current = null;
    const renamed =
      focusKey === null || indexByKey.has(focusKey)
        ? undefined
        : keyAfter(focusKey);
    if (renamed !== undefined && indexByKey.has(renamed)) {
      if (focusFell) focusRow(renamed);
      else place(renamed);
      return;
    }
    const next = placeAfterChange({
      previous,
      current: order,
      key: focusKey,
      focusFell,
    });
    if (next.focus && next.key !== null) focusRow(next.key);
    else if (next.key !== focusKey) place(next.key);
  });

  // A dialog that the tree opened, such as Move to folder, can take away the
  // row that opened it. So the place of the tree counts when the dialog
  // closes, and not when it opens.
  const takeBack = useRef((): void => {});
  takeBack.current = (): void => {
    if (focusKey !== null) focusRow(focusKey);
  };
  return {
    focusRow,
    /** Gives the focus to a row that the next render shows. */
    focusWhenShown: (key: string): void => {
      waiting.current = { key, revealed: false };
      focusRow(key);
    },
    returnFocus: useCallback((): void => takeBack.current(), []),
    entered: (element: HTMLElement): void => {
      focused.current = element;
    },
    left: (element: HTMLElement): void => {
      if (focused.current === element) focused.current = null;
    },
  };
}
