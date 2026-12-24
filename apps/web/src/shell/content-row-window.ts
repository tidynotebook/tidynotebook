/** A virtual tree that measures each row, including wrapped names and edits. */
import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import {
  contentRowOffsets,
  contentRowWindow,
  scrollTopWithAnchor,
  usualHeight,
} from '../lib/content-row-window.ts';
import { pinRow, sameRowWindow, type RowWindow } from '../lib/row-window.ts';
import {
  defaultOverscan,
  rowSpacing,
  scrollerOf,
  watchRows,
  writeRowSpace,
  type RowWindowAnchor,
  type RowWindowControl,
} from './row-window.ts';

export function useContentRowWindow(
  keys: readonly string[],
  pinned: number | null,
): RowWindowControl {
  const listRef = useRef<HTMLElement | null>(null);
  const sizes = useRef(new Map<string, number>());
  const width = useRef(0);
  const spacing = useRef('');
  const estimate = useRef(44);
  const gap = useRef(4);
  const keysRef = useRef(keys);
  keysRef.current = keys;
  const [window, setWindow] = useState<RowWindow>(() =>
    contentRowWindow(
      contentRowOffsets(
        keys.map(() => 44),
        4,
      ),
      0,
      1000,
      defaultOverscan,
    ),
  );
  const heightOf = (key: string) => sizes.current.get(key) ?? estimate.current;
  const offsets = () =>
    contentRowOffsets(keysRef.current.map(heightOf), gap.current);
  const keep = (shown: RowWindow) =>
    pinRow(
      shown,
      pinned,
      keys.length,
      heightOf(keys[pinned ?? -1] ?? '') + gap.current,
    );
  const kept = keep(window);
  const [anchorRevision, setAnchorRevision] = useState(0);
  const pendingAnchor = useRef<{
    readonly keys: readonly string[];
    readonly index: number;
    readonly anchor: RowWindowAnchor;
  } | null>(null);
  const rendered = useRef(kept.indexes);
  rendered.current = kept.indexes;
  const shown = useRef({ window, keep });
  shown.current = { window, keep };

  const update = useCallback(() => {
    const list = listRef.current;
    if (!list) return;
    const scroller = scrollerOf(list);
    // The place of a row comes from the sizes that the list has on screen now.
    const laidOut = sizes.current.size > 0 ? offsets() : null;
    const newWidth = list.getBoundingClientRect().width;
    const newSpacing = rowSpacing();
    if (newWidth !== width.current || newSpacing !== spacing.current) {
      sizes.current.clear();
      width.current = newWidth;
      spacing.current = newSpacing;
    }
    const heights = [...list.children].map(
      (element) => element.getBoundingClientRect().height,
    );
    estimate.current = usualHeight(heights) ?? estimate.current;
    gap.current = parseFloat(getComputedStyle(list).rowGap) || 0;
    const oldOffsets = laidOut ?? offsets();
    const listTop = () =>
      list.getBoundingClientRect().top -
      (scroller?.getBoundingClientRect().top ?? 0);
    const anchor = contentRowWindow(oldOffsets, -listTop(), 0, 0).start;
    for (const [position, height] of heights.entries()) {
      const index = rendered.current[position];
      const key = index === undefined ? undefined : keysRef.current[index];
      // Hidden or not-yet-laid-out rows do not replace a useful estimate.
      if (height > 0 && key !== undefined) sizes.current.set(key, height);
    }
    const measured = offsets();
    // Measurements above the visible row must not move that row on screen.
    if (scroller && scroller.scrollTop > 0) {
      const delta = (measured[anchor] ?? 0) - (oldOffsets[anchor] ?? 0);
      if (delta !== 0) {
        // The space comes first, because the browser limits the scroll to it.
        const top = scroller.scrollTop + delta;
        const { start, end } = shown.current.window;
        const before = measured[start] ?? 0;
        const after = (measured.at(-1) ?? 0) - (measured[end] ?? 0);
        writeRowSpace(list, shown.current.keep({ start, end, before, after }));
        scroller.scrollTop = top;
      }
    }
    const next = contentRowWindow(
      measured,
      -listTop(),
      scroller?.clientHeight ?? globalThis.window.innerHeight,
      defaultOverscan,
    );
    setWindow((current) => (sameRowWindow(current, next) ? current : next));
    // Refs hold the current order and measurements across scroll events.
  }, []);

  useLayoutEffect(() => {
    const list = listRef.current;
    if (!list) return;
    writeRowSpace(list, { before: kept.before, after: kept.after });
    update();
  }, [keys, kept.before, kept.after, update]);

  useLayoutEffect(() => {
    const list = listRef.current;
    if (!list) return;
    return watchRows(list, update);
  }, [window.start, window.end, keys, update]);

  const reveal = useCallback(
    (index: number, anchor?: RowWindowAnchor, retry = true) => {
      const list = listRef.current;
      if (!list) return;
      const scroller = scrollerOf(list);
      if (!scroller) return;
      const viewportTop =
        scroller.getBoundingClientRect().top + scroller.clientTop;
      const viewportHeight = scroller.clientHeight;
      const measured = offsets();
      const origin =
        list.getBoundingClientRect().top - viewportTop + scroller.scrollTop;
      const top = origin + (measured[index] ?? 0);
      const bottom =
        origin + (measured[index + 1] ?? measured[index] ?? 0) - gap.current;

      if (anchor !== undefined) {
        const next = scrollTopWithAnchor({
          anchorTop: origin + (measured[anchor.index] ?? 0),
          previousTop: anchor.top,
          rowTop: top,
          rowBottom: bottom,
          viewportHeight,
        });
        if (next !== null) {
          if (next !== scroller.scrollTop) scroller.scrollTop = next;
          // A new window can add scroll space in the next layout commit.
          if (retry && scroller.scrollTop < next - 1) {
            pendingAnchor.current = { keys: keysRef.current, index, anchor };
            setAnchorRevision((current) => current + 1);
          }
          return;
        }
      }

      const row = list.children.item(rendered.current.indexOf(index));
      if (row !== null) {
        const box = row.getBoundingClientRect();
        if (
          box.height > 0 &&
          box.top >= viewportTop &&
          box.bottom <= viewportTop + viewportHeight
        )
          return;
      }
      if (top < scroller.scrollTop) scroller.scrollTop = top;
      else if (bottom > scroller.scrollTop + viewportHeight)
        scroller.scrollTop = bottom - viewportHeight;
    },
    [],
  );
  useLayoutEffect(() => {
    const request = pendingAnchor.current;
    pendingAnchor.current = null;
    if (request?.keys === keys) reveal(request.index, request.anchor, false);
  }, [anchorRevision, keys, reveal]);

  const attach = useCallback((element: HTMLElement | null) => {
    listRef.current = element;
  }, []);
  return { indexes: kept.indexes, listRef: attach, reveal };
}
