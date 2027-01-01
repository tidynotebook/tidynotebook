import { useCallback, useLayoutEffect, useRef, type RefObject } from 'react';
import { focusRingShows, showFocusRing } from '@tidynotebook/ui';
import { placeAfterChange } from '../lib/tree-navigation.ts';

/** The focus of the tree, which stays in it when a row leaves. */
export function useTreeFocus({
  order,
  indexByKey,
  elements,
  reveal,
  focusKey,
  openKey,
  place,
}: {
  readonly order: readonly string[];
  readonly indexByKey: ReadonlyMap<string, number>;
  readonly elements: RefObject<Map<string, HTMLElement>>;
  readonly reveal: (index: number) => void;
  /** The row that had the focus last. */
  readonly focusKey: string | null;
  /** The row of the open note. */
  readonly openKey: string | null;
  readonly place: (key: string | null) => void;
}) {
  const waiting = useRef<{
    readonly key: string;
    /** The tree is scrolled to the place of the row already. */
    readonly revealed: boolean;
    /** The focus ring showed before, so it shows on this row also. */
    readonly ring: boolean;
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
    const { key, revealed, ring } = waiting.current;
    const element = elements.current.get(key);
    if (element === undefined) return;
    waiting.current = null;
    element.focus({ preventScroll: revealed });
    if (ring) showFocusRing();
  });

  /** Moves the focus to one row, and brings it into the window first. */
  function focusRow(key: string, ring = false): void {
    place(key);
    const element = elements.current.get(key);
    if (element !== undefined) {
      element.focus();
      if (ring) showFocusRing();
      return;
    }
    const index = indexByKey.get(key);
    if (index === undefined) return;
    waiting.current = { key, revealed: true, ring };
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
    const next = placeAfterChange({
      previous,
      current: order,
      key: focusKey,
      focusFell,
    });
    if (next.focus && next.key !== null) focusRow(next.key, focusRingShows());
    else if (next.key !== focusKey) place(next.key);
  });

  // The place of the tree goes along when the search or the Back button opens
  // another note, so the keys do not act on the note that left the screen.
  const followed = useRef(openKey);
  useLayoutEffect(() => {
    const left = followed.current;
    if (openKey === null || openKey === left || !indexByKey.has(openKey))
      return;
    followed.current = openKey;
    if (focusKey === null || focusKey !== left) return;
    if (focused.current === null) place(openKey);
    else focusRow(openKey);
  });

  // A dialog that the tree opened, such as Move to folder, can take away the
  // row that opened it. So the place of the tree counts when the dialog
  // closes, and not when it opens.
  const takeBack = useRef((): void => {});
  takeBack.current = (): void => {
    if (focusKey !== null) focusRow(focusKey);
  };
  return {
    focusRow: (key: string): void => focusRow(key),
    /** Gives the focus to a row that the next render shows. */
    focusWhenShown: (key: string): void => {
      waiting.current = { key, revealed: false, ring: false };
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
